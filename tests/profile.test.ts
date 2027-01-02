// Fase 5b del plan SaaS: perfil de la barbería (Ajustes): datos públicos, horario en palabras y tema.

import request from "supertest";
import { createApp } from "../src/api/app";
import { ShopProfileResponse, PublicShop, SessionResponse } from "../src/api/contract";
import { pool, replaceHours, resetDb } from "../src/api/db";
import { hashPassword } from "../src/api/passwords";
import { crearSesion } from "../src/api/sessions.service";
import { filoShopId } from "./setup/shop";

const app = createApp({ auth: { mailer: { send: async () => {} } } });
const PASSWORD = "clave-del-panel-1";
const P = "/panel/api/shops/filo/profile";
let SHOP: string;
let NORTE: string;
let hash: string;

async function miembro(email: string, shopId: string, role: "owner" | "staff" = "owner") {
  const { rows } = await pool.query<{ id: string }>(`INSERT INTO owners (email, name, password_hash) VALUES ($1, 'Persona', $2) RETURNING id`, [email, hash]);
  await pool.query(`INSERT INTO shop_members (shop_id, owner_id, role) VALUES ($1, $2, $3)`, [shopId, rows[0]!.id, role]);
  const agent = request.agent(app);
  expect((await agent.post("/auth/login").send({ email, password: PASSWORD })).status).toBe(200);
  return agent;
}

beforeAll(async () => {
  SHOP = await filoShopId();
  hash = await hashPassword(PASSWORD);
});
beforeEach(async () => {
  await resetDb();
  const { rows } = await pool.query<{ id: string }>(`INSERT INTO shops (slug, name) VALUES ('norte', 'Barbería Norte') RETURNING id`);
  NORTE = rows[0]!.id;
});

describe("perfil público", () => {
  test("GET /shop: datos de la demo, horario armado con el de los barberos y tema por defecto", async () => {
    const res = await request(app).get("/shop");
    expect(res.status).toBe(200);
    const shop = PublicShop.parse(res.body);
    expect(shop).toMatchObject({ slug: "filo", name: "Filo Barber Club", theme: "vino", photoFrame: "arco", hoursText: "Martes a sábado de 9:00 a 19:00" });
    expect(shop.address).toContain("Getsemaní");
    expect(res.body).not.toHaveProperty("hoursNote");
    expect((await request(app).get("/shop?shop=norte")).body).toMatchObject({ name: "Barbería Norte", hoursText: "Pronto publicamos el horario." });
    expect((await request(app).get("/shop?shop=no-existe")).status).toBe(404);
  });

  test("el horario armado sigue a los barberos: por día, del primero que abre al último que cierra", async () => {
    await replaceHours(SHOP, "luis", [{ weekday: 0, startMin: 8 * 60, endMin: 12 * 60 }]); // Luis abre el domingo
    expect((await request(app).get("/shop")).body.hoursText).toBe("Martes a sábado de 9:00 a 19:00; domingo de 8:00 a 12:00");
  });

  test("el enlace de reserva trae la barbería de la sesión (la web pide su catálogo con ese slug)", async () => {
    const { token } = await crearSesion(NORTE, { clientPhone: "3001234567", clientName: "Mateo" });
    const res = await request(app).get(`/sessions/${token}`);
    expect(res.status).toBe(200);
    expect(SessionResponse.parse(res.body).shop).toMatchObject({ slug: "norte", name: "Barbería Norte", theme: "vino", photoFrame: "arco" });
  });
});

describe("Ajustes desde el panel", () => {
  test("el dueño cambia datos, redes sin @, horario escrito y tema; vacío borra el dato", async () => {
    const ana = await miembro("ana@filo.com", SHOP);
    const res = await ana.patch(P).send({
      name: "Filo Barber Club Centro",
      phone: "6051234567",
      whatsapp: "3001234567",
      instagram: "@filo.barber",
      tiktok: "filobarber",
      mapsUrl: "https://maps.app.goo.gl/abc123",
      about: "Barbería clásica en el centro.",
      hoursNote: "Martes a sábado, 9 a. m. a 7 p. m.",
      theme: "oro",
    });
    expect(res.status).toBe(200);
    const p = ShopProfileResponse.parse(res.body);
    expect(p).toMatchObject({ instagram: "filo.barber", theme: "oro", hoursText: "Martes a sábado, 9 a. m. a 7 p. m.", hoursNote: "Martes a sábado, 9 a. m. a 7 p. m." });
    expect((await request(app).get("/shop")).body).toMatchObject({ name: "Filo Barber Club Centro", theme: "oro" });
    // El nombre nuevo también sale en la sesión del panel.
    expect((await ana.get("/auth/me")).body.shops[0].name).toBe("Filo Barber Club Centro");

    const cleared = await ana.patch(P).send({ hoursNote: "", instagram: "  " });
    expect(cleared.body).toMatchObject({ hoursNote: null, instagram: null, hoursText: "Martes a sábado de 9:00 a 19:00" });
  });

  test("el marco guardado aparece en Ajustes, el perfil público y la sesión de reserva", async () => {
    const owner = await miembro("marco@example.invalid", SHOP);
    const frame = { photoFrame: "boleto" };
    const saved = await owner.patch(P).send(frame).expect(200);
    expect(ShopProfileResponse.parse(saved.body)).toMatchObject(frame);
    expect((await owner.get(P)).body).toMatchObject(frame);
    expect((await request(app).get("/shop")).body).toMatchObject(frame);
    const { token } = await crearSesion(SHOP, { clientPhone: "3001234567", clientName: "Mateo" });
    const res = await request(app).get(`/sessions/${token}`);
    expect(SessionResponse.parse(res.body).shop).toMatchObject(frame);
  });

  test("validaciones: teléfono, WhatsApp, enlace del mapa, tema y nombre", async () => {
    const ana = await miembro("ana@filo.com", SHOP);
    for (const body of [{ phone: "12345" }, { whatsapp: "6051234567" }, { mapsUrl: "http://maps.google.com" }, { theme: "rosado" }, { theme: "mafia" }, { photoFrame: "estrella" }, { name: "X" }, { instagram: "con espacio" }, {}]) {
      expect((await ana.patch(P).send(body)).status).toBe(400);
    }
  });

  test("un empleado ve los ajustes pero no los cambia; otro dueño ni los ve", async () => {
    const emp = await miembro("emp@filo.com", SHOP, "staff");
    expect((await emp.get(P)).status).toBe(200);
    expect((await emp.patch(P).send({ theme: "oro" })).status).toBe(403);
    const beto = await miembro("beto@norte.com", NORTE);
    expect((await beto.get(P)).status).toBe(404);
    expect((await beto.patch(P).send({ theme: "oro" })).status).toBe(404);
    expect((await request(app).get(P)).status).toBe(401);
  });
});
