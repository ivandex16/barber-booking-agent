// Fase 5c del plan SaaS: fotos de barberos y servicios, y logo, subidas desde el panel.
// El almacenamiento es el de memoria (storage.ts); el de Neon (S3) se prueba aparte con la firma (s3sign.test.ts).

import request from "supertest";
import { createApp } from "../src/api/app";
import { ImageResponse, PanelBarber, PanelService, PublicShop } from "../src/api/contract";
import { pool, resetDb } from "../src/api/db";
import { hashPassword } from "../src/api/passwords";
import { memoryStorage, setStorage } from "../src/api/storage";

const app = createApp({ auth: { mailer: { send: async () => {} } } });
const PASSWORD = "clave-del-panel-1";
const B = "/panel/api/shops/filo";
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(100, 1)]);
let hash: string;
let storage: ReturnType<typeof memoryStorage>;

async function miembro(email: string, slug: string, role: "owner" | "staff" = "owner") {
  const { rows } = await pool.query<{ id: string }>(`INSERT INTO owners (email, name, password_hash) VALUES ($1, 'Persona', $2) RETURNING id`, [email, hash]);
  await pool.query(`INSERT INTO shop_members (shop_id, owner_id, role) SELECT id, $1, $2 FROM shops WHERE slug = $3`, [rows[0]!.id, role, slug]);
  const agent = request.agent(app);
  expect((await agent.post("/auth/login").send({ email, password: PASSWORD })).status).toBe(200);
  return agent;
}

beforeAll(async () => {
  hash = await hashPassword(PASSWORD);
});
beforeEach(async () => {
  await resetDb();
  storage = memoryStorage();
  setStorage(storage);
});
afterAll(() => setStorage(undefined));

describe("foto del barbero", () => {
  test("sube, reemplaza (borra la vieja) y quita; el catálogo y el panel la muestran", async () => {
    const owner = await miembro("dueno@filo.co", "filo");
    const r1 = await owner.put(`${B}/barbers/luis/photo`).set("Content-Type", "image/jpeg").send(JPEG);
    expect(r1.status).toBe(200);
    const url1 = ImageResponse.parse(r1.body).url!;
    expect(url1).toMatch(/^https:\/\/media\.test\/[0-9a-f-]{36}\/barbers\/luis-[0-9a-f]{12}\.jpg$/);
    expect(storage.files.size).toBe(1);

    const barbers = PanelBarber.array().parse((await owner.get(`${B}/barbers`)).body);
    expect(barbers.find((b) => b.id === "luis")!.photoUrl).toBe(url1);
    expect((await request(app).get("/catalog")).body.barbers.find((b: { id: string }) => b.id === "luis").photoUrl).toBe(url1);

    const url2 = (await owner.put(`${B}/barbers/luis/photo`).set("Content-Type", "image/png").send(PNG)).body.url as string;
    expect(url2).toMatch(/\.png$/);
    expect([...storage.files.keys()].map((k) => `https://media.test/${k}`)).toEqual([url2]); // la vieja se borró

    const r3 = await owner.delete(`${B}/barbers/luis/photo`);
    expect(r3.body).toEqual({ url: null });
    expect(storage.files.size).toBe(0);
  });

  test("quitar la foto de la demo (/img/...) no intenta borrar nada fuera del almacenamiento", async () => {
    const owner = await miembro("dueno@filo.co", "filo");
    expect((await owner.delete(`${B}/barbers/carlos/photo`)).status).toBe(200);
    const { rows } = await pool.query(`SELECT photo_url FROM barbers WHERE id = 'carlos'`);
    expect(rows[0].photo_url).toBeNull();
  });

  test("rechaza lo que no es imagen (aunque diga image/jpeg), lo vacío y lo pesado", async () => {
    const owner = await miembro("dueno@filo.co", "filo");
    const falso = await owner.put(`${B}/barbers/luis/photo`).set("Content-Type", "image/jpeg").send(Buffer.from("<script>alert(1)</script>"));
    expect(falso.status).toBe(400);
    expect(falso.body.message).toContain("JPG, PNG o WebP");
    expect((await owner.put(`${B}/barbers/luis/photo`).set("Content-Type", "text/plain").send("hola")).status).toBe(400);
    const pesado = await owner.put(`${B}/barbers/luis/photo`).set("Content-Type", "image/jpeg").send(Buffer.concat([JPEG, Buffer.alloc(1024 * 1024)]));
    expect(pesado.status).toBe(413);
    expect(pesado.body.error).toBe("TOO_LARGE");
    expect(storage.files.size).toBe(0);
  });

  test("barbero inexistente → 404 y no queda archivo suelto", async () => {
    const owner = await miembro("dueno@filo.co", "filo");
    const res = await owner.put(`${B}/barbers/nadie/photo`).set("Content-Type", "image/jpeg").send(JPEG);
    expect(res.status).toBe(404);
    expect(storage.files.size).toBe(0);
  });
});

describe("imagen del servicio y logo", () => {
  test("imagen del servicio en el panel", async () => {
    const owner = await miembro("dueno@filo.co", "filo");
    const { url } = (await owner.put(`${B}/services/corte/image`).set("Content-Type", "image/jpeg").send(JPEG)).body;
    expect(url).toContain("/services/corte-");
    const services = PanelService.array().parse((await owner.get(`${B}/services`)).body);
    expect(services.find((s) => s.id === "corte")!.imageUrl).toBe(url);
  });

  test("logo: sale en el perfil público y en Ajustes", async () => {
    const owner = await miembro("dueno@filo.co", "filo");
    const { url } = (await owner.put(`${B}/profile/logo`).set("Content-Type", "image/png").send(PNG)).body;
    expect(url).toMatch(/\/logo-[0-9a-f]{12}\.png$/);
    expect(PublicShop.parse((await request(app).get("/shop")).body).logoUrl).toBe(url);
    expect((await owner.get(`${B}/profile`)).body.logoUrl).toBe(url);
    await owner.delete(`${B}/profile/logo`);
    expect((await request(app).get("/shop")).body.logoUrl).toBeNull();
  });
});

describe("permisos", () => {
  test("sin sesión 401; empleado 403; dueño de otra barbería no toca a Filo", async () => {
    expect((await request(app).put(`${B}/barbers/luis/photo`).set("Content-Type", "image/jpeg").send(JPEG)).status).toBe(401);
    const staff = await miembro("staff@filo.co", "filo", "staff");
    expect((await staff.put(`${B}/barbers/luis/photo`).set("Content-Type", "image/jpeg").send(JPEG)).status).toBe(403);
    await pool.query(`INSERT INTO shops (slug, name) VALUES ('norte', 'Barbería Norte')`);
    const otro = await miembro("dueno@norte.co", "norte");
    expect((await otro.put(`${B}/barbers/luis/photo`).set("Content-Type", "image/jpeg").send(JPEG)).status).toBe(404);
    expect(storage.files.size).toBe(0);
  });
});
