import { notify, prepareNotice, type Actor } from "./notifications.service";
import { accountNames } from "./auth.service";
// R2. El estado y el interruptor se cambian por separado del formulario.
import { todayInBogota } from "./time";
import type { Result } from "./booking.service";
import { MAX_PROMOTIONS, promotionKind, promotionRewardSummary, promotionSummary, type Promotion, type PromotionBody } from "./contract";
import { withShop, type Appointment, type Db } from "./db";
import { withBookingOffer } from "./promotions.engine";
import type { AppointmentPromotions, PromotionResultsQuery, PromotionResultsResponse } from "./contract";
import { clientProgress, promotionsFor, type PromotionClient, type ChargedVisit, type EnginePromotion, type PromotionAppointment } from "./promotions.engine";

type Row = PromotionBody & { id: string; status: Promotion["status"]; createdAt: Date; used?: boolean };
const missing = { ok: false, code: "NOT_FOUND", message: "No encontramos esa promoción." } as const;

// Una sola correspondencia para leer, crear y reemplazar. Ningún identificador SQL viene del navegador.
const columns = {
  name: "name", conditionKind: "condition_kind", conditionValue: "condition_value",
  rewardKind: "reward_kind", rewardValue: "reward_value", serviceIds: "service_ids", barberIds: "barber_ids",
  validFrom: "valid_from", validTo: "valid_to", weekdays: "weekdays", startMin: "start_min", endMin: "end_min",
  maxUsesTotal: "max_uses_total", maxUsesPerClient: "max_uses_per_client",
  stampServiceIds: "stamp_service_ids", stampsExpireMonths: "stamps_expire_months",
  stampsRewardOn: "stamps_reward_on", redeemVisitEarnsStamp: "redeem_visit_earns_stamp",
  stampsExpiryMode: "stamps_expiry_mode", walkInWithClientCap: "walk_in_with_client_cap",
  discountRounding: "discount_rounding",
} satisfies Record<keyof PromotionBody, string>;
const keys = Object.keys(columns) as (keyof PromotionBody)[];
const fields = Object.values(columns).join(", ");
const params = keys.map((_, i) => `$${i + 2}`).join(", ");
// Las fechas de vigencia son días de calendario, no instantes que deban convertirse de zona horaria.
const select = `id, status, created_at AS "createdAt", ` + keys.map((key) => {
  const cast = key === "validFrom" || key === "validTo" ? "::text" : "";
  return `${columns[key]}${cast} AS "${key}"`;
}).join(", ");

async function catalog(db: Db, shopId: string, selection?: PromotionBody) {
  const read = async (table: "services" | "barbers", ids: string[]) => {
    // Al guardar, solo se leen los elegidos. No pueden desactivarse entre la validación y la escritura.
    const filter = selection ? " AND id = ANY($2) FOR SHARE" : "";
    const { rows } = await db.query<{ id: string; active: boolean; name: string }>(
      `SELECT id, active, name FROM ${table} WHERE shop_id = $1${filter}`, selection ? [shopId, ids] : [shopId],
    );
    return {
      names: Object.fromEntries(rows.map((r) => [r.id, r.name])),
      active: new Set(rows.filter((r) => r.active).map((r) => r.id)),
    };
  };
  const services = await read("services", [...(selection?.serviceIds ?? []), ...(selection?.stampServiceIds ?? [])]);
  const barbers = await read("barbers", selection?.barberIds ?? []);
  const names = { services: services.names, barbers: barbers.names };

  function validate(body: PromotionBody, previous?: Row) {
    // Un combo tiene su propio id. Elegir uno de sus componentes no equivale a elegir el combo.
    const invalid = (ids: string[] | null, old: string[] | null | undefined, items: typeof services) =>
      ids?.some((id) => !items.active.has(id) && !(old?.includes(id) && Object.hasOwn(items.names, id)));
    if (invalid(body.serviceIds, previous?.serviceIds, services)) return "Elige servicios activos de esta barbería.";
    if (invalid(body.stampServiceIds, previous?.stampServiceIds, services)) return "Elige servicios activos de esta barbería para los sellos.";
    if (invalid(body.barberIds, previous?.barberIds, barbers)) return "Elige barberos activos de esta barbería.";
  }

  function present(row: Row): Promotion {
    return {
      ...row, used: row.used ?? false, createdAt: row.createdAt.toISOString(),
      kind: promotionKind(row.conditionKind), summary: promotionSummary(row, names),
    };
  }
  function forProgress(row: Row) {
    return { ...present(row), rewardSummary: promotionRewardSummary(row, names.services, row.conditionKind !== "visits") };
  }
  return { validate, present, forProgress };
}

type AppointmentRow = PromotionAppointment & {
  offeredId: string | null; offeredName: string | null; offeredDiscount: number | null;
  enabled: boolean; available: boolean; clientId: string | null;
  hasConsent: boolean; day: number | null; month: number | null;
};

export function promocionesDeCita(shopId: string, appointmentId: string): Promise<Result<AppointmentPromotions>> {
  return withShop(shopId, (db) => calcularPromociones(db, shopId, appointmentId));
}

/** Con la cita ya bloqueada, esperar el turno antes de contar los canjes del último cupo. */
export async function promocionParaCobrar(db: Db, shopId: string, appointment: Appointment, promotionId: string) {
  const { rows: [row] } = await db.query<Row>(
    `SELECT ${select} FROM promotions WHERE shop_id = $1 AND id = $2 FOR UPDATE`, [shopId, promotionId],
  );
  if (!row) return null;
  const result = await calcularPromociones(db, shopId, appointment.id);
  const offer = result.ok && result.data.find((p) => p.promotionId === row.id);
  if (!offer) return null;
  if (row.id === appointment.offeredPromotionId && offer.discountCOP <= appointment.offeredDiscountCOP!) {
    return { ...offer, summary: appointment.offeredSummary! };
  }
  const { present } = await catalog(db, shopId);
  return { ...offer, summary: present(row).summary };
}

async function calcularPromociones(db: Db, shopId: string, appointmentId: string): Promise<Result<AppointmentPromotions>> {
  const { rows: [a] } = await db.query<AppointmentRow>(
    `SELECT s.promotions_enabled AS enabled, a.status = 'booked' AND ch.appointment_id IS NULL AS available,
            a.offered_promotion_id AS "offeredId", p.name AS "offeredName", a.offered_discount_cop AS "offeredDiscount",
            a.service_id AS "serviceId", a.barber_id AS "barberId", a.price_cop AS "priceCOP",
            a.start_at AS start, a.created_at AS "createdAt", c.id AS "clientId",
            c.consent_at IS NOT NULL AS "hasConsent", c.birth_day AS day, c.birth_month AS month
     FROM appointments a JOIN shops s ON s.id = a.shop_id
     LEFT JOIN promotions p ON p.shop_id = a.shop_id AND p.id = a.offered_promotion_id
     LEFT JOIN clients c ON c.shop_id = a.shop_id AND c.id = a.client_id
     LEFT JOIN appointment_charges ch ON ch.shop_id = a.shop_id AND ch.appointment_id = a.id
     WHERE a.shop_id = $1 AND a.id = $2`, [shopId, appointmentId],
  );
  if (!a) return { ok: false, code: "NOT_FOUND", message: "No existe la cita." };
  if (!a.available) return { ok: true, data: [] };
  const promotions = a.enabled ? await activeRules(db, shopId, a.clientId, false) : [];
  const birthday = a.day && a.month ? { day: a.day, month: a.month } : null;
  const client = a.clientId ? { hasConsent: a.hasConsent, birthday } : null;
  let visits: ChargedVisit[] = [];
  if (client?.hasConsent && promotions.some((p) => ["visits", "first_visit", "win_back"].includes(p.conditionKind))) {
    visits = await chargedVisits(db, shopId, a.clientId!, appointmentId);
  }
  const current = promotionsFor(a, client, visits, promotions, new Date());
  const data = a.offeredId ? withBookingOffer(current, a.priceCOP, {
    promotionId: a.offeredId, name: a.offeredName!, discountCOP: a.offeredDiscount!,
  }) : current;
  return { ok: true, data };
}

async function activeRules(db: Db, shopId: string, clientId: string | null, calendarOnly: boolean) {
  // Los topes cuentan canjes incluso fuera del periodo de los sellos y sin leer el historial personal.
  const { rows } = await db.query<EnginePromotion & Row>(
    `SELECT ${select}, coalesce(u.total, 0) AS "usesTotal", coalesce(u.individual, 0) AS "usesByClient"
     FROM promotions
     LEFT JOIN (
       SELECT ch.promotion_id, count(*)::int AS total, count(*) FILTER (WHERE a.client_id = $2)::int AS individual
       FROM appointment_charges ch
       JOIN appointments a ON a.shop_id = ch.shop_id AND a.id = ch.appointment_id
       WHERE ch.shop_id = $1 AND ch.promotion_id IS NOT NULL GROUP BY ch.promotion_id
     ) u ON u.promotion_id = promotions.id
     WHERE shop_id = $1 AND status = 'active'
       AND (NOT $3::boolean OR condition_kind IN ('always', 'advance'))
     ORDER BY created_at, id`, [shopId, clientId, calendarOnly],
  );
  return rows;
}

export async function ofertasPorHora(shopId: string, { barberId, serviceId }: { barberId: string; serviceId: string }, slots: string[]) {
  if (!slots.length) return [];
  return withShop(shopId, async (db) => {
    const { rows: [service] } = await db.query<{ priceCOP: number }>(
      `SELECT v.price_cop AS "priceCOP" FROM services v JOIN shops s ON s.id = v.shop_id
       WHERE v.shop_id = $1 AND v.id = $2 AND s.promotions_enabled`, [shopId, serviceId],
    );
    if (!service) return [];
    // El cliente aún no se conoce. Tampoco es un cliente de paso.
    const rules = (await activeRules(db, shopId, null, true)).map((p) => ({ ...p, maxUsesPerClient: null }));
    if (!rules.length) return [];
    const createdAt = new Date();
    return slots.flatMap((start) => {
      const appointment = { barberId, serviceId, priceCOP: service.priceCOP, start: new Date(start), createdAt };
      const [best] = promotionsFor(appointment, null, [], rules, createdAt);
      return best ? [{ start, name: best.name, discountCOP: best.discountCOP, totalCOP: best.totalCOP }] : [];
    });
  });
}

/** La ficha la enlazó el trigger por el teléfono de la sesión, en esta misma transacción. */
export async function guardarOferta(db: Db, shopId: string, appointmentId: string) {
  const { rows: [a] } = await db.query<PromotionAppointment & { clientId: string }>(
    `SELECT a.client_id AS "clientId", a.service_id AS "serviceId", a.barber_id AS "barberId",
            a.price_cop AS "priceCOP", a.start_at AS start, a.created_at AS "createdAt"
     FROM appointments a JOIN shops s ON s.id = a.shop_id
     WHERE a.shop_id = $1 AND a.id = $2 AND s.promotions_enabled`, [shopId, appointmentId],
  );
  if (!a) return null;
  const rules = await activeRules(db, shopId, a.clientId, true);
  const [best] = promotionsFor(a, { hasConsent: true, birthday: null }, [], rules, new Date());
  if (!best) return null;
  const { present } = await catalog(db, shopId);
  const { summary } = present(rules.find((p) => p.id === best.promotionId)!);
  await db.query(
    `UPDATE appointments SET offered_promotion_id = $3, offered_promotion_summary = $4, offered_discount_cop = $5
     WHERE shop_id = $1 AND id = $2`, [shopId, appointmentId, best.promotionId, summary, best.discountCOP],
  );
  return { name: best.name, discountCOP: best.discountCOP, totalCOP: best.totalCOP };
}

async function chargedVisits(db: Db, shopId: string, clientId: string, excludeId: string | null = null) {
  const { rows } = await db.query<ChargedVisit>(
    `SELECT a.service_id AS "serviceId", ch.charged_at AS "chargedAt", ch.promotion_id AS "promotionId"
     FROM appointments a JOIN appointment_charges ch ON ch.shop_id = a.shop_id AND ch.appointment_id = a.id
     WHERE a.shop_id = $1 AND a.client_id = $2 AND a.id IS DISTINCT FROM $3`, [shopId, clientId, excludeId],
  );
  return rows;
}

/** La búsqueda del panel acepta coincidencias parciales. Aquí solo sirve el celular exacto del remitente. */
export async function tarjetaDeCliente(shopId: string, phone: string, now = new Date()) {
  const client = await withShop(shopId, async (db) => {
    const { rows } = await db.query<{ id: string; hasConsent: boolean; day: number | null; month: number | null }>(
      `SELECT id, consent_at IS NOT NULL AS "hasConsent", birth_day AS day, birth_month AS month
       FROM clients WHERE shop_id = $1 AND phone = $2`, [shopId, phone],
    );
    return rows[0];
  });
  if (!client) return [];
  const { id, hasConsent, day, month } = client;
  const birthday = day && month ? { day, month } : null;
  const progress = await promocionesDeCliente(shopId, id, { hasConsent, birthday }, now);
  const today = todayInBogota(now);
  return progress.filter((p) => p.kind === "stamps" || (p.from <= today && today <= p.to));
}

export function haySellosActivos(shopId: string, now = new Date()) {
  return withShop(shopId, async (db) => {
    const { rows } = await db.query(
      `SELECT 1 FROM promotions p JOIN shops s ON s.id = p.shop_id
       WHERE p.shop_id = $1 AND s.promotions_enabled AND p.status = 'active' AND p.condition_kind = 'visits'
         AND (p.valid_from IS NULL OR p.valid_from <= $2) AND (p.valid_to IS NULL OR p.valid_to >= $2)
       LIMIT 1`, [shopId, todayInBogota(now)],
    );
    return rows.length > 0;
  });
}

export function promocionesDeCliente(shopId: string, clientId: string, client: PromotionClient, now: Date) {
  if (!client.hasConsent) return [];
  return withShop(shopId, async (db) => {
    const { rows } = await db.query<Row>(
      `SELECT ${select} FROM promotions
       WHERE shop_id = $1 AND status = 'active' AND condition_kind IN ('visits', 'birthday')
         AND EXISTS (SELECT 1 FROM shops WHERE id = $1 AND promotions_enabled)
       ORDER BY created_at, id`, [shopId],
    );
    if (!rows.length) return [];
    const visits = rows.some((p) => p.conditionKind === "visits") ? await chargedVisits(db, shopId, clientId) : [];
    const { forProgress } = await catalog(db, shopId);
    return clientProgress(client, visits, rows.map(forProgress), now);
  });
}

export async function resultadosPromociones(shopId: string, range: PromotionResultsQuery, owner = false): Promise<PromotionResultsResponse> {
  const summary = await withShop(shopId, async (db) => {
    // Buscar cobros anteriores incluso sin promoción o fuera del periodo. El id desempata horas idénticas.
    const { rows } = await db.query<PromotionResultsResponse["manual"] & { promotionId: string | null; newClients: number; actor: string | null }>(
      `SELECT CASE WHEN $4::boolean AND ch.promotion_id IS NULL THEN ch.charged_by END AS actor,
              ch.promotion_id AS "promotionId", count(*)::int AS uses,
              sum(ch.discount_cop)::float8 AS "discountCOP", sum(ch.total_cop)::float8 AS "totalCOP",
              count(*) FILTER (WHERE ch.promotion_id IS NOT NULL AND a.client_id IS NOT NULL AND NOT EXISTS (
                SELECT 1 FROM appointments prev
                JOIN appointment_charges c ON c.shop_id = prev.shop_id AND c.appointment_id = prev.id
                WHERE prev.shop_id = $1 AND prev.client_id = a.client_id
                  AND (c.charged_at, c.appointment_id) < (ch.charged_at, ch.appointment_id)
              ))::int AS "newClients"
       FROM appointment_charges ch
       JOIN appointments a ON a.shop_id = ch.shop_id AND a.id = ch.appointment_id
       WHERE ch.shop_id = $1 AND (ch.promotion_id IS NOT NULL OR ch.manual_reason IS NOT NULL)
         AND ch.charged_at >= $2::date::timestamp AT TIME ZONE 'America/Bogota'
         AND ch.charged_at < ($3::date + 1)::timestamp AT TIME ZONE 'America/Bogota'
       GROUP BY ch.promotion_id, actor`,
      [shopId, range.from, range.to, owner],
    );
    const results: PromotionResultsResponse["results"] = [];
    const manual: PromotionResultsResponse["manual"] = { uses: 0, discountCOP: 0, totalCOP: 0 };
    const people = [];
    for (const { promotionId, newClients, actor, ...amounts } of rows) {
      if (promotionId !== null) {
        results.push({ promotionId, newClients, ...amounts });
        continue;
      }
      manual.uses += amounts.uses;
      manual.discountCOP += amounts.discountCOP;
      manual.totalCOP += amounts.totalCOP;
      if (actor) people.push({ actor, uses: amounts.uses, discountCOP: amounts.discountCOP });
    }
    return { manual, results, people };
  });
  const { manual, results, people } = summary;
  if (owner) {
    const names = await accountNames(people.map((person) => person.actor));
    manual.byPerson = people.map(({ actor, ...amounts }) => ({ name: names.get(actor) ?? "Cuenta eliminada", ...amounts }))
      .sort((a, b) => b.discountCOP - a.discountCOP);
  }
  return { ...range, results, manual };
}

const used = `EXISTS (SELECT 1 FROM appointment_charges WHERE shop_id = $1 AND promotion_id = promotions.id)
           OR EXISTS (SELECT 1 FROM appointments WHERE shop_id = $1 AND offered_promotion_id = promotions.id)`;
const withUsage = `${select}, (${used}) AS used`;

export async function eliminarPromocion(shopId: string, id: string, actor: Actor): Promise<Result<void>> {
  const conflict = { ok: false, code: "CONFLICT", message: "Esta promoción ya se usó. Puedes apagarla." } as const;
  const audience = await prepareNotice(shopId, actor, "promotion.deleted");
  try {
    return await withShop<Result<void>>(shopId, async (db) => {
      const { rows: [row] } = await db.query<{ name: string; used: boolean }>(
        `SELECT name, (${used}) AS used FROM promotions WHERE shop_id = $1 AND id = $2 FOR UPDATE`, [shopId, id],
      );
      if (!row) return missing;
      if (row.used) return conflict;
      await db.query("DELETE FROM promotions WHERE shop_id = $1 AND id = $2", [shopId, id]);
      await notify(db, shopId, { kind: "promotion.deleted", promotionName: row.name }, audience);
      return { ok: true, data: undefined };
    });
  } catch (error) {
    // Una cita o un cobro pudo confirmar la referencia mientras esperábamos el bloqueo.
    if (error instanceof Error && "code" in error && error.code === "23503") return conflict;
    throw error;
  }
}

export function listarPromociones(shopId: string): Promise<Promotion[]> {
  return withShop(shopId, async (db) => {
    const { rows } = await db.query<Row>(
      `SELECT ${withUsage} FROM promotions WHERE shop_id = $1
       ORDER BY CASE status WHEN 'active' THEN 1 WHEN 'paused' THEN 2 ELSE 3 END, created_at DESC, id`,
      [shopId],
    );
    if (!rows.length) return [];
    const { present } = await catalog(db, shopId);
    return rows.map(present);
  });
}

/** POST crea y PUT reemplaza los campos del formulario sin tocar estado, id ni fecha de creación. */
export async function guardarPromocion(shopId: string, body: PromotionBody, id?: string, actor?: Actor): Promise<Result<Promotion>> {
  const kind = id ? "promotion.updated" : "promotion.activated";
  const audience = await prepareNotice(shopId, actor, kind);
  return withShop<Result<Promotion>>(shopId, async (db) => {
    let previous: Row | undefined;
    if (id) {
      const { rows } = await db.query<Row>(`SELECT ${select} FROM promotions WHERE shop_id = $1 AND id = $2 FOR UPDATE`, [shopId, id]);
      previous = rows[0];
      if (!previous) return missing;
    } else {
      // Dos altas simultáneas con 99 promociones deben contar por turnos, incluidas las apagadas.
      await db.query("SELECT id FROM shops WHERE id = $1 FOR UPDATE", [shopId]);
      const count = await db.query<{ n: number }>("SELECT count(*)::int AS n FROM promotions WHERE shop_id = $1", [shopId]);
      if (count.rows[0]!.n >= MAX_PROMOTIONS) {
        return { ok: false, code: "CONFLICT", message: "Llegaste al máximo de promociones" };
      }
    }
    const { validate, present } = await catalog(db, shopId, body);
    const message = validate(body, previous);
    if (message) return { ok: false, code: "INVALID_INPUT", message };

    const values = [shopId, ...keys.map((key) => body[key])];
    const sql = id
      ? `UPDATE promotions SET (${fields}) = (${params}), updated_at = now() WHERE shop_id = $1 AND id = $${values.length + 1}`
      : `INSERT INTO promotions (shop_id, ${fields}) VALUES ($1, ${params})`;
    const { rows } = await db.query<Row>(`${sql} RETURNING ${withUsage}`, id ? [...values, id] : values);
    const data = present(rows[0]!);
    if (id ? data.status !== "off" : data.status === "active") {
      await notify(db, shopId, { kind, promotion: data }, audience);
    }
    return { ok: true, data };
  });
}

export async function cambiarEstadoPromocion(shopId: string, id: string, status: Promotion["status"], actor?: Actor): Promise<Result<Promotion>> {
  const kind = status === "active" ? "promotion.activated" : status === "paused" ? "promotion.paused" : "promotion.off";
  const audience = await prepareNotice(shopId, actor, kind);
  return withShop<Result<Promotion>>(shopId, async (db) => {
    const previous = await db.query<Pick<Row, "status">>(
      "SELECT status FROM promotions WHERE shop_id = $1 AND id = $2 FOR UPDATE", [shopId, id],
    );
    if (!previous.rows[0]) return missing;
    const { rows } = await db.query<Row>(
      `UPDATE promotions SET status = $3, updated_at = now() WHERE shop_id = $1 AND id = $2 RETURNING ${withUsage}`,
      [shopId, id, status],
    );
    if (!rows[0]) return missing;
    const { present } = await catalog(db, shopId);
    const data = present(rows[0]);
    if (previous.rows[0].status !== status) await notify(db, shopId, { kind, promotion: data }, audience);
    return { ok: true, data };
  });
}

export async function habilitarPromociones(shopId: string, enabled: boolean, actor?: Actor) {
  const kind = enabled ? "promotions.enabled" : "promotions.disabled";
  const audience = await prepareNotice(shopId, actor, kind);
  return withShop(shopId, async (db) => {
    const changed = await db.query(
      "UPDATE shops SET promotions_enabled = $2 WHERE id = $1 AND promotions_enabled IS DISTINCT FROM $2", [shopId, enabled],
    );
    if (changed.rowCount) await notify(db, shopId, { kind }, audience);
    return { enabled };
  });
}
