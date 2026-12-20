// Panel → Ajustes → WhatsApp (fase 6a): ver, conectar y desconectar el número de la barbería.

import type { Result } from "./booking.service";
import type { ConnectWhatsAppBody, WhatsAppStatus } from "./contract";
import { canEncrypt } from "./secrets";
import { defaultShopId } from "./shops";
import { formatBogota } from "./time";
import { deleteNumber, getVerifier, numberInfo, saveNumber, shopOfPhoneId } from "../whatsapp/numbers";

/** El número de la demo (WHATSAPP_PHONE_NUMBER_ID + WHATSAPP_TOKEN) atiende a la barbería por defecto. */
function platformNumber(env: NodeJS.ProcessEnv): string | null {
  return env.WHATSAPP_PHONE_NUMBER_ID && env.WHATSAPP_TOKEN ? env.WHATSAPP_PHONE_NUMBER_ID : null;
}

export async function estadoWhatsApp(shopId: string, env: NodeJS.ProcessEnv = process.env): Promise<WhatsAppStatus> {
  const base = { canConnect: canEncrypt(env) };
  const info = await numberInfo(shopId);
  if (info) {
    return {
      ...base,
      connected: true,
      source: "panel",
      phoneNumberId: info.phoneNumberId,
      displayPhone: info.displayPhone,
      verifiedName: info.verifiedName,
      updatedAt: formatBogota(info.updatedAt),
    };
  }
  const platform = platformNumber(env);
  if (platform && shopId === (await defaultShopId())) {
    return { ...base, connected: true, source: "platform", phoneNumberId: platform, displayPhone: null, verifiedName: null, updatedAt: null };
  }
  return { ...base, connected: false, source: null, phoneNumberId: null, displayPhone: null, verifiedName: null, updatedAt: null };
}

export async function conectarWhatsApp(shopId: string, body: ConnectWhatsAppBody, env: NodeJS.ProcessEnv = process.env): Promise<Result<WhatsAppStatus>> {
  if (!canEncrypt(env)) {
    return { ok: false, code: "UNAVAILABLE", message: "El servidor todavía no puede guardar tokens de WhatsApp (falta WHATSAPP_TOKEN_KEY). Avísale al soporte." };
  }
  const owner = await shopOfPhoneId(body.phoneNumberId);
  if ((owner && owner !== shopId) || (body.phoneNumberId === platformNumber(env) && shopId !== (await defaultShopId()))) {
    return { ok: false, code: "CONFLICT", message: "Ese número ya está conectado a otra barbería." };
  }
  const check = await getVerifier()(body.phoneNumberId, body.token);
  if (!check.ok) return { ok: false, code: check.reason === "REJECTED" ? "INVALID_INPUT" : "UNAVAILABLE", message: check.message };

  try {
    await saveNumber(shopId, { phoneNumberId: body.phoneNumberId, token: body.token, displayPhone: check.displayPhone, verifiedName: check.verifiedName });
  } catch (err) {
    // Dos barberías guardando el mismo número a la vez: gana una, la otra choca con el UNIQUE.
    if ((err as { code?: string }).code === "23505") return { ok: false, code: "CONFLICT", message: "Ese número ya está conectado a otra barbería." };
    throw err;
  }
  return { ok: true, data: await estadoWhatsApp(shopId, env) };
}

export async function desconectarWhatsApp(shopId: string, env: NodeJS.ProcessEnv = process.env): Promise<Result<WhatsAppStatus>> {
  await deleteNumber(shopId);
  return { ok: true, data: await estadoWhatsApp(shopId, env) };
}
