import { readFileSync } from "node:fs";
import { join } from "node:path";
import { reservarCita } from "../src/api/booking.service";
import { insertAppointment, pool, resetDb, withShop } from "../src/api/db";
import { PRIVACY_VERSION } from "../src/api/privacy";
import { ERASED_PHONE } from "../src/api/retention";
import { ReservarCitaArgs } from "../src/api/schemas";
import { crearSesion, FALLBACK_CLIENT_NAME, reservarConSesion } from "../src/api/sessions.service";
import { filoShopId } from "./setup/shop";

const NOW = new Date("2026-11-30T12:00:00-05:00");
const phone = "3001234567";
const slot = (hour: number) => ({ barberId: "carlos", serviceId: "corte", start: `2026-12-01T${hour}:00:00-05:00` });
let shopId: string;

beforeAll(async () => {
  shopId = await filoShopId();
});
beforeEach(resetDb);

function book(hour: number, clientName = "Ana", clientPhone = phone) {
  return reservarCita(shopId, { ...slot(hour), clientName, clientPhone }, NOW);
}

async function clients() {
  return (await pool.query("SELECT * FROM clients")).rows;
}

test("dos reservas simultáneas del mismo celular quedan enlazadas a una sola ficha", async () => {
  const results = await Promise.all([book(10), book(11)]);
  expect(results.map((r) => r.ok)).toEqual([true, true]);
  const rows = await clients();
  expect(rows).toHaveLength(1);
  const links = await pool.query("SELECT client_id FROM appointments");
  expect(links.rows).toEqual([{ client_id: rows[0].id }, { client_id: rows[0].id }]);
});

test("solo se reemplaza el nombre de relleno y cada cita conserva su nombre", async () => {
  for (const [i, name] of [FALLBACK_CLIENT_NAME, "Ana", "Bea"].entries()) {
    expect((await book(10 + i, name)).ok).toBe(true);
  }
  expect(await clients()).toMatchObject([{ name: "Ana", phone }]);
  const { rows } = await pool.query("SELECT client_name FROM appointments ORDER BY start_at");
  expect(rows.map((r) => r.client_name)).toEqual([FALLBACK_CLIENT_NAME, "Ana", "Bea"]);
});

test("un cruce rechazado por Postgres revierte la ficha que creó el trigger", async () => {
  expect((await book(10)).ok).toBe(true);
  await expect(insertAppointment({
    shopId, barberId: "carlos", serviceId: "corte", clientName: "Beto", clientPhone: "3007654321",
    start: new Date(slot(10).start), end: new Date(slot(11).start), consentSource: "web",
  })).rejects.toMatchObject({ code: "23P01" });
  expect(await clients()).toMatchObject([{ phone, consent_at: null }]);
});

test("el trigger ignora el id recibido y el celular anonimizado nunca crea ni enlaza ficha", async () => {
  expect((await book(10)).ok).toBe(true);
  const original = (await clients())[0].id;
  for (const [hour, number] of [[11, "3007654321"], [12, ERASED_PHONE]] as const) {
    const { rows } = await pool.query(
      `INSERT INTO appointments (shop_id, barber_id, service_id, client_name, client_phone, start_at, end_at, client_id)
       VALUES ($1, 'carlos', 'corte', 'Beto', $2, $3, $4, $5) RETURNING client_id`,
      [shopId, number, slot(hour).start, slot(hour + 1).start, original],
    );
    if (number === ERASED_PHONE) expect(rows[0].client_id).toBeNull();
    else expect(rows[0].client_id).not.toBe(original);
  }
  expect(await clients()).toHaveLength(2);
});

test("relleno histórico: primera fecha, último nombre real, sin autorización ni ficha para citas anónimas", async () => {
  for (const [i, name] of ["Ana", "Bea", FALLBACK_CLIENT_NAME].entries()) {
    expect((await book(10 + i, name)).ok).toBe(true);
  }
  expect((await book(13, "Eliminado", ERASED_PHONE)).ok).toBe(true);
  await pool.query("UPDATE appointments SET created_at = start_at - interval '1 day', client_id = NULL");
  await pool.query("DELETE FROM clients");
  const sql = readFileSync(join(__dirname, "..", "db", "20-clients.sql"), "utf8");
  const marker = sql.indexOf("-- Relleno de citas anteriores:");
  expect(marker).toBeGreaterThan(0);
  await pool.query(sql.slice(marker));
  const rows = await clients();
  expect(rows).toMatchObject([{
    name: "Bea", phone, created_at: new Date("2026-11-30T10:00:00-05:00"),
    consent_at: null, consent_source: null, consent_version: null,
  }]);
  const links = await pool.query("SELECT client_id FROM appointments ORDER BY start_at");
  expect(links.rows.map((a) => a.client_id)).toEqual([rows[0].id, rows[0].id, rows[0].id, null]);
});

test("reservar directamente no autoriza y el esquema descarta el canal enviado por el modelo", async () => {
  const args = { ...slot(10), clientName: "Ana", clientPhone: phone };
  const parsed = ReservarCitaArgs.parse({ ...args, consentSource: "web" });
  expect(parsed).toEqual(args);
  expect((await reservarCita(shopId, parsed, NOW)).ok).toBe(true);
  expect(await clients()).toMatchObject([{ consent_at: null, consent_source: null, consent_version: null }]);
});

test("la web completa una ficha anterior y otra reserva no sobrescribe la primera autorización", async () => {
  expect((await book(10)).ok).toBe(true);
  const { token } = await crearSesion(shopId, { clientPhone: phone, clientName: "Ana" }, NOW);
  expect((await reservarConSesion(token, slot(11), NOW)).ok).toBe(true);
  const first = await clients();
  expect(first).toMatchObject([{ consent_at: expect.any(Date), consent_source: "web", consent_version: PRIVACY_VERSION }]);
  const next = { ...slot(12), clientName: "Ana", clientPhone: phone, consentSource: "whatsapp" } as const;
  expect((await reservarCita(shopId, next, NOW)).ok).toBe(true);
  expect(await clients()).toEqual(first);
});

test("si se revierte la transacción tampoco se guarda la autorización en la ficha anterior", async () => {
  expect((await book(10)).ok).toBe(true);
  await expect(withShop(shopId, async (tx) => {
    const result = await reservarCita(shopId, { ...slot(11), clientName: "Ana", clientPhone: phone, consentSource: "web" }, NOW, tx);
    expect(result.ok).toBe(true);
    expect((await tx.query("SELECT consent_source FROM clients")).rows).toEqual([{ consent_source: "web" }]);
    throw new Error("revertir reserva");
  })).rejects.toThrow("revertir reserva");
  expect(await clients()).toMatchObject([{ consent_at: null }]);
});

test.each([
  ["cumpleaños sin autorización", 1, 1, null, null, null],
  ["autorización sin versión", null, null, NOW, "web", null],
  ["canal desconocido", null, null, NOW, "mcp", PRIVACY_VERSION],
  ["día sin mes", 1, null, NOW, "panel", PRIVACY_VERSION],
  ["mes sin día", null, 1, NOW, "panel", PRIVACY_VERSION],
  ["mes 13", 1, 13, NOW, "panel", PRIVACY_VERSION],
  ["día cero", 0, 1, NOW, "panel", PRIVACY_VERSION],
  ["31 de abril", 31, 4, NOW, "panel", PRIVACY_VERSION],
  ["30 de febrero", 30, 2, NOW, "panel", PRIVACY_VERSION],
])("la base rechaza %s", async (_label, day, month, at, source, version) => {
  await expect(pool.query(
    `INSERT INTO clients (shop_id, name, phone, birth_day, birth_month, consent_at, consent_source, consent_version)
     VALUES ($1, 'Ana', $2, $3, $4, $5, $6, $7)`,
    [shopId, phone, day, month, at, source, version],
  )).rejects.toMatchObject({ code: "23514" });
});

test("se admite el 29 de febrero con autorización", async () => {
  const result = await pool.query(
    `INSERT INTO clients (shop_id, name, phone, birth_day, birth_month, consent_at, consent_source, consent_version)
     VALUES ($1, 'Ana', $2, 29, 2, now(), 'panel', $3)`,
    [shopId, phone, PRIVACY_VERSION],
  );
  expect(result.rowCount).toBe(1);
});
