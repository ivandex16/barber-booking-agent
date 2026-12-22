// Límite de peticiones (SEC-02). En memoria y sin dependencias: ventana deslizante por clave.
//
// Dos capas, porque la IP sola se puede falsear si alguien le pega directo a Render con un X-Forwarded-For inventado:
//   1) por IP (req.ip, ver "trust proxy" en app.ts): frena a un cliente que repite;
//   2) global por grupo (ej. "auth-cpu"): un techo para TODAS las IP juntas en las rutas que gastan CPU y memoria
//      (scrypt). Si alguien rota IPs, igual no puede pasar de ese techo y tumbar el servidor.
// Se reinicia con la API (Render duerme o reinicia) y no se comparte entre instancias: con una sola instancia sobra;
// si algún día hay varias, hay que mover los contadores a la base.

import { createHash } from "node:crypto";
import type { Request, RequestHandler } from "express";

export interface Rule {
  limit: number;
  windowMs: number;
}

export interface LimitRule {
  /** Nombre para el log y las pruebas. */
  id: string;
  match: (req: Request) => boolean;
  perIp?: Rule;
  /** Techo compartido por todas las IP: las reglas con el mismo grupo suman en el mismo contador. */
  global?: Rule & { group: string };
}

export interface RateLimitConfig {
  rules: LimitRule[];
  now?: () => number;
}

/** Ventana deslizante: `take` dice si cabe una acción más para esa clave y, si no, cuánto falta. */
export function createWindowLimiter(now: () => number = Date.now) {
  const hits = new Map<string, number[]>();
  let lastSweep = now();

  /** Borra claves vencidas de vez en cuando: sin esto, una IP que no vuelve ocuparía memoria para siempre. */
  function sweep(t: number, windowMs: number) {
    if (t - lastSweep < windowMs && hits.size < 10_000) return;
    lastSweep = t;
    for (const [key, list] of hits) if (list.length === 0 || t - list[list.length - 1]! >= windowMs) hits.delete(key);
  }

  return {
    take(key: string, { limit, windowMs }: Rule): { ok: true } | { ok: false; retryAfterSec: number } {
      const t = now();
      sweep(t, windowMs);
      const recent = (hits.get(key) ?? []).filter((at) => t - at < windowMs);
      if (recent.length >= limit) {
        hits.set(key, recent);
        return { ok: false, retryAfterSec: Math.max(1, Math.ceil((windowMs - (t - recent[0]!)) / 1000)) };
      }
      recent.push(t);
      hits.set(key, recent);
      return { ok: true };
    },
  };
}

const is = (method: string, test: RegExp) => (req: Request) => req.method === method && test.test(req.path);

/** Los límites de producción. Los números son holgados para un humano y estrechos para un script. */
export const DEFAULT_RATE_LIMITS: RateLimitConfig = {
  rules: [
    { id: "login", match: is("POST", /^\/auth\/login\/?$/), perIp: { limit: 10, windowMs: 15 * 60_000 }, global: { group: "auth-cpu", limit: 60, windowMs: 60_000 } },
    { id: "register", match: is("POST", /^\/auth\/register\/?$/), perIp: { limit: 5, windowMs: 60 * 60_000 }, global: { group: "auth-cpu", limit: 60, windowMs: 60_000 } },
    { id: "forgot", match: is("POST", /^\/auth\/password\/forgot\/?$/), perIp: { limit: 5, windowMs: 60 * 60_000 } },
    { id: "reset", match: is("POST", /^\/auth\/password\/reset\/?$/), perIp: { limit: 10, windowMs: 60 * 60_000 }, global: { group: "auth-cpu", limit: 60, windowMs: 60_000 } },
    { id: "slots", match: is("GET", /^\/slots\/?$/), perIp: { limit: 120, windowMs: 60_000 } },
    { id: "sessions", match: (req) => /^\/sessions\//.test(req.path), perIp: { limit: 60, windowMs: 60_000 } },
  ],
};

/**
 * DIAGNÓSTICO TEMPORAL (SEC-02): con RATE_LIMIT_DEBUG=1 deja en el log, por cada intento de login, qué IP está
 * contando el límite. Solo hashes cortos (6 caracteres), nunca la IP; se quita en cuanto se sepa qué cabecera usar.
 */
const h6 = (v: string) => createHash("sha256").update(v).digest("hex").slice(0, 6);
function debugIp(req: Request) {
  if (process.env.RATE_LIMIT_DEBUG !== "1" || req.method !== "POST" || !/^\/auth\/login\/?$/.test(req.path)) return;
  const xff = String(req.headers["x-forwarded-for"] ?? "").split(",").map((x) => x.trim()).filter(Boolean);
  console.log(
    `[rate-limit-debug] ip=${h6(req.ip ?? "")} socket=${h6(req.socket.remoteAddress ?? "")} xff=${xff.length}[${xff.map(h6).join(",")}] trust=${String(req.app.get("trust proxy"))}`,
  );
}

/** Middleware: responde 429 con Retry-After cuando una regla se pasa. Las rutas sin regla no se tocan. */
export function rateLimit(config: RateLimitConfig = DEFAULT_RATE_LIMITS): RequestHandler {
  const limiter = createWindowLimiter(config.now);
  return (req, res, next) => {
    debugIp(req);
    for (const rule of config.rules) {
      if (!rule.match(req)) continue;
      const checks: Array<ReturnType<typeof limiter.take>> = [];
      if (rule.perIp) checks.push(limiter.take(`${rule.id}|${req.ip ?? "sin-ip"}`, rule.perIp));
      if (rule.global) checks.push(limiter.take(`global|${rule.global.group}`, rule.global));
      const blocked = checks.find((c) => !c.ok);
      if (blocked && !blocked.ok) {
        res.setHeader("Retry-After", String(blocked.retryAfterSec));
        res.status(429).json({ error: "RATE_LIMITED", message: "Demasiados intentos. Espera un momento e inténtalo de nuevo." });
        return;
      }
    }
    next();
  };
}
