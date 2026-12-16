// Barberías (fase 1 del plan SaaS). Cada consulta de la API pertenece a UNA barbería (shop_id).
//
// Cómo se sabe cuál, hoy:
//   - Enlace de reserva (/sessions/:token): por la sesión, que guarda su shop_id.
//   - El resto de la API: ?shop=<slug>; sin él, la barbería por defecto (DEFAULT_SHOP_SLUG, 'filo').
//   - WhatsApp, agente y MCP: la barbería por defecto (cada barbería con su número llega en la fase 6).

import { pool } from "./db";

export interface Shop {
  id: string;
  slug: string;
  name: string;
  timezone: string;
}

export const SHOP_SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;
export const DEFAULT_SHOP_SLUG = process.env.DEFAULT_SHOP_SLUG || "filo";

const SHOP_COLUMNS = `id, slug, name, timezone`;

export async function findShopBySlug(slug: string): Promise<Shop | undefined> {
  if (!SHOP_SLUG.test(slug)) return undefined;
  const { rows } = await pool.query<Shop>(`SELECT ${SHOP_COLUMNS} FROM shops WHERE slug = $1`, [slug]);
  return rows[0];
}

export async function findShopById(id: string): Promise<Shop | undefined> {
  const { rows } = await pool.query<Shop>(`SELECT ${SHOP_COLUMNS} FROM shops WHERE id = $1`, [id]);
  return rows[0];
}

let defaultShop: Promise<Shop> | undefined;

/** La barbería por defecto. Se busca una vez y queda en memoria (si falla, se vuelve a intentar). */
export function getDefaultShop(): Promise<Shop> {
  defaultShop ??= findShopBySlug(DEFAULT_SHOP_SLUG).then((shop) => {
    if (!shop) throw new Error(`No existe la barbería por defecto '${DEFAULT_SHOP_SLUG}' (DEFAULT_SHOP_SLUG).`);
    return shop;
  });
  defaultShop.catch(() => (defaultShop = undefined));
  return defaultShop;
}

export async function defaultShopId(): Promise<string> {
  return (await getDefaultShop()).id;
}
