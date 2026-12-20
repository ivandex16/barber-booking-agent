// Números de WhatsApp de cada barbería (fase 6a, db/13-shop-whatsapp.sql).
//
// Mientras no exista el registro con un botón de Meta (Embedded Signup, fase 6b), el dueño pega en el
// panel el "Phone number ID" y un token de acceso de su número. Antes de guardarlo se le pregunta a Meta
// si sirven (GET /<phone_number_id>): así un dato mal copiado se ve al instante y no cuando un cliente escribe.
// El token se guarda cifrado (src/api/secrets.ts) y nunca vuelve al navegador.

import { pool } from "../api/db";
import { decryptSecret, encryptSecret } from "../api/secrets";
import { DEFAULT_API_VERSION } from "./client";

export interface ShopNumber {
  shopId: string;
  phoneNumberId: string;
  displayPhone: string | null;
  verifiedName: string | null;
  updatedAt: Date;
}

export interface ShopNumberWithToken extends ShopNumber {
  token: string;
}

const COLUMNS = `shop_id AS "shopId", phone_number_id AS "phoneNumberId", display_phone AS "displayPhone",
                 verified_name AS "verifiedName", updated_at AS "updatedAt", token_encrypted AS "tokenEncrypted"`;

type Row = ShopNumber & { tokenEncrypted: string };

function withToken({ tokenEncrypted, ...row }: Row): ShopNumberWithToken | undefined {
  try {
    return { ...row, token: decryptSecret(tokenEncrypted) };
  } catch (err) {
    // Llave cambiada o perdida: el número queda "sin conectar" hasta que el dueño pegue el token otra vez.
    console.error(`[whatsapp] no se pudo leer el token del número ${row.phoneNumberId}:`, (err as Error).message);
    return undefined;
  }
}

/** El webhook: ¿de qué barbería es el número al que llegó el mensaje? */
export async function numberByPhoneId(phoneNumberId: string): Promise<ShopNumberWithToken | undefined> {
  const { rows } = await pool.query<Row>(`SELECT ${COLUMNS} FROM shop_whatsapp WHERE phone_number_id = $1`, [phoneNumberId]);
  return rows[0] && withToken(rows[0]);
}

/** Para enviar (ej. la confirmación de una reserva hecha en la web). */
export async function numberByShop(shopId: string): Promise<ShopNumberWithToken | undefined> {
  const { rows } = await pool.query<Row>(`SELECT ${COLUMNS} FROM shop_whatsapp WHERE shop_id = $1`, [shopId]);
  return rows[0] && withToken(rows[0]);
}

/** Para el panel: sin el token. */
export async function numberInfo(shopId: string): Promise<ShopNumber | undefined> {
  const { rows } = await pool.query<Row>(`SELECT ${COLUMNS} FROM shop_whatsapp WHERE shop_id = $1`, [shopId]);
  if (!rows[0]) return undefined;
  const { tokenEncrypted: _t, ...info } = rows[0];
  return info;
}

/** De quién es este número (para no dejar que dos barberías usen el mismo). */
export async function shopOfPhoneId(phoneNumberId: string): Promise<string | undefined> {
  const { rows } = await pool.query<{ shopId: string }>(`SELECT shop_id AS "shopId" FROM shop_whatsapp WHERE phone_number_id = $1`, [phoneNumberId]);
  return rows[0]?.shopId;
}

export async function saveNumber(
  shopId: string,
  input: { phoneNumberId: string; token: string; displayPhone: string | null; verifiedName: string | null },
): Promise<void> {
  await pool.query(
    `INSERT INTO shop_whatsapp (shop_id, phone_number_id, display_phone, verified_name, token_encrypted)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (shop_id) DO UPDATE SET phone_number_id = EXCLUDED.phone_number_id, display_phone = EXCLUDED.display_phone,
       verified_name = EXCLUDED.verified_name, token_encrypted = EXCLUDED.token_encrypted, updated_at = now()`,
    [shopId, input.phoneNumberId, input.displayPhone, input.verifiedName, encryptSecret(input.token)],
  );
  notifyChanged();
}

export async function deleteNumber(shopId: string): Promise<boolean> {
  const { rowCount } = await pool.query(`DELETE FROM shop_whatsapp WHERE shop_id = $1`, [shopId]);
  notifyChanged();
  return (rowCount ?? 0) > 0;
}

// ---------------------------------------------------------------------------
// Avisar a quien guarda números en memoria (setup.ts) que algo cambió
// ---------------------------------------------------------------------------

const listeners = new Set<() => void>();
export function onNumbersChanged(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
function notifyChanged() {
  for (const fn of listeners) fn();
}

// ---------------------------------------------------------------------------
// Preguntarle a Meta si el ID y el token sirven
// ---------------------------------------------------------------------------

export type VerifyResult =
  | { ok: true; displayPhone: string | null; verifiedName: string | null }
  | { ok: false; reason: "REJECTED" | "UNREACHABLE"; message: string };

export type NumberVerifier = (phoneNumberId: string, token: string) => Promise<VerifyResult>;

export function graphVerifier(fetchFn: typeof fetch = fetch, apiVersion = process.env.WHATSAPP_API_VERSION || DEFAULT_API_VERSION): NumberVerifier {
  return async (phoneNumberId, token) => {
    let res: Response;
    try {
      res = await fetchFn(`https://graph.facebook.com/${apiVersion}/${phoneNumberId}?fields=display_phone_number,verified_name`, {
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(10_000),
      });
    } catch {
      return { ok: false, reason: "UNREACHABLE", message: "No pudimos hablar con Meta. Intenta de nuevo en un momento." };
    }
    if (res.status >= 500) return { ok: false, reason: "UNREACHABLE", message: "Meta no respondió bien. Intenta de nuevo en un momento." };
    if (!res.ok) {
      return {
        ok: false,
        reason: "REJECTED",
        message: "Meta no aceptó ese Phone number ID o ese token. Revisa que los copiaste completos y que el token no haya vencido.",
      };
    }
    const body = (await res.json().catch(() => ({}))) as { display_phone_number?: unknown; verified_name?: unknown };
    const text = (v: unknown, max: number) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : null);
    return { ok: true, displayPhone: text(body.display_phone_number, 30), verifiedName: text(body.verified_name, 120) };
  };
}

let verifier: NumberVerifier | undefined;
export const getVerifier = () => (verifier ??= graphVerifier());
/** Pruebas: un verificador falso (undefined vuelve al de Meta). */
export function setVerifier(v: NumberVerifier | undefined) {
  verifier = v;
}
