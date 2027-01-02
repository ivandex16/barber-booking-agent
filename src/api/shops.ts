// Barberías (fase 1 del plan SaaS). Cada consulta de la API pertenece a UNA barbería (shop_id).
//
// Cómo se sabe cuál, hoy:
//   - Enlace de reserva (/sessions/:token): por la sesión, que guarda su shop_id.
//   - El resto de la API: ?shop=<slug>; sin él, la barbería por defecto (DEFAULT_SHOP_SLUG, 'filo').
//   - WhatsApp, agente y MCP: la barbería por defecto (cada barbería con su número llega en la fase 6).

import { ThemeId as ThemeSchema, type PhotoFrameId } from "./contract";
import { pool, withShop } from "./db";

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
let cachedDefaultId: string | undefined;

/** La barbería por defecto. Se busca una vez y queda en memoria (si falla, se vuelve a intentar). */
export function getDefaultShop(): Promise<Shop> {
  defaultShop ??= findShopBySlug(DEFAULT_SHOP_SLUG).then((shop) => {
    if (!shop) throw new Error(`No existe la barbería por defecto '${DEFAULT_SHOP_SLUG}' (DEFAULT_SHOP_SLUG).`);
    cachedDefaultId = shop.id;
    return shop;
  });
  defaultShop.catch(() => (defaultShop = undefined));
  return defaultShop;
}

export async function defaultShopId(): Promise<string> {
  return (await getDefaultShop()).id;
}

// ---------------------------------------------------------------------------
// Perfil de la barbería (fase 5b, db/11-shop-profile.sql): datos públicos y marca.
// ---------------------------------------------------------------------------

export const THEME_IDS = ThemeSchema.options;
export type ThemeId = (typeof THEME_IDS)[number];

export interface ShopProfileRow {
  askRating: boolean;
  clientChangeCutoffMin: number;
  slug: string;
  name: string;
  address: string | null;
  mapsUrl: string | null;
  phone: string | null;
  whatsapp: string | null;
  instagram: string | null;
  tiktok: string | null;
  about: string | null;
  hoursNote: string | null;
  theme: ThemeId;
  photoFrame: PhotoFrameId;
  /** Se cambia aparte, subiendo la imagen (media.service.ts). */
  logoUrl: string | null;
}

const PROFILE_COLUMNS = `slug, name, address, maps_url AS "mapsUrl", phone, whatsapp, instagram, tiktok, about,
                         hours_note AS "hoursNote", theme, photo_frame AS "photoFrame", logo_url AS "logoUrl",
                         ask_rating AS "askRating", client_change_cutoff_min AS "clientChangeCutoffMin"`;

export async function findShopProfile(shopId: string): Promise<ShopProfileRow | undefined> {
  const { rows } = await pool.query<ShopProfileRow>(`SELECT ${PROFILE_COLUMNS} FROM shops WHERE id = $1`, [shopId]);
  return rows[0];
}

export type ShopProfileUpdate = Partial<Omit<ShopProfileRow, "slug" | "logoUrl">>;

const PROFILE_FIELDS: Record<keyof ShopProfileUpdate, string> = {
  askRating: "ask_rating",
  clientChangeCutoffMin: "client_change_cutoff_min",
  name: "name",
  address: "address",
  mapsUrl: "maps_url",
  phone: "phone",
  whatsapp: "whatsapp",
  instagram: "instagram",
  tiktok: "tiktok",
  about: "about",
  hoursNote: "hours_note",
  theme: "theme",
  photoFrame: "photo_frame",
};

/**
 * Cambia solo los campos que llegan (null = borrar el dato). Corre como app_user (withShop),
 * que solo tiene permiso de UPDATE sobre estas columnas: el slug y el contador no se pueden tocar.
 */
export async function updateShopProfile(shopId: string, input: ShopProfileUpdate): Promise<void> {
  const entries = (Object.keys(PROFILE_FIELDS) as Array<keyof ShopProfileUpdate>).filter((k) => input[k] !== undefined);
  if (entries.length === 0) return;
  const sets = entries.map((k, i) => `${PROFILE_FIELDS[k]} = $${i + 2}`).join(", ");
  await withShop(shopId, (db) => db.query(`UPDATE shops SET ${sets} WHERE id = $1`, [shopId, ...entries.map((k) => input[k])]));
  if (input.name !== undefined && shopId === cachedDefaultId) defaultShop = undefined; // el nombre en memoria quedó viejo
}

