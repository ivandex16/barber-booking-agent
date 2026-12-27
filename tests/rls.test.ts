// Fase 1b del plan SaaS: Row Level Security (db/05-rls.sql + withShop en src/api/db.ts).
// La segunda barrera: aunque una consulta OLVIDE el "WHERE shop_id", Postgres solo deja ver y tocar
// las filas de la barbería de la transacción. Aquí se escriben a propósito consultas SIN ese WHERE.

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { reservarCita } from "../src/api/booking.service";
import { pool, resetDb, withShop } from "../src/api/db";
import { crearSesion, leerSesion } from "../src/api/sessions.service";
import { filoShopId, seedBarber, seedService } from "./setup/shop";

const NOW = new Date("2026-11-30T12:00:00-05:00");
const MARTES = "2026-12-01";

let FILO: string;
let NORTE: string;

beforeAll(async () => {
  FILO = await filoShopId();
});
beforeEach(async () => {
  await resetDb();
  // Las pruebas preparan datos como dueño de las tablas (sin RLS), igual que una migración.
  const { rows } = await pool.query<{ id: string }>(`INSERT INTO shops (slug, name) VALUES ('norte', 'Barbería Norte') RETURNING id`);
  NORTE = rows[0]!.id;
  await seedBarber(NORTE, "carlos", "Carlos Norte");
  await seedService(NORTE, "corte", "Corte Norte", 30, 1);
});

const cita = { barberId: "carlos", serviceId: "corte", start: `${MARTES}T10:00:00-05:00`, clientName: "Ana", clientPhone: "3001234567" };

describe("consultas sin WHERE shop_id dentro de withShop", () => {
  test("un celular compartido tiene fichas independientes y no se puede enlazar la ficha ajena", async () => {
    expect((await reservarCita(FILO, cita, NOW)).ok).toBe(true);
    expect((await reservarCita(NORTE, { ...cita, clientName: "Beto" }, NOW)).ok).toBe(true);
    const visibles = (id: string) => withShop(id, (db) => db.query("SELECT id, name, phone FROM clients"));
    const filo = await visibles(FILO);
    const norte = await visibles(NORTE);
    expect(filo.rows).toMatchObject([{ name: "Ana", phone: cita.clientPhone }]);
    expect(norte.rows).toMatchObject([{ name: "Beto", phone: cita.clientPhone }]);
    expect(filo.rows[0].id).not.toBe(norte.rows[0].id);
    // En INSERT el trigger recalcula el id. En UPDATE la clave compuesta debe impedir el cruce.
    await expect(withShop(FILO, (db) =>
      db.query("UPDATE appointments SET client_id = $1", [norte.rows[0].id]),
    )).rejects.toMatchObject({ code: "23503" });
  });

  test("SELECT de todos los barberos: cada barbería ve solo los suyos", async () => {
    const enFilo = await withShop(FILO, (db) => db.query<{ name: string }>(`SELECT name FROM barbers ORDER BY name`));
    const enNorte = await withShop(NORTE, (db) => db.query<{ name: string }>(`SELECT name FROM barbers ORDER BY name`));
    expect(enFilo.rows.map((r) => r.name)).toEqual(["Andrés", "Carlos", "Luis"]);
    expect(enNorte.rows.map((r) => r.name)).toEqual(["Carlos Norte"]);
  });

  test("UPDATE de todas las citas: solo cambian las de esa barbería", async () => {
    await reservarCita(FILO, cita, NOW);
    await reservarCita(NORTE, cita, NOW);
    const res = await withShop(NORTE, (db) => db.query(`UPDATE appointments SET status = 'cancelled'`));
    expect(res.rowCount).toBe(1);
    const { rows } = await pool.query<{ status: string }>(`SELECT status FROM appointments WHERE shop_id = $1`, [FILO]);
    expect(rows[0]!.status).toBe("booked");
  });

  test("DELETE de todos los servicios: no toca los de otra barbería", async () => {
    const res = await withShop(NORTE, (db) => db.query(`DELETE FROM services`));
    expect(res.rowCount).toBe(1);
    const { rows } = await pool.query(`SELECT 1 FROM services WHERE shop_id = $1`, [FILO]);
    expect(rows).toHaveLength(3);
  });

  test("escribir una fila de OTRA barbería: Postgres la rechaza (42501)", async () => {
    await expect(
      withShop(NORTE, (db) =>
        db.query(`INSERT INTO barbers (shop_id, id, name) VALUES ($1, 'intruso', 'Intruso')`, [FILO]),
      ),
    ).rejects.toMatchObject({ code: "42501" });
    // Y mover una fila propia a otra barbería, tampoco.
    await expect(
      withShop(NORTE, (db) => db.query(`UPDATE barbers SET shop_id = $1`, [FILO])),
    ).rejects.toMatchObject({ code: "42501" });
  });

  test("si algo falla dentro de withShop, no queda nada a medias (ROLLBACK)", async () => {
    await expect(
      withShop(NORTE, async (db) => {
        await db.query(`UPDATE barbers SET name = 'Cambiado'`);
        throw new Error("falla a mitad de camino");
      }),
    ).rejects.toThrow("falla a mitad de camino");
    const { rows } = await pool.query<{ name: string }>(`SELECT name FROM barbers WHERE shop_id = $1`, [NORTE]);
    expect(rows[0]!.name).toBe("Carlos Norte");
  });
});

describe("falla cerrado", () => {
  test("con el rol app_user pero SIN barbería marcada no se ve nada", async () => {
    const client = await pool.connect();
    try {
      await client.query(`BEGIN; SET LOCAL ROLE app_user`);
      const { rows } = await client.query<{ n: number }>(`SELECT count(*)::int AS n FROM barbers`);
      expect(rows[0]!.n).toBe(0);
    } finally {
      await client.query("ROLLBACK");
      client.release();
    }
  });

  test("withShop rechaza un shopId que no es un uuid (va dentro del SQL)", async () => {
    await expect(withShop("x'; DROP TABLE barbers; --", async () => 1)).rejects.toThrow("shopId inválido");
  });

  test("la conexión vuelve limpia al Pool: sin rol ni barbería de la transacción anterior", async () => {
    await withShop(NORTE, (db) => db.query(`SELECT 1`));
    const { rows } = await pool.query<{ shop: string | null; role: string }>(
      `SELECT current_setting('app.shop_id', true) AS shop, current_user AS role`,
    );
    expect(rows[0]!.shop || null).toBeNull();
    expect(rows[0]!.role).not.toBe("app_user");
  });
});

describe("el flujo completo funciona con RLS", () => {
  test("enlace de reserva: se crea, se lee y se usa dentro de su barbería", async () => {
    const { token } = await crearSesion(NORTE, { clientPhone: "3001234567", clientName: "Beto" });
    expect(await leerSesion(token)).toMatchObject({ ok: true, data: { clientName: "Beto" } });
  });

  test("dos barberías reservan a la vez y cada una numera desde A001 (el trigger también pasa por RLS)", async () => {
    const [a, b] = await Promise.all([reservarCita(FILO, cita, NOW), reservarCita(NORTE, cita, NOW)]);
    expect(a.ok && a.data.id).toBe("A001");
    expect(b.ok && b.data.id).toBe("A001");
  });
});

describe("regla del código: los datos de una barbería solo se leen con withShop", () => {
  // Una prueba "de arquitectura": si alguien agrega un pool.query nuevo en estos archivos, falla aquí
  // y tiene que justificarlo (agregarlo a la lista) en vez de saltarse RLS sin darse cuenta.
  const src = (file: string) => readFileSync(join(__dirname, "..", "src", "api", file), "utf8");

  test("booking.service.ts y catalog.service.ts no usan el Pool directo", () => {
    expect(src("booking.service.ts")).not.toMatch(/pool\.query/);
    expect(src("catalog.service.ts")).not.toMatch(/pool\.query/);
  });

  test("en db.ts y sessions.service.ts, pool.query solo aparece en las funciones permitidas", () => {
    const permitidas = ["resetDb", "countAppointments", "sessionShop"];
    for (const file of ["db.ts", "sessions.service.ts"]) {
      const funciones = src(file).split(/\n(?=(?:export )?async function )/);
      const conPool = funciones
        .filter((f) => /pool\.query/.test(f))
        .map((f) => /async function (\w+)/.exec(f)?.[1] ?? "(fuera de una función)");
      for (const nombre of conPool) expect(permitidas).toContain(nombre);
    }
  });
});
