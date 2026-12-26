// Topes de uso de WhatsApp (SEC-06, db/16-usage-limits.sql). Cuidan la factura de Gemini y la tabla de enlaces:
//   - mensajes al agente: por celular en cada barbería, por barbería y en todo el SaaS, cada día;
//   - enlaces de reserva: por celular en cada barbería, por hora y por día.
//
// El día es el de Bogotá (UTC-5). Las ventanas son fijas (empiezan en punto), no deslizantes.

import { createHash } from "node:crypto";
import { pool, rollbackFailed } from "./db";

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;
const BOGOTA_OFFSET_MS = -5 * HOUR_MS;
const PURGE_EVERY_MS = 10 * 60_000;

export interface UsageRule {
  key: string;
  limit: number;
  windowStart: Date;
  expiresAt: Date;
}

const rule = (key: string, limit: number, size: number, now: number): UsageRule => {
  const start = Math.floor((now + BOGOTA_OFFSET_MS) / size) * size - BOGOTA_OFFSET_MS;
  return { key, limit, windowStart: new Date(start), expiresAt: new Date(start + size) };
};

/**
 * Cuenta un uso en TODAS las reglas, o en ninguna si alguna ya llegó a su tope (así lo que se rechaza por el tope de
 * un celular no le gasta cupo a la barbería). Las reglas van siempre de la más específica a la más general: dos
 * transacciones a la vez no se quedan esperándose en cruz.
 */
export async function takeAll(rules: UsageRule[]): Promise<boolean> {
  const client = await pool.connect();
  let broken = false;
  try {
    await client.query("BEGIN");
    for (const r of rules) {
      const { rowCount } = await client.query(
        `INSERT INTO usage_counters AS u (key, window_start, count, expires_at) VALUES ($1, $2, 1, $3)
         ON CONFLICT (key, window_start) DO UPDATE SET count = u.count + 1 WHERE u.count < $4`,
        [r.key, r.windowStart, r.expiresAt, r.limit],
      );
      if (!rowCount) {
        await client.query("ROLLBACK");
        return false;
      }
    }
    await client.query("COMMIT");
    return true;
  } catch (err) {
    broken = await rollbackFailed(client);
    throw err;
  } finally {
    client.release(broken);
  }
}

/** Entero positivo de una variable de entorno; si falta o no sirve, el valor por defecto. */
const positive = (value: string | undefined, fallback: number) => {
  const n = Number(value);
  return Number.isInteger(n) && n > 0 ? n : fallback;
};

/** El celular no se guarda tal cual. */
const who = (shopId: string, phone: string) => createHash("sha256").update(`${shopId}:${phone}`).digest("hex").slice(0, 32);

export interface UsageLimits {
  /** ¿Puede este celular gastar un turno del agente? Si puede, lo cuenta. */
  agentTurn(shopId: string, phone: string): Promise<boolean>;
  /** ¿Se le puede mandar otro enlace de reserva? Si puede, lo cuenta. */
  bookingLink(shopId: string, phone: string): Promise<boolean>;
}

export function createUsageLimits(env: NodeJS.ProcessEnv = process.env, now: () => number = Date.now): UsageLimits {
  const agentPhone = positive(env.AGENT_DAILY_PER_PHONE, 30);
  const agentShop = positive(env.AGENT_DAILY_PER_SHOP, 200);
  const agentGlobal = positive(env.AGENT_DAILY_GLOBAL, 1000);
  const linkHour = positive(env.LINKS_HOURLY_PER_PHONE, 3);
  const linkDay = positive(env.LINKS_DAILY_PER_PHONE, 10);
  let lastPurge = 0;

  const take = async (rules: UsageRule[], t: number) => {
    if (t - lastPurge >= PURGE_EVERY_MS) {
      lastPurge = t;
      await pool.query(`DELETE FROM usage_counters WHERE expires_at <= $1`, [new Date(t)]);
    }
    return takeAll(rules);
  };

  return {
    agentTurn(shopId, phone) {
      const t = now();
      return take(
        [
          rule(`agent:phone:${who(shopId, phone)}`, agentPhone, DAY_MS, t),
          rule(`agent:shop:${shopId}`, agentShop, DAY_MS, t),
          rule("agent:all", agentGlobal, DAY_MS, t),
        ],
        t,
      );
    },
    bookingLink(shopId, phone) {
      const t = now();
      const id = who(shopId, phone);
      return take([rule(`link:hour:${id}`, linkHour, HOUR_MS, t), rule(`link:day:${id}`, linkDay, DAY_MS, t)], t);
    },
  };
}
