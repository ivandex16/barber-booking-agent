import { randomBytes } from "node:crypto";
import { maskPhone } from "../whatsapp/phone";
import { audit } from "./audit";
import type { Result } from "./booking.service";
import type { RatingBody, RatingLinkResponse, RatingsResponse, RatingsSummaryResponse } from "./contract";
import { lockAppointment, pool, withShop, type Appointment, type Db } from "./db";
import { notify, prepareLowRating } from "./notifications.service";
import { ERASED_PHONE } from "./retention";
import { formatBogota, TIME_ZONE } from "./time";

export type ChargedEvent = { phone: string; token: string };
export type OnCharged = (event: ChargedEvent, shopId: string) => Promise<void> | void;

export async function createRatingLink(db: Db, shopId: string, a: Appointment): Promise<ChargedEvent | undefined> {
  const phone = a.clientPhone;
  if (!phone || phone === ERASED_PHONE || a.rating) return;
  const token = randomBytes(32).toString("base64url");
  const result = await db.query(
    `INSERT INTO rating_links (shop_id, appointment_id, token)
     SELECT id, $2, $3 FROM shops WHERE id = $1 AND ask_rating`, [shopId, a.id, token],
  );
  if (result.rowCount) return { phone, token };
}

// Solo se llama después del COMMIT. No registrar el error de Meta ni la URL.
export async function sendRatingLink(shopId: string, event: ChargedEvent, send?: OnCharged) {
  try {
    if (!send) throw new Error("WhatsApp no disponible");
    await send(event, shopId);
    await withShop(shopId, (db) => db.query(
      "UPDATE rating_links SET sent_at = now() WHERE shop_id = $1 AND token = $2", [shopId, event.token],
    ));
  } catch {
    console.error(`[api] envío de calificación pendiente para ${maskPhone(event.phone)}`);
  }
}

export function claimPendingRating(shopId: string, phone: string): Promise<{ token: string } | undefined> {
  return withShop(shopId, async (db) => {
    if (phone === ERASED_PHONE || !/^3\d{9}$/.test(phone)) return;
    const { rows } = await db.query<{ token: string }>(
      `UPDATE rating_links SET sent_at = now()
       WHERE shop_id = $1 AND sent_at IS NULL AND token = (
         SELECT l.token FROM rating_links l
         JOIN shops s ON s.id = l.shop_id AND s.ask_rating
         JOIN appointments a ON a.shop_id = l.shop_id AND a.id = l.appointment_id
         JOIN appointment_charges ch ON ch.shop_id = a.shop_id AND ch.appointment_id = a.id
         WHERE l.shop_id = $1 AND a.client_phone = $2 AND ch.charged_at IS NOT NULL
           AND l.sent_at IS NULL AND l.used_at IS NULL AND l.expires_at > now()
           AND NOT EXISTS (SELECT 1 FROM appointment_ratings r WHERE r.shop_id = a.shop_id AND r.appointment_id = a.id)
         ORDER BY a.start_at DESC, a.id DESC LIMIT 1 FOR UPDATE OF l SKIP LOCKED
       ) RETURNING token`, [shopId, phone],
    );
    return rows[0];
  });
}

export async function releasePendingRating(shopId: string, token: string): Promise<void> {
  await withShop(shopId, (db) => db.query(
    "UPDATE rating_links SET sent_at = NULL WHERE shop_id = $1 AND token = $2 AND used_at IS NULL", [shopId, token],
  ));
}

const missing = { ok: false, code: "NOT_FOUND", message: "Ese enlace no existe." } as const;
type Response = RatingLinkResponse | { rated: true };

export async function ratingLink(token: string, slug?: string, body?: RatingBody): Promise<Result<Response>> {
  // El token determina la barbería. Una pista de otra barbería nunca cambia ese ámbito.
  const { rows: [link] } = await pool.query<{ shop_id: string; appointment_id: string }>(
    "SELECT shop_id, appointment_id FROM rating_links WHERE token = $1", [token],
  );
  if (!link) return missing;
  const { shop_id: shopId, appointment_id: id } = link;
  const audience = body && body.stars <= 2 ? await prepareLowRating(shopId) : undefined;
  let phone: string | undefined;
  const result = await withShop<Result<Response>>(shopId, async (db) => {
    // Mismo orden de bloqueo que el cobro. Releer el enlace tras esperar por la cita.
    const a = await lockAppointment(db, shopId, id);
    const { rows: [row] } = await db.query(
      `SELECT s.name, s.slug, s.theme, l.used_at, l.expires_at <= clock_timestamp() AS expired
       FROM rating_links l JOIN shops s ON s.id = l.shop_id
       WHERE l.shop_id = $1 AND l.appointment_id = $2 AND l.token = $3`, [shopId, id, token],
    );
    if (!row || (slug !== undefined && row.slug !== slug) || !a?.clientPhone || a.clientPhone === ERASED_PHONE) return missing;
    const rated = !!row.used_at || !!a.rating;
    if (body && rated) return { ok: false, code: "ALREADY_RATED", message: "Ya recibimos tu calificación." };
    if (row.expired) return { ok: false, code: "LINK_EXPIRED", message: "Este enlace venció." };
    if (!rated && !a.chargedAt) return missing;
    if (!body) return { ok: true, data: {
      shop: { name: row.name, slug: row.slug, theme: row.theme },
      barber: a.barberName, service: a.serviceName, start: formatBogota(a.start), rated,
    } };
    await db.query(
      "INSERT INTO appointment_ratings (shop_id, appointment_id, stars, comment) VALUES ($1,$2,$3,$4)",
      [shopId, id, body.stars, body.comment],
    );
    await db.query("UPDATE rating_links SET used_at = now() WHERE token = $1", [token]);
    if (audience) await notify(db, shopId, {
      kind: "rating.low", appointmentId: id, barberId: a.barberId, barberName: a.barberName,
      clientName: a.clientName, service: a.serviceName, stars: body.stars,
    }, audience);
    phone = a.clientPhone;
    return { ok: true, data: { rated: true } };
  });
  if (phone) await audit({ shopId, action: "rating.create", target: `${id} ${maskPhone(phone)}` });
  return result;
}

const source = `FROM appointment_ratings r
  JOIN appointments a ON a.shop_id = r.shop_id AND a.id = r.appointment_id
  JOIN barbers b ON b.shop_id = a.shop_id AND b.id = a.barber_id`;

export function latestRatings(shopId: string, limit: number): Promise<RatingsResponse> {
  return withShop(shopId, async (db) => {
    const { rows } = await db.query(
      `SELECT a.id AS "appointmentId", a.client_name AS "clientName", b.id AS "barberId",
              b.name AS "barberName", s.name AS "serviceName", r.stars, r.comment, r.created_at AS "createdAt"
       ${source} JOIN services s ON s.shop_id = a.shop_id AND s.id = a.service_id
       WHERE r.shop_id = $1 ORDER BY r.created_at DESC, a.id LIMIT $2`, [shopId, limit],
    );
    return { ratings: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })) };
  });
}

export function ratingsSummary(shopId: string, desde: string, hasta: string): Promise<RatingsSummaryResponse> {
  return withShop(shopId, async (db) => {
    const { rows } = await db.query<RatingsSummaryResponse["byBarber"][number]>(
      `SELECT b.id AS "barberId", b.name AS "barberName", count(*)::int AS count, avg(r.stars)::float AS average
       ${source} WHERE r.shop_id = $1 AND r.created_at >= ($2::date::timestamp AT TIME ZONE $4)
       AND r.created_at < (($3::date + 1)::timestamp AT TIME ZONE $4)
       GROUP BY GROUPING SETS ((), (b.id, b.name)) ORDER BY b.name NULLS FIRST, b.id`,
      [shopId, desde, hasta, TIME_ZONE],
    );
    const { count, average } = rows[0]!;
    return { count, average, byBarber: rows.slice(1) };
  });
}
