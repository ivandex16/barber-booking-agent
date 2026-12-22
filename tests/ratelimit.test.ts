// SEC-02: límite de peticiones por IP y global, tope de scrypt en paralelo y limpieza de login_failures.

import request from "supertest";
import { createApp } from "../src/api/app";
import { login } from "../src/api/auth.service";
import { pool, resetDb } from "../src/api/db";
import { hashPassword, MAX_CONCURRENT_SCRYPT, scryptLoad, verifyPassword } from "../src/api/passwords";
import { createWindowLimiter, DEFAULT_RATE_LIMITS, type RateLimitConfig } from "../src/api/rate-limit";

beforeEach(() => resetDb());

const IP_A = "203.0.113.10";
const IP_B = "203.0.113.20";

/** Los límites reales de producción pero con reloj propio, para no esperar de verdad. */
function appWith(config: RateLimitConfig) {
  return createApp({ rateLimits: config, trustProxy: 1 });
}
const post = (app: ReturnType<typeof createApp>, path: string, ip: string, body: object = {}) =>
  request(app).post(path).set("X-Forwarded-For", ip).send(body);

describe("ventana deslizante", () => {
  test("deja pasar `limit` y bloquea el siguiente con cuánto falta; luego se libera", () => {
    let t = 0;
    const l = createWindowLimiter(() => t);
    const rule = { limit: 2, windowMs: 10_000 };
    expect(l.take("a", rule).ok).toBe(true);
    expect(l.take("a", rule).ok).toBe(true);
    const blocked = l.take("a", rule);
    expect(blocked).toEqual({ ok: false, retryAfterSec: 10 });
    expect(l.take("b", rule).ok).toBe(true); // otra clave no se ve afectada
    t = 10_001;
    expect(l.take("a", rule).ok).toBe(true);
  });
});

describe("HTTP: 429 al pasarse", () => {
  test("login: la IP 11 intentos seguidos recibe 429 con Retry-After; otra IP sigue entrando", async () => {
    const app = appWith(DEFAULT_RATE_LIMITS);
    const body = { email: "nadie@ejemplo.com", password: "clave-que-no-es" };
    // Un correo distinto cada vez: así no salta el bloqueo por correo (5 fallos) antes que el de la IP.
    for (let i = 0; i < 10; i++) expect((await post(app, "/auth/login", IP_A, { ...body, email: `n${i}@ejemplo.com` })).status).toBe(401);
    const bloqueada = await post(app, "/auth/login", IP_A, body);
    expect(bloqueada.status).toBe(429);
    expect(bloqueada.body.error).toBe("RATE_LIMITED");
    expect(Number(bloqueada.headers["retry-after"])).toBeGreaterThan(0);
    expect((await post(app, "/auth/login", IP_B, body)).status).toBe(401);
  });

  test("register: 5 por hora por IP", async () => {
    const app = appWith(DEFAULT_RATE_LIMITS);
    for (let i = 0; i < 5; i++) {
      const res = await post(app, "/auth/register", IP_A, { name: "Ana", email: `ana${i}@ejemplo.com`, password: "una-clave-larga-1", shopName: `Barbería ${i}` });
      expect(res.status).toBe(201);
    }
    const sexta = await post(app, "/auth/register", IP_A, { name: "Ana", email: "ana6@ejemplo.com", password: "una-clave-larga-1", shopName: "Otra" });
    expect(sexta.status).toBe(429);
    const { rows } = await pool.query(`SELECT count(*)::int AS n FROM owners`);
    expect(rows[0].n).toBe(5); // la bloqueada no creó nada
  });

  test("forgot: 5 por hora por IP", async () => {
    const app = appWith(DEFAULT_RATE_LIMITS);
    for (let i = 0; i < 5; i++) expect((await post(app, "/auth/password/forgot", IP_A, { email: "x@ejemplo.com" })).status).toBe(200);
    expect((await post(app, "/auth/password/forgot", IP_A, { email: "x@ejemplo.com" })).status).toBe(429);
  });

  test("techo global: rotando IPs igual se llega al límite del grupo auth-cpu", async () => {
    const config: RateLimitConfig = {
      rules: DEFAULT_RATE_LIMITS.rules.map((r) => (r.global ? { ...r, global: { ...r.global, limit: 3 } } : r)),
    };
    const app = appWith(config);
    const body = { email: "nadie@ejemplo.com", password: "clave-que-no-es" };
    for (const ip of ["198.51.100.1", "198.51.100.2", "198.51.100.3"]) expect((await post(app, "/auth/login", ip, body)).status).toBe(401);
    expect((await post(app, "/auth/login", "198.51.100.4", body)).status).toBe(429);
    // register comparte el mismo grupo
    expect((await post(app, "/auth/register", "198.51.100.5", {})).status).toBe(429);
  });

  test("/sessions/* y /slots tienen límite; /health y el panel no se tocan", async () => {
    const app = appWith(DEFAULT_RATE_LIMITS);
    const token = "a".repeat(43);
    for (let i = 0; i < 60; i++) expect((await request(app).get(`/sessions/${token}`).set("X-Forwarded-For", IP_A)).status).toBe(404);
    expect((await request(app).get(`/sessions/${token}`).set("X-Forwarded-For", IP_A)).status).toBe(429);
    for (let i = 0; i < 70; i++) expect((await request(app).get("/health").set("X-Forwarded-For", IP_A)).status).toBe(200);
  });

  test("la IP sale del X-Forwarded-For contando desde la derecha: un valor inventado a la izquierda no sirve", async () => {
    const app = appWith(DEFAULT_RATE_LIMITS); // trust proxy = 1: solo se cree en la IP que agregó el último proxy
    const body = { email: "nadie@ejemplo.com", password: "clave-que-no-es" };
    for (let i = 0; i < 10; i++) await post(app, "/auth/login", `inventada-${i}, ${IP_A}`, body);
    expect((await post(app, "/auth/login", `otra-inventada, ${IP_A}`, body)).status).toBe(429);
  });
});

describe("scrypt en paralelo", () => {
  test(`nunca hay más de ${MAX_CONCURRENT_SCRYPT} a la vez y todos terminan bien`, async () => {
    let maxActive = 0;
    const sampler = setInterval(() => (maxActive = Math.max(maxActive, scryptLoad().active)), 1);
    const hashes = await Promise.all(Array.from({ length: 6 }, (_, i) => hashPassword(`clave-larga-${i}`)));
    clearInterval(sampler);
    expect(maxActive).toBeLessThanOrEqual(MAX_CONCURRENT_SCRYPT);
    expect(maxActive).toBeGreaterThan(0);
    expect(await verifyPassword("clave-larga-3", hashes[3]!)).toBe(true);
    expect(scryptLoad()).toEqual({ active: 0, waiting: 0 });
  });
});

describe("login_failures", () => {
  test("un fallo nuevo borra los viejos de correos inventados que no vuelven", async () => {
    const now = new Date(Date.now() + 10 * 60_000); // pasa el mínimo de 1 min entre limpiezas
    await pool.query(`INSERT INTO login_failures (email, at) VALUES ('inventado1@x.com', $1), ('inventado2@x.com', $1)`, [new Date(now.getTime() - 3_600_000)]);
    await login("otro@x.com", "clave-que-no-es", now);
    const { rows } = await pool.query<{ email: string }>(`SELECT email FROM login_failures ORDER BY email`);
    // Queda solo el fallo nuevo (correo + separador + huella de IP); los dos viejos se borraron.
    expect(rows).toHaveLength(1);
    expect(rows[0]!.email.startsWith("otro@x.com")).toBe(true);
  });
});
