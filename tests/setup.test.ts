// Fase 7a del plan SaaS: alta guiada de una barbería nueva (todo en un envío, todo o nada).

import request from "supertest";
import { createApp } from "../src/api/app";
import { AgendaResponse, OwnerResponse, PanelBarber, PanelService, type SetupBody } from "../src/api/contract";
import { pool, resetDb } from "../src/api/db";

const app = createApp({ auth: { mailer: { send: async () => {} } } });
const PASSWORD = "clave-del-panel-1";

/** Se registra una barbería nueva (queda sin barberos ni servicios y con setupDone = false). */
async function registro(email = "ana@norte.co", shopName = "Barbería Norte") {
  const agent = request.agent(app);
  const res = await agent.post("/auth/register").send({ name: "Ana", email, password: PASSWORD, shopName });
  expect(res.status).toBe(201);
  return agent;
}

const cuerpo: SetupBody = {
  profile: { address: "Cra 7 # 10-20, Cartagena", whatsapp: "3001234567", theme: "menta" },
  barbers: [{ name: "Carlos" }, { name: "Carlos", specialty: "Barba" }, { name: "Andrés" }],
  services: [
    { name: "Corte", durationMin: 30, priceCOP: 25000 },
    { name: "Barba", durationMin: 20, priceCOP: 15000 },
  ],
  hours: { days: [2, 3, 4, 5, 6], start: "09:00", end: "19:00" },
};
const S = "/panel/api/shops/barberia-norte";

beforeEach(() => resetDb());

test("recién registrada: setupDone false; la demo (que ya existía) está lista", async () => {
  const ana = await registro();
  expect(OwnerResponse.parse((await ana.get("/auth/me")).body).shops[0]).toMatchObject({ slug: "barberia-norte", setupDone: false });
  const { rows } = await pool.query(`SELECT setup_done_at IS NOT NULL AS done FROM shops WHERE slug = 'filo'`);
  expect(rows[0].done).toBe(true);
});

test("el asistente crea todo de una: barberos con ids únicos, servicios para todos y el mismo horario", async () => {
  const ana = await registro();
  const res = await ana.post(`${S}/setup`).send(cuerpo);
  expect(res.status).toBe(200);
  expect((await ana.get("/auth/me")).body.shops[0].setupDone).toBe(true);

  const barbers = PanelBarber.array().parse((await ana.get(`${S}/barbers`)).body);
  expect(barbers.map((b) => b.id).sort()).toEqual(["andres", "carlos", "carlos-2"]);
  for (const b of barbers) {
    expect(b.serviceIds.sort()).toEqual(["barba", "corte"]);
    expect(b.hours).toHaveLength(5);
    expect(b.hours[0]).toMatchObject({ start: "09:00", end: "19:00" });
  }
  const services = PanelService.array().parse((await ana.get(`${S}/services`)).body);
  expect(services.map((s) => [s.name, s.durationMin, s.priceCOP])).toEqual(
    expect.arrayContaining([
      ["Corte", 30, 25000],
      ["Barba", 20, 15000],
    ]),
  );
  expect((await ana.get(`${S}/profile`)).body).toMatchObject({ address: cuerpo.profile.address, whatsapp: "3001234567", theme: "menta" });

  // Lista para reservar: la agenda ya trae horario de atención.
  const agenda = AgendaResponse.parse((await ana.get(`${S}/agenda`).query({ from: "2026-12-22", to: "2026-12-22" })).body);
  expect(agenda.businessHours.days).toEqual([2, 3, 4, 5, 6]);
});

test("el alta valida el catálogo y copia la foto solo para servicios con clave", async () => {
  const ana = await registro();
  const setup = (catalogKey: string) => ana.post(`${S}/setup`).send({
    ...cuerpo, services: [{ ...cuerpo.services[0], catalogKey }, cuerpo.services[1]],
  });
  expect((await setup("inventada")).status).toBe(400);
  expect((await setup("corte")).status).toBe(200);
  const services = PanelService.array().parse((await ana.get(`${S}/services`)).body);
  expect(services.find((s) => s.id === "corte")).toMatchObject({ imageUrl: "/img/services/corte.webp", description: expect.any(String) });
  expect(services.find((s) => s.id === "barba")?.imageUrl).toBeNull();
});

test("no se puede pasar dos veces por el asistente (409) ni con datos malos (400): nada queda a medias", async () => {
  const ana = await registro();
  const malo = { ...cuerpo, hours: { days: [2], start: "19:00", end: "09:00" } };
  const r1 = await ana.post(`${S}/setup`).send(malo);
  expect(r1.status).toBe(400);
  expect((await pool.query(`SELECT 1 FROM barbers b JOIN shops s ON s.id = b.shop_id WHERE s.slug = 'barberia-norte'`)).rowCount).toBe(0);
  expect((await ana.post(`${S}/setup`).send({ ...cuerpo, barbers: [] })).status).toBe(400);

  expect((await ana.post(`${S}/setup`).send(cuerpo)).status).toBe(200);
  const r2 = await ana.post(`${S}/setup`).send(cuerpo);
  expect(r2.status).toBe(409);
  expect((await ana.get(`${S}/barbers`)).body).toHaveLength(3);
});

test("'lo configuro después' marca la barbería como lista sin crear nada", async () => {
  const ana = await registro();
  expect((await ana.post(`${S}/setup/skip`)).status).toBe(200);
  expect((await ana.get("/auth/me")).body.shops[0].setupDone).toBe(true);
  expect((await ana.get(`${S}/barbers`)).body).toEqual([]);
});

test("permisos: sin sesión 401; otra barbería no puede configurar Filo", async () => {
  expect((await request(app).post(`${S}/setup`).send(cuerpo)).status).toBe(401);
  const ana = await registro();
  expect((await ana.post(`/panel/api/shops/filo/setup`).send(cuerpo)).status).toBe(404);
});
