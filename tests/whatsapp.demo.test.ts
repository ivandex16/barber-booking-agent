// Demo pública del simulador (WHATSAPP_SIMULATOR=demo). El bot es un eco. Solo la prueba de limpieza usa Postgres.
// Lo importante: un visitante no puede ver, escribir como ni borrar la conversación de otro.

import express from "express";
import request from "supertest";
import { pool, resetDb } from "../src/api/db";
import { filoShopId } from "./setup/shop";
import {
  createDailyBudget,
  createRateLimiter,
  createVisitorCookies,
  createVisitorRegistry,
  DEMO_COOKIE,
  deleteOldDemoData,
  isDemoPhone,
  randomDemoPhone,
  readCookie,
} from "../src/whatsapp/demo";
import { createWhatsAppSimulator, type DemoOptions, type SimEntry } from "../src/whatsapp/simulator";

describe("cookie firmada del visitante", () => {
  const cookies = createVisitorCookies("secreto");

  test("ida y vuelta: encode → decode da el mismo celular", () => {
    expect(cookies.decode(cookies.encode("3991234567"))).toBe("3991234567");
  });

  test("cambiar el número o la firma la invalida", () => {
    const value = cookies.encode("3991234567");
    expect(cookies.decode(value.replace("3991234567", "3997654321"))).toBeNull();
    expect(cookies.decode(value.slice(0, -2) + "xx")).toBeNull();
    expect(cookies.decode("3991234567")).toBeNull();
    expect(cookies.decode(undefined)).toBeNull();
  });

  test("una cookie firmada con otro secreto (p. ej. antes de reiniciar) no sirve", () => {
    expect(createVisitorCookies("otro").decode(cookies.encode("3991234567"))).toBeNull();
  });

  test("solo acepta celulares de la demo (399…)", () => {
    expect(cookies.decode(cookies.encode("3001234567"))).toBeNull();
    for (let i = 0; i < 20; i++) expect(isDemoPhone(randomDemoPhone())).toBe(true);
  });

  test("readCookie encuentra la cookie entre otras y aguanta basura", () => {
    expect(readCookie("a=1; filo_demo=abc.def; b=2", "filo_demo")).toBe("abc.def");
    expect(readCookie("filo_demo=%E0%A4%A", "filo_demo")).toBeUndefined();
    expect(readCookie(undefined, "filo_demo")).toBeUndefined();
  });
});

describe("límites", () => {
  test("ventana deslizante: 3 mensajes y el cuarto espera", () => {
    let t = 0;
    const limiter = createRateLimiter({ limit: 3, windowMs: 1000, now: () => t });
    expect([limiter.take("a"), limiter.take("a"), limiter.take("a")].every((r) => r.ok)).toBe(true);
    t = 400;
    expect(limiter.take("a")).toEqual({ ok: false, retryAfterMs: 600 });
    expect(limiter.take("b").ok).toBe(true); // otro visitante no se afecta
    t = 1001;
    expect(limiter.take("a").ok).toBe(true);
  });

  test("tope diario: se acaba y vuelve al día siguiente (hora de Bogotá)", () => {
    let t = Date.parse("2026-12-15T12:00:00Z");
    const budget = createDailyBudget(2, () => t);
    expect([budget.take(), budget.take(), budget.take()]).toEqual([true, true, false]);
    t = Date.parse("2026-12-16T04:59:00Z"); // 11:59 p. m. en Bogotá: sigue siendo el 15
    expect(budget.take()).toBe(false);
    t = Date.parse("2026-12-16T05:01:00Z"); // 12:01 a. m. del 16
    expect(budget.take()).toBe(true);
  });

  test("registro de visitantes: olvida al más viejo si hay demasiados, y a los inactivos", () => {
    let t = 0;
    const evicted: string[] = [];
    const reg = createVisitorRegistry({ maxVisitors: 2, idleMs: 100, onEvict: (p) => evicted.push(p), now: () => t });
    reg.touch("a");
    reg.touch("b");
    reg.touch("a"); // "a" vuelve a ser reciente
    reg.touch("c"); // sobra uno: se va "b", el más viejo
    expect(evicted).toEqual(["b"]);
    t = 50;
    reg.touch("c");
    t = 120;
    reg.sweep(); // "a" lleva 120 ms sin actividad; "c" solo 70
    expect(evicted).toEqual(["b", "a"]);
    expect(reg.size()).toBe(1);
  });
});

describe("limpieza de datos de la demo", () => {
  test("borra solo lo de los celulares 399…, primero las sesiones", async () => {
    const calls: string[] = [];
    const n = await deleteOldDemoData(async (sql, params) => {
      calls.push(sql.replace(/\s+/g, " "));
      expect(params).toEqual(sql.startsWith("DELETE FROM clients") ? undefined : [24]);
      return { rowCount: 3 };
    });
    expect(n).toBe(3);
    expect(calls[0]).toMatch(/^DELETE FROM booking_sessions WHERE client_phone LIKE '399%'/);
    expect(calls[1]).toMatch(/^DELETE FROM appointments WHERE client_phone LIKE '399%'/);
    expect(calls[2]).toMatch(/^DELETE FROM clients c WHERE c.phone LIKE '399%'/);
    expect(calls[3]).toMatch(/^DELETE FROM whatsapp_inbound WHERE from_phone LIKE '57399%'/);
  });

  test("borra la ficha de demo solo si ya no tiene citas y conserva las ajenas a la demo", async () => {
    await resetDb();
    const shopId = await filoShopId();
    const old = "3991111111";
    const recent = "3992222222";
    const other = "3001234567";
    const appointment = async (phone: string, hoursAgo: number) => {
      const { rows } = await pool.query(
        `INSERT INTO appointments (shop_id, barber_id, service_id, client_name, client_phone, start_at, end_at, created_at)
         SELECT $1, 'carlos', 'corte', 'Ana', $2, t, t + interval '30 minutes', t
         FROM (SELECT now() - make_interval(hours => $3) AS t) AS slot
         RETURNING id, client_id`,
        [shopId, phone, hoursAgo],
      );
      return rows[0];
    };

    const paid = await appointment(old, 48);
    await pool.query(
      `INSERT INTO appointment_charges (shop_id, appointment_id, list_price_cop, total_cop, charged_by)
       VALUES ($1, $2, 25000, 25000, gen_random_uuid())`, [shopId, paid.id],
    );
    await appointment(recent, 36);
    const keep = await appointment(recent, 1);
    // Sin citas, para que solo el prefijo proteja esta ficha.
    await pool.query("INSERT INTO clients (shop_id, phone, name) VALUES ($1, $2, 'Bea')", [shopId, other]);
    const profiles = async () => (await pool.query("SELECT * FROM clients ORDER BY phone")).rows;
    const before = await profiles();
    expect(before.map((c) => c.phone)).toEqual([other, old, recent]);

    expect(await deleteOldDemoData((sql, params) => pool.query(sql, params))).toBe(2);
    expect((await pool.query("SELECT id, client_id FROM appointments")).rows).toEqual([keep]);
    expect((await pool.query("SELECT * FROM appointment_charges")).rows).toEqual([]);
    expect(await profiles()).toEqual(before.filter((c) => c.phone !== old));
  });
});

/** Simulador en modo demo con un bot de eco: responde "eco: <texto>" a quien escribió. */
function setup(demo: DemoOptions = {}) {
  const forgotten: string[] = [];
  const sim = createWhatsAppSimulator({
    appSecret: "s",
    onForget: (wa) => forgotten.push(wa),
    demo: { cookies: createVisitorCookies("secreto-de-prueba"), ...demo },
    deliver: async (raw) => {
      const msg = JSON.parse(raw).entry[0].changes[0].value.messages[0];
      await sim.fetch("https://graph.facebook.com/v27.0/SIMULATOR/messages", {
        method: "POST",
        body: JSON.stringify({ to: msg.from, type: "text", text: { body: `eco: ${msg.text?.body ?? msg.type}` } }),
      });
      return 200;
    },
  });
  const app = express();
  app.use("/dev/whatsapp", sim.router);
  return { app, sim, forgotten };
}

/** Un navegador: entra a la página (recibe su cookie) y devuelve su celular asignado. */
async function visitor(app: express.Express) {
  const agent = request.agent(app);
  const page = await agent.get("/dev/whatsapp");
  expect(page.status).toBe(200);
  const phone = /"phone":"(399\d{7})"/.exec(page.text)![1]!;
  return { agent, phone, page };
}

const bodies = (entries: SimEntry[]) =>
  entries.map((e) => (e.direction === "in" ? `in:${e.message.text}` : `out:${(e.message.text as { body: string }).body}`));

describe("simulador en modo demo", () => {
  test("la página asigna un celular 399…, pone una cookie httpOnly y su JS compila", async () => {
    const { app } = setup();
    const { page, phone } = await visitor(app);
    expect(isDemoPhone(phone)).toBe(true);
    const cookie = String(page.headers["set-cookie"]);
    expect(cookie).toContain(`${DEMO_COOKIE}=`);
    expect(cookie).toContain("HttpOnly");
    expect(page.text).toContain("Demo pública");
    const script = page.text.split("<script>")[1]!.split("</script>")[0]!;
    expect(() => new Function(script)).not.toThrow();
  });

  test("detrás de HTTPS (Render/Vercel) la cookie es Secure", async () => {
    const { app } = setup();
    const res = await request(app).get("/dev/whatsapp").set("X-Forwarded-Proto", "https");
    expect(String(res.headers["set-cookie"])).toContain("Secure");
  });

  test("al volver con la cookie conserva el mismo celular", async () => {
    const { app } = setup();
    const { agent, phone } = await visitor(app);
    const again = await agent.get("/dev/whatsapp");
    expect(again.text).toContain(`"phone":"${phone}"`);
  });

  test("cada visitante ve solo su conversación", async () => {
    const { app } = setup();
    const ana = await visitor(app);
    const beto = await visitor(app);
    expect(ana.phone).not.toBe(beto.phone);

    await ana.agent.post("/dev/whatsapp/send").send({ text: "hola soy Ana" });
    await beto.agent.post("/dev/whatsapp/send").send({ text: "hola soy Beto" });

    expect(bodies((await ana.agent.get("/dev/whatsapp/messages")).body)).toEqual(["in:hola soy Ana", "out:eco: hola soy Ana"]);
    expect(bodies((await beto.agent.get("/dev/whatsapp/messages")).body)).toEqual(["in:hola soy Beto", "out:eco: hola soy Beto"]);
    // Pedir el celular de Ana por la URL no sirve: manda la cookie.
    expect(bodies((await beto.agent.get(`/dev/whatsapp/messages?phone=${ana.phone}`)).body)).not.toContain("in:hola soy Ana");
  });

  test("el celular del body se ignora: nadie escribe como otro", async () => {
    const { app, sim } = setup();
    const ana = await visitor(app);
    const beto = await visitor(app);
    await beto.agent.post("/dev/whatsapp/send").send({ phone: ana.phone, text: "me hago pasar por Ana" });
    const entry = sim.messages().find((e) => e.direction === "in")!;
    expect(entry.message.from).toBe(`57${beto.phone}`);
  });

  test("sin cookie, o con una inventada: 401", async () => {
    const { app } = setup();
    expect((await request(app).get("/dev/whatsapp/messages")).status).toBe(401);
    expect((await request(app).post("/dev/whatsapp/send").send({ text: "hola" })).status).toBe(401);
    const forged = createVisitorCookies("otro-secreto").encode("3991234567");
    const res = await request(app).get("/dev/whatsapp/messages").set("Cookie", `${DEMO_COOKIE}=${forged}`);
    expect(res.status).toBe(401);
  });

  test("límite por visitante: el mensaje de más recibe 429 y no llega al bot", async () => {
    const { app, sim } = setup({ messagesPerWindow: 2 });
    const ana = await visitor(app);
    const beto = await visitor(app);
    await ana.agent.post("/dev/whatsapp/send").send({ text: "1" });
    await ana.agent.post("/dev/whatsapp/send").send({ text: "2" });
    const third = await ana.agent.post("/dev/whatsapp/send").send({ text: "3" });
    expect(third.status).toBe(429);
    expect(third.body.error).toBe("RATE_LIMITED");
    expect(third.headers["retry-after"]).toBeDefined();
    expect(sim.messages().filter((e) => e.direction === "in")).toHaveLength(2);
    // A Beto no le afecta el límite de Ana.
    expect((await beto.agent.post("/dev/whatsapp/send").send({ text: "hola" })).status).toBe(200);
  });

  test("un mensaje demasiado largo se rechaza", async () => {
    const { app } = setup({ maxTextLength: 10 });
    const ana = await visitor(app);
    const res = await ana.agent.post("/dev/whatsapp/send").send({ text: "x".repeat(11) });
    expect(res.status).toBe(400);
    expect(res.body.error).toBe("TEXT_TOO_LONG");
  });

  test("Limpiar borra solo tu conversación y le avisa al asistente con tu número", async () => {
    const { app, forgotten } = setup();
    const ana = await visitor(app);
    const beto = await visitor(app);
    await ana.agent.post("/dev/whatsapp/send").send({ text: "hola" });
    await beto.agent.post("/dev/whatsapp/send").send({ text: "hola" });

    expect((await ana.agent.post("/dev/whatsapp/reset")).status).toBe(200);
    expect((await ana.agent.get("/dev/whatsapp/messages")).body).toEqual([]);
    expect((await beto.agent.get("/dev/whatsapp/messages")).body).toHaveLength(2);
    expect(forgotten).toEqual([`57${ana.phone}`]);
  });

  test("con demasiados visitantes se olvida al más viejo (memoria acotada)", async () => {
    const { app, sim, forgotten } = setup({ maxVisitors: 1 });
    const ana = await visitor(app);
    await ana.agent.post("/dev/whatsapp/send").send({ text: "hola" });
    await visitor(app); // llega Beto: no caben los dos
    expect(forgotten).toEqual([`57${ana.phone}`]);
    expect(sim.messages()).toEqual([]);
    expect(sim.visitors()).toBe(1);
  });

  test("las imágenes tienen ids que no se pueden adivinar y hay un tope", async () => {
    const { sim } = setup({ maxMedia: 2 });
    const upload = async () => {
      const form = new FormData();
      form.append("file", new Blob([Buffer.from("png")], { type: "image/png" }), "card.png");
      const res = await sim.fetch("https://graph.facebook.com/v27.0/SIM/media", { method: "POST", body: form });
      return ((await res.json()) as { id: string }).id;
    };
    const ids = [await upload(), await upload(), await upload()];
    for (const id of ids) expect(id).toMatch(/^sim-media-[0-9a-f]{24}$/);
    const app = express();
    app.use(sim.router);
    expect((await request(app).get(`/media/${ids[0]}`)).status).toBe(404); // el más viejo se borró
    expect((await request(app).get(`/media/${ids[2]}`)).status).toBe(200);
  });
});
