// R2. El estado y el interruptor se cambian por separado del formulario. No se borran promociones.
import type { Result } from "./booking.service";
import { MAX_PROMOTIONS, promotionKind, promotionSummary, type Promotion, type PromotionBody } from "./contract";
import { withShop, type Db } from "./db";

type Row = PromotionBody & { id: string; status: Promotion["status"]; createdAt: Date };
const missing = { ok: false, code: "NOT_FOUND", message: "No encontramos esa promoción." } as const;

// Una sola correspondencia para leer, crear y reemplazar. Ningún identificador SQL viene del navegador.
const columns = {
  name: "name", conditionKind: "condition_kind", conditionValue: "condition_value",
  rewardKind: "reward_kind", rewardValue: "reward_value", serviceIds: "service_ids", barberIds: "barber_ids",
  validFrom: "valid_from", validTo: "valid_to", weekdays: "weekdays", startMin: "start_min", endMin: "end_min",
  maxUsesTotal: "max_uses_total", maxUsesPerClient: "max_uses_per_client",
  stampServiceIds: "stamp_service_ids", stampsExpireMonths: "stamps_expire_months",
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
      ...row, createdAt: row.createdAt.toISOString(),
      kind: promotionKind(row.conditionKind), summary: promotionSummary(row, names),
    };
  }
  return { validate, present };
}

export function listarPromociones(shopId: string): Promise<Promotion[]> {
  return withShop(shopId, async (db) => {
    const { rows } = await db.query<Row>(
      `SELECT ${select} FROM promotions WHERE shop_id = $1
       ORDER BY CASE status WHEN 'active' THEN 1 WHEN 'paused' THEN 2 ELSE 3 END, created_at DESC, id`,
      [shopId],
    );
    if (!rows.length) return [];
    const { present } = await catalog(db, shopId);
    return rows.map(present);
  });
}

/** POST crea y PUT reemplaza los campos del formulario sin tocar estado, id ni fecha de creación. */
export function guardarPromocion(shopId: string, body: PromotionBody, id?: string): Promise<Result<Promotion>> {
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
    const { rows } = await db.query<Row>(`${sql} RETURNING ${select}`, id ? [...values, id] : values);
    return { ok: true, data: present(rows[0]!) };
  });
}

export function cambiarEstadoPromocion(shopId: string, id: string, status: Promotion["status"]): Promise<Result<Promotion>> {
  return withShop<Result<Promotion>>(shopId, async (db) => {
    const { rows } = await db.query<Row>(
      `UPDATE promotions SET status = $3, updated_at = now() WHERE shop_id = $1 AND id = $2 RETURNING ${select}`,
      [shopId, id, status],
    );
    if (!rows[0]) return missing;
    const { present } = await catalog(db, shopId);
    return { ok: true, data: present(rows[0]) };
  });
}

export function habilitarPromociones(shopId: string, enabled: boolean) {
  return withShop(shopId, async (db) => {
    await db.query("UPDATE shops SET promotions_enabled = $2 WHERE id = $1", [shopId, enabled]);
    return { enabled };
  });
}
