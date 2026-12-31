import { todayInBogota } from "../src/api/time";
import { STAFF_PERMISSIONS } from "../src/api/permissions";
import { randomUUID } from "node:crypto";
import pg from "pg";
import request from "supertest";
import { createApp } from "../src/api/app";
import { AgendaResponse, AppointmentPromotions, ClientDetailResponse, OwnerResponse, PanelAppointment, Promotion, PromotionsResponse } from "../src/api/contract";
import { PromotionResultsResponse } from "../src/api/contract";
import { pool, resetDb, withShop } from "../src/api/db";
import { tarjetaDeCliente, haySellosActivos } from "../src/api/promotions.service";
import { hashPassword } from "../src/api/passwords";
import { filoShopId, seedBarber, seedService } from "./setup/shop";

const app = createApp({ auth: { mailer: { send: async () => {} } } });
const base = "/panel/api/shops/filo/promotions";
const otherBase = "/panel/api/shops/norte/promotions";
const form = { name: "Martes de barba", conditionKind: "always", weekdays: [2], rewardKind: "fixed_price",
  rewardValue: 20000, serviceIds: ["barba"] };
const password = randomUUID();
let hash: string;
let shopId: string;
let owner: ReturnType<typeof request.agent>;

async function member(shop: string, role: "owner" | "staff") {
  const email = `${randomUUID()}@example.invalid`;
  const { rows } = await pool.query("INSERT INTO owners (email, name, password_hash) VALUES ($1, 'Prueba', $2) RETURNING id", [email, hash]);
  await pool.query("INSERT INTO shop_members (shop_id, owner_id, role, permissions) VALUES ($1, $2, $3, $4)", [shop, rows[0].id, role, role === "staff" ? STAFF_PERMISSIONS : []]);
  const agent = request.agent(app);
  await agent.post("/auth/login").send({ email, password }).expect(200);
  return agent;
}

beforeAll(async () => {
  hash = await hashPassword(password);
  shopId = await filoShopId();
});
beforeEach(async () => {
  await resetDb();
  owner = await member(shopId, "owner");
});

const create = async (fields: object = {}) => Promotion.parse((await owner.post(base).send({ ...form, ...fields }).expect(201)).body);
const list = async () => PromotionsResponse.parse((await owner.get(base).expect(200)).body);

describe("promociones para una cita", () => {
  const url = (id: string) => `/panel/api/shops/filo/appointments/${id}/promotions`;
  const offers = async (id: string, agent = owner) => AppointmentPromotions.parse((await agent.get(url(id)).expect(200)).body);
  const enable = () => owner.put(base + "/enabled").send({ enabled: true }).expect(200);
  const calendar = { weekdays: null, serviceIds: null, rewardKind: "percent", rewardValue: 10 };
  async function book(day: number, phone: string | null = "3101234567", shop = shopId): Promise<string> {
    const { rows } = await pool.query(
      `INSERT INTO appointments (shop_id, barber_id, service_id, client_name, client_phone, start_at, end_at, created_at)
       VALUES ($1, 'carlos', 'corte', 'Prueba', $2, $3, $3::timestamptz + interval '30 min', $3::timestamptz - interval '1 day')
       RETURNING id`, [shop, phone, `2026-01-${day}T10:00:00-05:00`],
    );
    return rows[0].id;
  }
  async function charge(id: string, promotionId: string | null, shop = shopId) {
    await pool.query(
      `INSERT INTO appointment_charges (shop_id, appointment_id, list_price_cop, total_cop, charged_by,
        promotion_id, promotion_summary, charged_at)
       SELECT shop_id, id, price_cop, price_cop, gen_random_uuid(), $3, CASE WHEN $3::uuid IS NOT NULL THEN 'Prueba' END, end_at
       FROM appointments WHERE shop_id = $1 AND id = $2`, [shop, id, promotionId],
    );
  }
  const consent = () => pool.query(
    `UPDATE clients SET consent_at = now(), consent_source = 'panel', consent_version = 'prueba',
     birth_day = 15, birth_month = 1 WHERE shop_id = $1 AND phone = '3101234567'`, [shopId],
  );

  const payment = (id: string) => `/panel/api/shops/filo/appointments/${id}/charge`;

  test.each(["cobro", "oferta cancelada"])("impide borrar una promoción con %s", async (usage) => {
    const p = await create();
    const id = await book(10);
    if (usage === "cobro") await charge(id, p.id);
    else await pool.query(
      `UPDATE appointments SET offered_promotion_id = $3, offered_promotion_summary = 'Oferta',
       offered_discount_cop = 1000, status = 'cancelled' WHERE shop_id = $1 AND id = $2`, [shopId, id, p.id],
    );
    expect((await state(p.id, "off")).used).toBe(true);
    await owner.delete(base + "/" + p.id).expect(409, {
      error: "CONFLICT", message: "Esta promoción ya se usó. Puedes apagarla.",
    });
    expect((await list()).promotions).toMatchObject([{ id: p.id, used: true }]);
    await expect(withShop(shopId, (db) => db.query("DELETE FROM promotions WHERE id = $1", [p.id])))
      .rejects.toMatchObject({ code: "23503" });
  });

  describe("tarjeta por WhatsApp", () => {
    const phone = "3101234567";
    const visits = { ...calendar, conditionKind: "visits", conditionValue: 2 };
    const now = new Date("2026-01-15T12:00Z");
    const card = (shop = shopId) => tarjetaDeCliente(shop, phone, now);

    test("solo con ficha autorizada, interruptor encendido y sellos activos", async () => {
      const p = await create(visits);
      expect(await card()).toEqual([]);
      await charge(await book(10), null);
      await enable();
      expect(await card()).toEqual([]);
      await consent();
      expect(await haySellosActivos(shopId, now)).toBe(true);
      expect(await card()).toMatchObject([{ stamps: 1 }]);
      await owner.put(base + "/enabled").send({ enabled: false }).expect(200);
      expect(await card()).toEqual([]);
      expect(await haySellosActivos(shopId, now)).toBe(false);
      await enable();
      await state(p.id, "paused");
      expect(await card()).toEqual([]);
      expect(await haySellosActivos(shopId, now)).toBe(false);
    });

    test("varias tarjetas, premio al completar y vencimientos", async () => {
      await enable();
      await create({ ...visits, stampsExpireMonths: 1 });
      await create({ ...visits, stampsExpireMonths: 2, stampsExpiryMode: "card" });
      await create({ ...visits, stampsExpireMonths: null, stampsRewardOn: "completing" });
      await charge(await book(10), null);
      await consent();
      expect(await card()).toMatchObject([
        { stamps: 1, stampsExpiryMode: "each", expiresOn: "2026-02-10", rewardOn: "next", rewardSummary: "10 % de descuento en cualquier servicio" },
        { stamps: 1, stampsExpiryMode: "card", expiresOn: "2026-03-10" },
        { stamps: 1, ready: false, rewardOn: "completing", expiresOn: null },
      ]);
      await charge(await book(11), null);
      expect((await card()).map((p) => p.kind === "stamps" && p.ready)).toEqual([true, true, true]);
    });

    test("solo muestra el cumpleaños dentro de la ventana de Bogotá, incluidos ambos extremos", async () => {
      await enable();
      await create({ ...calendar, conditionKind: "birthday", conditionValue: 3 });
      await book(10);
      await consent();
      expect(await haySellosActivos(shopId, now)).toBe(false);
      const at = (iso: string) => tarjetaDeCliente(shopId, phone, new Date(iso));
      expect(await at("2026-01-12T04:59Z")).toEqual([]);
      expect(await at("2026-01-12T05:00Z")).toMatchObject([{ kind: "birthday" }]);
      expect(await at("2026-01-19T04:59Z")).toMatchObject([{ kind: "birthday" }]);
      expect(await at("2026-01-19T05:00Z")).toEqual([]);
    });

    test("cada barbería devuelve su propio avance para el mismo celular", async () => {
      await enable();
      const local = await create(visits);
      await charge(await book(10), null);
      await consent();
      const other = (await pool.query("INSERT INTO shops (slug, name, promotions_enabled) VALUES ('norte', 'Norte', true) RETURNING id")).rows[0].id;
      await seedBarber(other, "carlos", "Carlos");
      await seedService(other, "corte", "Corte", 30, 10000);
      const remote = await (await member(other, "owner")).post(otherBase).send({ ...visits, name: "Norte" }).expect(201);
      for (const day of [10, 11]) await charge(await book(day, phone, other), null, other);
      await pool.query("UPDATE clients SET consent_at = now(), consent_source = 'panel', consent_version = 'prueba' WHERE shop_id = $1 AND phone = $2", [other, phone]);
      expect(await card(other)).toMatchObject([{ promotionId: remote.body.id, stamps: 2 }]);
      expect(await card()).toMatchObject([{ promotionId: local.id, stamps: 1 }]);
    });
  });

  const emptyManual = { byPerson: [], uses: 0, discountCOP: 0, totalCOP: 0 };

  describe("descuento puntual", () => {
    const percent = { kind: "percent", value: 15, reason: "  Cliente frecuente  " };
    const amount = { kind: "amount", value: 5000, reason: "Cortesía" };
    const post = (id: string, manualDiscount: object, agent = owner) => agent.post(payment(id)).send({ manualDiscount });
    const saved = () => withShop(shopId, (db) => db.query(
      "SELECT appointment_id, promotion_id, manual_reason FROM appointment_charges WHERE shop_id = $1", [shopId],
    ));
    async function priced(day: number, price: number) {
      const id = await book(day);
      await withShop(shopId, (db) => db.query(
        "UPDATE appointments SET price_cop = $3 WHERE shop_id = $1 AND id = $2", [shopId, id, price],
      ));
      return id;
    }

    test("calcula pesos y porcentajes al peso inferior, recorta el motivo y permite el 100 %", async () => {
      await enable();
      const id = await priced(10, 25000);
      const paid = PanelAppointment.parse((await post(id, percent).expect(201)).body);
      expect(paid.charge).toMatchObject({
        listPriceCOP: 25000, discountCOP: 3750, totalCOP: 21250, manualReason: "Cliente frecuente", promotionSummary: null,
      });
      expect((await saved()).rows).toEqual([{ appointment_id: id, promotion_id: null, manual_reason: "Cliente frecuente" }]);
      expect((await post(id, amount).expect(409)).body.error).toBe("ALREADY_CHARGED");
      const staff = await member(shopId, "staff");
      const agenda = await staff.get("/panel/api/shops/filo/agenda?from=2026-01-10&to=2026-01-10").expect(200);
      expect(AgendaResponse.parse(agenda.body).appointments[0]?.charge).toEqual(paid.charge);
      expect((await post(await priced(11, 25006), percent).expect(201)).body.charge)
        .toMatchObject({ discountCOP: 3750, totalCOP: 21256 });
      expect((await post(await priced(12, 25000), amount).expect(201)).body.charge)
        .toMatchObject({ discountCOP: 5000, totalCOP: 20000, manualReason: amount.reason });
      expect((await post(await priced(13, 25000), { ...percent, value: 100 }).expect(201)).body.charge)
        .toMatchObject({ discountCOP: 25000, totalCOP: 0 });
    });

    test("rechaza valores y motivos inválidos, datos calculados por el panel y descuentos combinados", async () => {
      await enable();
      const id = await book(10);
      for (const invalid of [
        { ...percent, value: 0 }, { ...percent, value: 101 }, { ...amount, value: 0 }, { ...amount, value: 1.5 },
        { ...percent, reason: "a\u{1F600}" }, { ...amount, reason: "abc\u0000" },
        { ...percent, reason: " ab " }, { ...amount, reason: "x".repeat(121) }, { ...amount, totalCOP: 0 },
      ]) await post(id, invalid).expect(400);
      await owner.post(payment(id)).send({ promotionId: randomUUID(), manualDiscount: amount }).expect(400);
      expect((await saved()).rows).toEqual([]);
    });

    test.each([
      [25000, { ...amount, value: 25001 }, "precio"],
      [0, percent, "un peso"],
      [6, percent, "un peso"],
    ] as const)("rechaza un descuento fuera de rango para un precio de %i", async (price, discount, message) => {
      await enable();
      const response = await post(await priced(10, price), discount).expect(422);
      expect(response.body).toEqual({ error: "INVALID_DISCOUNT", message: expect.stringContaining(message) });
      expect((await saved()).rows).toEqual([]);
    });

    test("respeta el interruptor, el rol de la sesión y la barbería", async () => {
      const id = await book(10);
      expect((await post(id, amount).expect(409)).body).toEqual({
        error: "DISCOUNTS_OFF", message: "Las promociones están apagadas. Cobra sin descuento o enciéndelas en Ajustes.",
      });
      await enable();
      const staff = await member(shopId, "staff");
      await pool.query("UPDATE shop_members SET permissions='{appointments.charge}', discount_cap_pct=20 WHERE role='staff' AND shop_id=$1", [shopId]);
      await staff.post(payment(id)).send({ role: "owner", manualDiscount: amount }).expect(400);
      expect((await post(id, amount, staff).expect(403)).body.error).toBe("FORBIDDEN");
      const other = (await pool.query("INSERT INTO shops (slug, name) VALUES ('norte', 'Norte') RETURNING id")).rows[0].id;
      await (await member(other, "owner")).post(payment(id).replace("/filo/", "/norte/")).send({ manualDiscount: amount }).expect(404);
      expect((await saved()).rows).toEqual([]);
      await staff.post(payment(id)).expect(201);
    });

    test("el tope cambia en la misma sesión y los resultados por persona son privados", async () => {
      await enable();
      const staff = await member(shopId, "staff");
      const { rows } = await pool.query("SELECT owner_id FROM shop_members WHERE shop_id=$1 AND role='staff'", [shopId]);
      const id = rows[0].owner_id;
      await pool.query("UPDATE owners SET name='Ana' WHERE id=$1", [id]);
      const setCap = (discountCapPct: number) => owner.patch("/panel/api/shops/filo/team/" + id)
        .send({ permissions: ["appointments.charge", "discounts.manual", "promotions.results"], discountCapPct }).expect(204);
      const first = await priced(10, 25000);
      // El miembro de prueba tiene el permiso inicial pero su tope aún es nulo.
      expect((await post(first, amount, staff).expect(403)).body.error).toBe("FORBIDDEN");
      await setCap(20);
      const second = await priced(11, 25000);
      for (const [kind, value] of [["percent", 21], ["amount", 5001]]) {
        expect((await post(first, { kind, value, reason: "Prueba" }, staff).expect(403)).body)
          .toEqual({ error: "DISCOUNT_CAP", message: "Tu descuento máximo es 20 %. Pídele al dueño que lo autorice." });
      }
      await post(first, { ...percent, value: 20 }, staff).expect(201);
      await post(second, amount, staff).expect(201);
      await setCap(10);
      const third = await priced(12, 25000);
      expect((await post(third, percent, staff).expect(403)).body.message).toContain("10 %");
      expect((await post(await priced(13, 0), amount, staff).expect(403)).body.error).toBe("DISCOUNT_CAP");
      await post(third, { ...percent, value: 100 }).expect(201);
      const today = todayInBogota();
      const path = base + "/results?from=" + today + "&to=" + today;
      expect((await owner.get(path).expect(200)).body.manual.byPerson).toEqual([
        { name: "Prueba", uses: 1, discountCOP: 25000 }, { name: "Ana", uses: 2, discountCOP: 10000 },
      ]);
      expect((await staff.get(path).expect(200)).body.manual).toEqual({ uses: 3, discountCOP: 35000, totalCOP: 40000 });
    });

    test("suma una visita y un sello sin reiniciar la tarjeta", async () => {
      await enable();
      const p = await create({ ...calendar, conditionKind: "visits", conditionValue: 2, stampServiceIds: ["corte"] });
      const first = await book(10);
      const second = await book(11);
      await consent();
      await owner.post(payment(first)).expect(201);
      const paid = PanelAppointment.parse((await post(second, amount).expect(201)).body);
      const detail = await owner.get("/panel/api/shops/filo/clients/" + paid.clientId).expect(200);
      expect(ClientDetailResponse.parse(detail.body)).toMatchObject({
        visits: 2, promotions: [{ promotionId: p.id, ready: true, stamps: 2 }],
      });
    });

    test("suma solo los cobros puntuales del día de Bogotá y los quita al anular", async () => {
      await enable();
      const range = { from: "2026-01-20", to: "2026-01-20" };
      const results = async () => PromotionResultsResponse.parse((await owner.get(base + "/results").query(range).expect(200)).body);
      const times = ["2026-01-20T04:59:59Z", "2026-01-20T05:00:00Z", "2026-01-21T04:59:59Z", "2026-01-21T05:00:00Z"];
      const ids: string[] = [];
      for (const [i, time] of times.entries()) {
        const id = await priced(10 + i, 25000);
        ids.push(id);
        await post(id, i === 1 ? percent : amount).expect(201);
        await withShop(shopId, (db) => db.query(
          "UPDATE appointment_charges SET charged_at = $3 WHERE shop_id = $1 AND appointment_id = $2", [shopId, id, time],
        ));
      }
      expect(await results()).toEqual({ ...range, results: [], manual: { byPerson: [{ name: "Prueba", uses: 2, discountCOP: 8750 }], uses: 2, discountCOP: 8750, totalCOP: 41250 } });
      const other = (await pool.query("INSERT INTO shops (slug, name) VALUES ('norte', 'Norte') RETURNING id")).rows[0].id;
      await (await member(other, "owner")).get(otherBase + "/results").query(range).expect(200, { ...range, results: [], manual: emptyManual });
      for (const id of ids.slice(1, 3)) {
        expect((await owner.delete(payment(id)).expect(200)).body.charge).toBeNull();
      }
      expect((await saved()).rows.map((row) => row.appointment_id).sort()).toEqual([ids[0], ids[3]]);
      expect((await results()).manual).toEqual(emptyManual);
    });

    test("la base rechaza motivo con promoción, sin descuento o demasiado corto", async () => {
      const p = await create(calendar);
      const id = await priced(10, 25000);
      for (const [promotion, discount, reason] of [[p.id, 500, "Prueba"], [null, 0, "Prueba"], [null, 500, "ab"]]) {
        await expect(withShop(shopId, (db) => db.query(
          `INSERT INTO appointment_charges (shop_id, appointment_id, list_price_cop, total_cop, charged_by,
             promotion_id, promotion_summary, discount_cop, manual_reason)
           VALUES ($1, $2, 25000, 25000 - $4, gen_random_uuid(), $3, CASE WHEN $3::uuid IS NOT NULL THEN 'Prueba' END, $4, $5)`,
          [shopId, id, promotion, discount, reason],
        ))).rejects.toMatchObject({ code: "23514" });
      }
    });
  });

  describe("resultados por promoción", () => {
    const range = { from: "2026-01-20", to: "2026-01-20" };
    const results = async () => PromotionResultsResponse.parse((await owner.get(base + "/results").query(range).expect(200)).body);

    test("cuenta los dos bordes en Bogotá, el historial completo y solo los cobros vigentes", async () => {
      await enable();
      const p = await create(calendar);
      const other = await create({ ...calendar, name: "Otro descuento", rewardValue: 20 });
      await create({ ...calendar, name: "Sin usos" });
      let day = 10;
      async function pay(phone: string | null, promotionId: string | null, time: string) {
        const id = await book(day++, phone);
        const response = await owner.post(payment(id)).send({ promotionId }).expect(201);
        await withShop(shopId, (db) => db.query(
          "UPDATE appointment_charges SET charged_at = $3 WHERE shop_id = $1 AND appointment_id = $2",
          [shopId, id, time],
        ));
        return { id, ...PanelAppointment.parse(response.body).charge! };
      }
      const returning = "3101234567";
      const first = "3111234567";
      await pay(returning, null, "2026-01-20T04:59:00Z");
      await pay(null, p.id, "2026-01-20T04:59:00Z");
      const a = await pay(first, p.id, "2026-01-20T05:00:00Z");
      const b = await pay(first, other.id, "2026-01-20T06:00:00Z");
      await pay(returning, p.id, "2026-01-20T10:00:00Z");
      await pay(null, p.id, "2026-01-21T04:59:00Z");
      await pay(null, p.id, "2026-01-21T05:00:00Z");
      const expected = [
        { promotionId: p.id, uses: 3, discountCOP: 3 * a.discountCOP, totalCOP: 3 * a.totalCOP, newClients: 1 },
        { promotionId: other.id, uses: 1, discountCOP: b.discountCOP, totalCOP: b.totalCOP, newClients: 0 },
      ];
      const before = await results();
      expect(before).toEqual({ ...range, manual: emptyManual, results: expect.arrayContaining(expected) });
      expect(before.results).toHaveLength(2);
      await owner.put(`${base}/${p.id}`).send({ ...form, ...calendar, rewardValue: 40 }).expect(200);
      expect((await results()).results).toEqual(expect.arrayContaining(expected));
      await owner.delete(payment(a.id)).expect(200);
      expect((await results()).results).toEqual(expect.arrayContaining([
        { promotionId: p.id, uses: 2, discountCOP: 2 * a.discountCOP, totalCOP: 2 * a.totalCOP, newClients: 0 },
        { ...expected[1], newClients: 1 },
      ]));
      const shop = (await pool.query("INSERT INTO shops (slug, name) VALUES ('norte', 'Norte') RETURNING id")).rows[0].id;
      await (await member(shop, "owner")).get(otherBase + "/results").query(range).expect(200, { ...range, results: [], manual: emptyManual });
    });

    test("solo el dueño puede consultar entre 1 y 92 días incluidos", async () => {
      const path = base + "/results";
      await (await member(shopId, "staff")).get(path).query(range).expect(403);
      await owner.get(path).query({ from: "2026-01-01", to: "2026-04-02" }).expect(200);
      await owner.get(path).query({ from: "2026-01-01", to: "2026-04-03" }).expect(400);
      await owner.get(path).query({ ...range, to: "2026-01-19" }).expect(400);
      await owner.get(path).query({ ...range, to: "2026-02-30" }).expect(400);
      await owner.get(path).query({ from: range.from }).expect(400);
    });
  });

  test("sin cuerpo, con objeto vacío o con promoción nula cobra el precio reservado", async () => {
    await enable();
    await create(calendar);
    for (const [index, body] of [undefined, {}, { promotionId: null }].entries()) {
      const post = owner.post(payment(await book(10 + index)));
      if (body) post.send(body);
      const a = PanelAppointment.parse((await post.expect(201)).body);
      expect(a.charge).toMatchObject({ totalCOP: a.priceCOP, listPriceCOP: a.priceCOP, discountCOP: 0, promotionSummary: null, manualReason: null });
    }
  });

  test("el empleado elige una sola promoción y la agenda conserva el cobro tras editarla", async () => {
    await enable();
    const id = await book(15);
    const fields = { ...calendar, serviceIds: ["corte"], barberIds: ["carlos"], rewardValue: 20 };
    const p = await create(fields);
    await create({ ...calendar, rewardValue: 50 });
    await pool.query("UPDATE services SET name = 'Corte clásico' WHERE shop_id = $1 AND id = 'corte'", [shopId]);
    const staff = await member(shopId, "staff");
    const paid = PanelAppointment.parse((await staff.post(payment(id)).send({ promotionId: p.id }).expect(201)).body);
    expect(paid.charge).toMatchObject({
      listPriceCOP: paid.priceCOP, discountCOP: paid.priceCOP / 5, totalCOP: paid.priceCOP * 0.8,
      promotionSummary: "20 % de descuento en Corte clásico, con Carlos.",
    });
    await owner.put(`${base}/${p.id}`).send({ ...form, ...fields, rewardValue: 40 }).expect(200);
    const agenda = await owner.get("/panel/api/shops/filo/agenda?from=2026-01-15&to=2026-01-15").expect(200);
    expect(AgendaResponse.parse(agenda.body).appointments[0]?.charge).toEqual(paid.charge);
  });

  test("rechaza promociones inválidas, inexistentes, desactivadas o incompatibles sin registrar cobros", async () => {
    const id = await book(15);
    const p = await create(calendar);
    const reject = async (promotionId: string) => {
      const response = await owner.post(payment(id)).send({ promotionId }).expect(409);
      expect(response.body).toEqual({ error: "PROMOTION_UNAVAILABLE", message: "Esta promoción ya no aplica. Revisa la sugerencia." });
    };
    await reject(p.id);
    await enable();
    await owner.post(payment(id)).send({ promotionId: "mal" }).expect(400);
    await reject(randomUUID());
    await reject((await create()).id);
    for (const status of ["paused", "off"]) {
      await state(p.id, status);
      await reject(p.id);
    }
    expect((await pool.query("SELECT 1 FROM appointment_charges WHERE shop_id = $1", [shopId])).rows).toEqual([]);
  });

  test("dos citas compiten por el último uso y solo una consigue cobrar", async () => {
    await enable();
    const p = await create({ ...calendar, maxUsesTotal: 1 });
    const ids = [await book(10), await book(11, null)];
    const results = await Promise.all(ids.map((id) => owner.post(payment(id)).send({ promotionId: p.id })));
    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    expect(results.find((r) => r.status === 409)?.body.error).toBe("PROMOTION_UNAVAILABLE");
    await owner.post(payment(await book(12))).send({ promotionId: p.id }).expect(409);
    expect((await pool.query("SELECT promotion_id FROM appointment_charges WHERE shop_id = $1", [shopId])).rows)
      .toEqual([{ promotion_id: p.id }]);
  });

  test.each(["visits", "first_visit"])("%s no se puede repetir al cobrar dos citas consecutivas ya iniciadas", async (conditionKind) => {
    await enable();
    const stamps = conditionKind === "visits";
    const p = await create({ ...calendar, conditionKind, conditionValue: stamps ? 2 : null });
    if (stamps) {
      await charge(await book(10), null);
      await charge(await book(11), null);
    }
    const cut = await book(12);
    const { rows: [beard] } = await pool.query(
      `INSERT INTO appointments (shop_id, barber_id, service_id, client_name, client_phone, start_at, end_at)
       SELECT shop_id, barber_id, 'barba', client_name, client_phone, end_at, end_at + interval '20 min'
       FROM appointments WHERE shop_id = $1 AND id = $2 RETURNING id`, [shopId, cut],
    );
    await consent();
    expect((await offers(beard.id)).map((o) => o.promotionId)).toEqual([p.id]);
    await owner.post(payment(cut)).send({ promotionId: p.id }).expect(201);
    // Corte a las 10:00 y barba a las 10:30. El canje llega después de empezar ambas citas.
    await pool.query(`UPDATE appointment_charges SET charged_at = '2026-01-12T10:40:00-05:00'
      WHERE shop_id = $1 AND appointment_id = $2`, [shopId, cut]);
    expect(await offers(beard.id)).toEqual([]);
    const rejected = await owner.post(payment(beard.id)).send({ promotionId: p.id }).expect(409);
    expect(rejected.body.error).toBe("PROMOTION_UNAVAILABLE");
  });

  test("la ficha omite la lectura de sellos sin autorización o con el interruptor apagado", async () => {
    await create({ ...calendar, conditionKind: "visits", conditionValue: 2 });
    await charge(await book(10), null);
    const { rows: [client] } = await pool.query("SELECT id FROM clients WHERE shop_id = $1 AND phone = '3101234567'", [shopId]);
    const detail = async () => ClientDetailResponse.parse((await owner.get("/panel/api/shops/filo/clients/" + client.id).expect(200)).body);
    const query = jest.spyOn(pg.Client.prototype, "query");
    const reads = () => query.mock.calls.filter(([sql]) => String(sql).includes('ch.charged_at AS "chargedAt"')
      && String(sql).includes('ch.promotion_id AS "promotionId"'));
    try {
      await enable();
      expect(await detail()).toMatchObject({ promotions: [], visits: 1 });
      await consent();
      await owner.put(base + "/enabled").send({ enabled: false }).expect(200);
      expect(await detail()).toMatchObject({ promotions: [], visits: 1 });
      expect(reads()).toHaveLength(0);
      await enable();
      expect((await detail()).promotions[0]).toMatchObject({ stamps: 1 });
      expect(reads()).toHaveLength(1);
    } finally {
      query.mockRestore();
    }
  });

  test("el avance coincide para ambos roles, se recupera al anular y queda aislado por barbería", async () => {
    await enable();
    const p = await create({ ...calendar, conditionKind: "visits", conditionValue: 2, serviceIds: ["corte"] });
    await charge(await book(10), null);
    await charge(await book(11), null);
    const redeem = await book(12);
    await consent();
    await pool.query("UPDATE services SET name = 'Corte clásico' WHERE shop_id = $1 AND id = 'corte'", [shopId]);
    const { rows: [client] } = await pool.query("SELECT id FROM clients WHERE shop_id = $1 AND phone = '3101234567'", [shopId]);
    const url = "/panel/api/shops/filo/clients/" + client.id;
    const progress = async (agent = owner) => ClientDetailResponse.parse((await agent.get(url).expect(200)).body).promotions;
    const initial = await progress();
    expect(initial).toMatchObject([{ promotionId: p.id, ready: true, stamps: 2, summary: expect.stringContaining("Corte clásico") }]);
    expect(await progress(await member(shopId, "staff"))).toEqual(initial);
    await owner.post(payment(redeem)).send({ promotionId: p.id }).expect(201);
    expect(await progress()).toEqual([]);
    await owner.delete(payment(redeem)).expect(200);
    expect(await progress()).toEqual(initial);
    const other = (await pool.query("INSERT INTO shops (slug, name) VALUES ('norte', 'Norte') RETURNING id")).rows[0].id;
    await (await member(other, "owner")).get(url.replace("/filo/", "/norte/")).expect(404);
  });

  test("canjear reinicia los sellos y anular recupera el premio para la cita siguiente", async () => {
    await enable();
    const p = await create({ ...calendar, conditionKind: "visits", conditionValue: 2 });
    const first = await book(10);
    const second = await book(11);
    const redeem = await book(12);
    const next = await book(13);
    await consent();
    // Simular cada cobro en su fecha para que sea anterior al inicio de la siguiente cita.
    for (const id of [first, second, redeem]) {
      await owner.post(payment(id)).send({ promotionId: id === redeem ? p.id : null }).expect(201);
      await pool.query(`UPDATE appointment_charges ch SET charged_at = a.end_at FROM appointments a
        WHERE ch.shop_id = $1 AND ch.appointment_id = $2 AND a.shop_id = ch.shop_id AND a.id = ch.appointment_id`, [shopId, id]);
    }
    expect(await offers(next)).toEqual([]);
    await owner.delete(payment(redeem)).expect(200);
    expect((await offers(next)).map((o) => o.promotionId)).toEqual([p.id]);
  });

  test("la ruta usa las reglas guardadas de canje, premio, vencimiento, redondeo y clientes de paso", async () => {
    await enable();
    const stamps = await create({ ...calendar, conditionKind: "visits", conditionValue: 2, stampsExpireMonths: 1,
      stampsRewardOn: "completing", redeemVisitEarnsStamp: true, stampsExpiryMode: "card", discountRounding: 1000 });
    const first = await book(10);
    const current = await book(15);
    await consent();
    await charge(first, stamps.id);
    await pool.query("UPDATE appointments SET price_cop = 25700 WHERE shop_id = $1 AND id = $2", [shopId, current]);
    expect(await offers(current)).toEqual([expect.objectContaining({ promotionId: stamps.id, discountCOP: 2000 })]);
    // Al vencer la tarjeta del canje también se pierde el sello del día 11.
    const other = await create({ ...calendar, maxUsesPerClient: 1, walkInWithClientCap: "deny" });
    await charge(await book(11), other.id);
    await pool.query("UPDATE appointment_charges SET charged_at = '2025-12-15T16:00Z' WHERE shop_id = $1 AND appointment_id = $2",
      [shopId, first]);
    expect(await offers(current)).toEqual([]);
    expect(await offers(await book(16, null))).toEqual([]);
    expect((await offers(await book(17, "3101234568"))).map((p) => p.promotionId)).toEqual([other.id]);
  });

  test("a igual descuento gana la promoción más antigua aunque su id sea mayor", async () => {
    await enable();
    const older = "ffffffff-ffff-4fff-8fff-ffffffffffff";
    const newer = "00000000-0000-4000-8000-000000000001";
    await pool.query(
      `INSERT INTO promotions (shop_id, id, name, condition_kind, reward_kind, reward_value, created_at)
       VALUES ($1, $2, 'Primera', 'always', 'percent', 10, '2026-01-01'),
              ($1, $3, 'Segunda', 'always', 'percent', 10, '2026-01-02')`, [shopId, older, newer],
    );
    expect((await offers(await book(15))).map((p) => p.promotionId)).toEqual([older, newer]);
  });

  test("interruptor, autorización, empleado, precio reservado, anticipación y cliente de paso", async () => {
    const id = await book(15);
    const walkIn = await book(16, null);
    const offer = await create({ ...calendar, conditionKind: "advance", conditionValue: 24 });
    await create({ ...calendar, conditionKind: "first_visit", rewardValue: 30 });
    await create({ ...calendar, conditionKind: "birthday", conditionValue: 0, rewardValue: 20 });
    await request(app).get(url(id)).expect(401);
    expect(await offers(id)).toEqual([]);
    await enable();
    const price = (await pool.query("SELECT price_cop FROM appointments WHERE shop_id = $1 AND id = $2", [shopId, id])).rows[0].price_cop;
    expect(await offers(id)).toEqual([expect.objectContaining({ promotionId: offer.id, kind: "calendar", totalCOP: price * 0.9 })]);
    await consent();
    expect((await offers(id, await member(shopId, "staff"))).map((p) => p.kind)).toEqual(["personal", "personal", "calendar"]);
    expect((await offers(walkIn)).map((p) => p.kind)).toEqual(["calendar"]);
    await pool.query("UPDATE appointments SET created_at = NULL WHERE shop_id = $1 AND id = $2", [shopId, walkIn]);
    expect(await offers(walkIn)).toEqual([]);
    await pool.query("UPDATE appointments SET status = 'cancelled' WHERE shop_id = $1 AND id = $2", [shopId, id]);
    expect(await offers(id)).toEqual([]);
  });

  test("topes por ficha y totales, sellos solo de cobros y cita ya cobrada", async () => {
    await enable();
    const capped = await create({ ...calendar, maxUsesTotal: 2, maxUsesPerClient: 1 });
    const stamps = await create({ ...calendar, conditionKind: "visits", conditionValue: 2 });
    const first = await book(10);
    const second = await book(11);
    const current = await book(15);
    const other = await book(16, "3101234568");
    await charge(first, capped.id);
    expect(await offers(first)).toEqual([]);
    expect(await offers(current)).toEqual([]);
    await consent();
    expect(await offers(current)).toEqual([]);
    expect((await offers(other)).map((p) => p.promotionId)).toEqual([capped.id]);
    await charge(other, capped.id);
    expect(await offers(await book(17, null))).toEqual([]);
    await owner.post(url(second).replace("/promotions", "/charge")).expect(201);
    await pool.query("UPDATE appointment_charges SET charged_at = '2026-01-11T16:00Z' WHERE shop_id = $1 AND appointment_id = $2", [shopId, second]);
    expect((await offers(current)).map((p) => p.promotionId)).toEqual([stamps.id]);
  });

  test("una cita ajena da 404 y el mismo código en dos barberías conserva el aislamiento", async () => {
    await enable();
    const p = await create(calendar);
    const otherId = (await pool.query("INSERT INTO shops (slug, name, promotions_enabled) VALUES ('norte', 'Norte', true) RETURNING id")).rows[0].id;
    await seedBarber(otherId, "carlos", "Carlos");
    await seedService(otherId, "corte", "Corte", 30, 10000);
    const other = await member(otherId, "owner");
    const id = await book(15, null, otherId);
    await owner.get(url(id)).expect(404);
    await owner.get(url(id).replace("/filo/", "/norte/")).expect(404);
    expect(await book(15)).toBe(id);
    expect((await offers(id)).map((item) => item.promotionId)).toEqual([p.id]);
    await other.get(url(id).replace("/filo/", "/norte/")).expect(200, []);
    const foreign = await other.post(payment(id).replace("/filo/", "/norte/")).send({ promotionId: p.id }).expect(409);
    expect(foreign.body.error).toBe("PROMOTION_UNAVAILABLE");
    expect((await pool.query("SELECT 1 FROM appointment_charges WHERE shop_id = $1", [otherId])).rows).toEqual([]);
  });
});

const state = async (id: string, status: string) =>
  Promotion.parse((await owner.patch(`${base}/${id}/status`).send({ status }).expect(200)).body);

test("la API devuelve los valores anteriores sin que el cliente tenga que rellenarlos", async () => {
  await pool.query(`INSERT INTO promotions (shop_id, name, condition_kind, reward_kind, reward_value)
    VALUES ($1, 'Anterior', 'always', 'percent', 15)`, [shopId]);
  expect((await owner.get(base).expect(200)).body.promotions).toMatchObject([{ stampsRewardOn: "next",
    redeemVisitEarnsStamp: false, stampsExpiryMode: "each", walkInWithClientCap: "allow", discountRounding: 1 }]);
});

test("el dueño guarda las reglas y el empleado solo puede consultarlas", async () => {
  const staff = await member(shopId, "staff");
  const rules = { maxUsesPerClient: 2, walkInWithClientCap: "deny" };
  const p = await create(rules);
  expect((await list()).promotions[0]).toMatchObject(rules);
  const changes = { name: "Sellos", conditionKind: "visits", conditionValue: 3, stampsExpireMonths: 6,
    stampsRewardOn: "completing", redeemVisitEarnsStamp: true, stampsExpiryMode: "card",
    rewardKind: "percent", rewardValue: 15, discountRounding: 100 };
  await staff.put(base + "/" + p.id).send(changes).expect(403);
  await owner.put(base + "/" + p.id).send(changes).expect(200);
  expect((await staff.get(base).expect(200)).body.promotions).toMatchObject([{ ...changes, walkInWithClientCap: "allow" }]);
  await owner.post(base).send({ ...form, discountRounding: 1000 }).expect(400);
});

test("Postgres comprueba las reglas incluso en escrituras directas", async () => {
  await create();
  for (const assignments of [
    "stamps_reward_on = 'completing'", "redeem_visit_earns_stamp = true", "discount_rounding = 100",
    "condition_kind = 'visits', condition_value = 2, stamps_expiry_mode = 'card'",
    "condition_kind = 'visits', condition_value = 2, stamps_reward_on = 'later'",
    "condition_kind = 'visits', condition_value = 2, stamps_expire_months = 6, stamps_expiry_mode = 'bad'",
    "walk_in_with_client_cap = 'deny'", "walk_in_with_client_cap = 'bad', max_uses_per_client = 1",
    "condition_kind = 'first_visit', walk_in_with_client_cap = 'deny', max_uses_per_client = 1",
    "reward_kind = 'percent', reward_value = 20, discount_rounding = 10",
  ]) {
    await expect(pool.query(`UPDATE promotions SET ${assignments} WHERE shop_id = $1`, [shopId])).rejects.toMatchObject({ code: "23514" });
  }
});

test("crear, reemplazar sin cambiar el estado, apagar y reactivar. Registro por id", async () => {
  const p = await create();
  expect(p).toMatchObject({ ...form, status: "active", kind: "calendar", summary: "Los martes, Barba a $20.000." });
  const url = `${base}/${p.id}`;
  expect((await state(p.id, "paused")).status).toBe("paused");
  const changes = { name: "Sellos", conditionKind: "visits", conditionValue: 6, rewardKind: "percent", rewardValue: 50,
    maxUsesTotal: 80, maxUsesPerClient: 2, validFrom: "2027-01-01", validTo: "2027-01-31",
    startMin: 540, endMin: 720, barberIds: ["andres"], stampServiceIds: ["corte-barba"], stampsExpireMonths: 12 };
  const edited = Promotion.parse((await owner.put(url).send(changes).expect(200)).body);
  expect(edited).toMatchObject({ ...changes, id: p.id, createdAt: p.createdAt, status: "paused", kind: "personal",
    serviceIds: null, weekdays: null });
  expect((await list()).promotions).toEqual([edited]);
  expect((await pool.query("SELECT updated_at > created_at AS changed FROM promotions")).rows[0].changed).toBe(true);
  expect((await state(p.id, "off")).status).toBe("off");
  expect((await state(p.id, "active")).status).toBe("active");
  expect(p.used).toBe(false);
  await owner.delete(url).expect(204);
  expect((await list()).promotions).toEqual([]);
  await owner.delete(url).expect(404);
  const log = await pool.query("SELECT action, target FROM audit_log WHERE action LIKE 'promotion.%' ORDER BY id");
  expect(log.rows).toEqual(["create", "status", "update", "status", "status", "delete"].map((action) => ({ action: "promotion." + action, target: p.id })));
});

test("el interruptor se refleja en la sesión y no altera la lista ordenada por estado y fecha", async () => {
  const enabled = async () => OwnerResponse.parse((await owner.get("/auth/me").expect(200)).body).shops[0]?.promotionsEnabled;
  expect(await enabled()).toBe(false);
  expect(await list()).toEqual({ enabled: false, promotions: [] });
  const first = await create();
  const paused = await state((await create()).id, "paused");
  const off = await state((await create()).id, "off");
  const last = await create();
  for (const value of [true, false]) {
    await owner.put(base + "/enabled").send({ enabled: value }).expect(200, { enabled: value });
    expect(await enabled()).toBe(value);
    expect(await list()).toEqual({ enabled: value, promotions: [last, first, paused, off] });
  }
  expect((await pool.query("SELECT shop_id FROM audit_log WHERE action = 'promotions.enabled'")).rows)
    .toEqual([{ shop_id: shopId }, { shop_id: shopId }]);
});

test("sin sesión 401, empleado solo lee y los cuerpos e ids inválidos se rechazan", async () => {
  await request(app).get(base).expect(401);
  const p = await create();
  const staff = await member(shopId, "staff");
  expect(PromotionsResponse.parse((await staff.get(base).expect(200)).body).promotions).toEqual([p]);
  const url = `${base}/${p.id}`;
  await staff.post(base).send(form).expect(403);
  await staff.put(url).send(form).expect(403);
  await staff.patch(url + "/status").send({ status: "off" }).expect(403);
  await staff.put(base + "/enabled").send({ enabled: true }).expect(403);
  await owner.put(base + "/enabled").send({ enabled: 1 }).expect(400);
  await owner.post(base).send({ ...form, serviceIds: [] }).expect(400);
  await owner.put(base + "/mal").send(form).expect(400);
  await owner.patch(url + "/status").send({ status: "deleted" }).expect(400);
});

test("otra barbería no ve la promoción ni puede cambiarla. RLS también protege la consulta sin filtro", async () => {
  const p = await create();
  const otherId = (await pool.query("INSERT INTO shops (slug, name) VALUES ('norte', 'Norte') RETURNING id")).rows[0].id;
  const other = await member(otherId, "owner");
  await other.get(base).expect(404);
  await other.get(otherBase).expect(200, { enabled: false, promotions: [] });
  await other.put(otherBase + "/" + p.id).send(form).expect(404);
  await other.patch(otherBase + "/" + p.id + "/status").send({ status: "off" }).expect(404);
  expect((await withShop(otherId, (db) => db.query("SELECT * FROM promotions"))).rows).toEqual([]);
  expect((await pool.query("SELECT id FROM promotions")).rows).toEqual([{ id: p.id }]);
  await other.delete(otherBase + "/" + p.id).expect(404);
  expect((await withShop(otherId, (db) => db.query("DELETE FROM promotions"))).rowCount).toBe(0);
  expect((await list()).promotions).toEqual([p]);
  await seedBarber(otherId, "otro", "Otro");
  await seedService(otherId, "otro", "Otro", 30, 10000);
  for (const fields of [{ serviceIds: ["otro"] }, { barberIds: ["otro"] },
    { conditionKind: "visits", conditionValue: 5, stampServiceIds: ["otro"] }]) {
    expect((await owner.post(base).send({ ...form, ...fields }).expect(400)).body.error).toBe("INVALID_INPUT");
  }
});

test("nombres actuales, combos explícitos e inactivos que solo se pueden conservar", async () => {
  await seedBarber(shopId, "prueba", "Juan");
  const fields = { ...form, barberIds: ["prueba"], conditionKind: "visits", conditionValue: 4, stampServiceIds: ["corte"] };
  const p = await create(fields);
  await pool.query("UPDATE services SET active = false, name = 'Perfilado' WHERE shop_id = $1 AND id IN ('barba', 'corte')", [shopId]);
  await pool.query("UPDATE barbers SET active = false, name = 'Pedro' WHERE shop_id = $1 AND id = 'prueba'", [shopId]);
  expect((await list()).promotions[0]?.summary).toContain("Perfilado a $20.000, con Pedro");
  const saved = await owner.put(base + "/" + p.id).send({ ...fields, name: "Nuevo nombre" }).expect(200);
  expect(Promotion.parse(saved.body)).toMatchObject({ serviceIds: ["barba"], barberIds: ["prueba"], stampServiceIds: ["corte"] });
  const active = await create({ serviceIds: ["corte-barba"] });
  for (const extra of [{ serviceIds: ["barba"] }, { barberIds: ["prueba"] },
    { conditionKind: "visits", conditionValue: 2, stampServiceIds: ["corte"] }]) {
    const body = { ...form, serviceIds: ["corte-barba"], ...extra };
    expect((await owner.post(base).send(body).expect(400)).body.error).toBe("INVALID_INPUT");
    expect((await owner.put(base + "/" + active.id).send(body).expect(400)).body.error).toBe("INVALID_INPUT");
  }
});

test("dos altas con 99 apagadas solo permiten una más", async () => {
  await pool.query(
    `INSERT INTO promotions (shop_id, name, status, condition_kind, reward_kind, reward_value)
     SELECT $1, 'Prueba', 'off', 'always', 'percent', 10 FROM generate_series(1, 99)`, [shopId],
  );
  const results = await Promise.all([owner.post(base).send(form), owner.post(base).send(form)]);
  expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
  expect(results.find((r) => r.status === 409)?.body).toEqual({ error: "CONFLICT", message: "Llegaste al máximo de promociones" });
  const { promotions } = await list();
  expect(promotions).toHaveLength(100);
  await owner.delete(base + "/" + promotions.find((p) => p.status === "off")!.id).expect(204);
  await create();
  expect((await list()).promotions).toHaveLength(100);
});

test("la base rechaza combinaciones inválidas incluso sin pasar por Zod", async () => {
  const sql = `INSERT INTO promotions (shop_id, name, condition_kind, condition_value, reward_kind, reward_value,
    service_ids, weekdays, start_min, end_min, stamps_expire_months) VALUES ($1,'Prueba',$2,$3,$4,$5,$6,$7,$8,$9,$10)`;
  const valid = { condition: "always", value: null, reward: "percent", amount: 10, services: null,
    days: null, start: null, end: null, expiry: null };
  for (const change of [
    { condition: "visits" }, { condition: "birthday", value: 16 }, { amount: null }, { reward: "free", amount: null },
    { reward: "fixed_price" }, { services: [] }, { days: [7] }, { start: 10 }, { start: 100, end: 60 }, { expiry: 12 },
  ]) {
    const args = [shopId, ...Object.values({ ...valid, ...change })];
    await expect(pool.query(sql, args)).rejects.toMatchObject({ code: "23514" });
  }
});

test("el cobro exige una promoción de su barbería", async () => {
  await pool.query(
    `INSERT INTO appointments (shop_id, barber_id, service_id, client_name, start_at, end_at)
     VALUES ($1, 'carlos', 'corte', 'Prueba', now() - interval '1 hour', now())`, [shopId],
  );
  await expect(pool.query(
    `INSERT INTO appointment_charges (shop_id, appointment_id, list_price_cop, total_cop, charged_by, promotion_id, promotion_summary)
     SELECT shop_id, id, price_cop, price_cop, gen_random_uuid(), gen_random_uuid(), 'Prueba' FROM appointments`,
  )).rejects.toMatchObject({ code: "23503" });
});
