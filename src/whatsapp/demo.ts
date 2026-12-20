// Demo pública del simulador (WHATSAPP_SIMULATOR=demo): lo necesario para abrir el chat a cualquiera
// en internet sin que un visitante vea o borre la conversación de otro, ni gaste la cuota de Gemini.
//
//   - Cada visitante recibe un celular inventado (399…) en una cookie FIRMADA: el servidor decide
//     quién es cada uno; el número que mande la página se ignora.
//   - Límite de mensajes por visitante y tope diario de turnos del agente.
//   - Se olvidan los visitantes inactivos y hay un máximo a la vez (la memoria del plan gratis es poca).
//   - Las citas de la demo se borran solas después de un día.

import { createHmac, randomBytes, randomInt, timingSafeEqual } from "node:crypto";

export const DEMO_COOKIE = "filo_demo";

/** Celulares de la demo: empiezan por 399, un prefijo que no existe en Colombia. Así nunca son de alguien. */
export const DEMO_PHONE_PREFIX = "399";
export const isDemoPhone = (phone: string) => /^399\d{7}$/.test(phone);
export const randomDemoPhone = () => DEMO_PHONE_PREFIX + String(randomInt(0, 10_000_000)).padStart(7, "0");

/**
 * Cookie "3991234567.<firma>". La firma es un HMAC con un secreto que solo conoce el servidor:
 * sin él nadie puede fabricar la cookie de otro número (la misma idea que la firma del webhook de Meta).
 */
export function createVisitorCookies(secret: string = randomBytes(32).toString("hex")) {
  const sign = (phone: string) => createHmac("sha256", secret).update(phone).digest("base64url");
  return {
    encode: (phone: string) => `${phone}.${sign(phone)}`,
    /** El celular si la cookie es válida; null si falta, está mal formada o la firma no coincide. */
    decode(value: string | undefined): string | null {
      if (!value) return null;
      const dot = value.indexOf(".");
      const phone = value.slice(0, dot);
      if (dot < 0 || !isDemoPhone(phone)) return null;
      const given = Buffer.from(value.slice(dot + 1));
      const expected = Buffer.from(sign(phone));
      // Comparación en tiempo constante, como en signature.ts.
      return given.length === expected.length && timingSafeEqual(given, expected) ? phone : null;
    },
  };
}
export type VisitorCookies = ReturnType<typeof createVisitorCookies>;

/** Lee una cookie del encabezado Cookie (sin instalar cookie-parser para una sola cookie). */
export function readCookie(header: string | undefined, name: string): string | undefined {
  for (const part of (header ?? "").split(";")) {
    const eq = part.indexOf("=");
    if (eq > 0 && part.slice(0, eq).trim() === name) {
      try {
        return decodeURIComponent(part.slice(eq + 1).trim());
      } catch {
        return undefined;
      }
    }
  }
  return undefined;
}

/** Ventana deslizante: máximo `limit` acciones cada `windowMs` por clave. */
export function createRateLimiter({ limit, windowMs, now = Date.now }: { limit: number; windowMs: number; now?: () => number }) {
  const hits = new Map<string, number[]>();
  return {
    take(key: string): { ok: true } | { ok: false; retryAfterMs: number } {
      const t = now();
      const recent = (hits.get(key) ?? []).filter((at) => t - at < windowMs);
      if (recent.length >= limit) {
        hits.set(key, recent);
        return { ok: false, retryAfterMs: windowMs - (t - recent[0]!) };
      }
      recent.push(t);
      hits.set(key, recent);
      return { ok: true };
    },
    forget(key: string) {
      hits.delete(key);
    },
  };
}

/** Tope diario (día de Bogotá, UTC-5): cuántos turnos del agente quedan hoy para toda la demo. */
export function createDailyBudget(limit: number, now: () => number = Date.now) {
  let day = "";
  let used = 0;
  const today = () => new Date(now() - 5 * 3_600_000).toISOString().slice(0, 10);
  return {
    take(): boolean {
      const d = today();
      if (d !== day) {
        day = d;
        used = 0;
      }
      if (used >= limit) return false;
      used++;
      return true;
    },
  };
}

/**
 * Visitantes activos. touch() los marca como recientes; si hay más de `maxVisitors` o alguno lleva
 * `idleMs` sin actividad, se olvida y se avisa con onEvict (para borrar su chat y la memoria del agente).
 */
export function createVisitorRegistry({
  maxVisitors,
  idleMs,
  onEvict,
  now = Date.now,
}: {
  maxVisitors: number;
  idleMs: number;
  onEvict: (phone: string) => void;
  now?: () => number;
}) {
  // Un Map recuerda el orden de inserción: al tocar un visitante se reinserta, y el primero es el más viejo.
  const lastSeen = new Map<string, number>();
  const evict = (phone: string) => {
    lastSeen.delete(phone);
    onEvict(phone);
  };
  return {
    touch(phone: string) {
      lastSeen.delete(phone);
      lastSeen.set(phone, now());
      while (lastSeen.size > maxVisitors) evict(lastSeen.keys().next().value!);
    },
    sweep() {
      for (const [phone, at] of lastSeen) if (now() - at > idleMs) evict(phone);
    },
    has: (phone: string) => lastSeen.has(phone),
    size: () => lastSeen.size,
  };
}

type Query = (sql: string, params?: unknown[]) => Promise<{ rowCount: number | null }>;

/**
 * Borra lo que dejó la demo hace más de `olderThanHours`: citas y sesiones de los celulares 399…
 * y los mensajes recibidos (idempotencia del webhook). Primero las sesiones: apuntan a las citas.
 */
export async function deleteOldDemoData(query: Query, olderThanHours = 24): Promise<number> {
  const cutoff = "now() - make_interval(hours => $1)";
  await query(
    `DELETE FROM booking_sessions WHERE client_phone LIKE '${DEMO_PHONE_PREFIX}%' AND (created_at < ${cutoff}
       OR appointment_id IN (SELECT id FROM appointments WHERE client_phone LIKE '${DEMO_PHONE_PREFIX}%' AND created_at < ${cutoff}))`,
    [olderThanHours],
  );
  const appts = await query(`DELETE FROM appointments WHERE client_phone LIKE '${DEMO_PHONE_PREFIX}%' AND created_at < ${cutoff}`, [olderThanHours]);
  await query(`DELETE FROM whatsapp_inbound WHERE from_phone LIKE '57${DEMO_PHONE_PREFIX}%' AND received_at < ${cutoff}`, [olderThanHours]);
  return appts.rowCount ?? 0;
}

/** Limpieza cada hora (la primera al minuto de arrancar). unref(): no impide que el proceso termine. */
export function scheduleDemoCleanup(query: Query, log: (line: string) => void = console.info) {
  const run = () =>
    deleteOldDemoData(query)
      .then((n) => n && log(`[demo] ${n} citas de prueba borradas`))
      .catch((err) => log(`[demo] no se pudo limpiar: ${(err as Error).message}`));
  setTimeout(run, 60_000).unref();
  setInterval(run, 3_600_000).unref();
}
