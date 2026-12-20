// Fotos de barberos y servicios, y logo de la barbería (fase 5c de PLAN-SAAS.md).
//
// La web achica la imagen antes de subirla (~512 px); aquí solo se revisa que sea una imagen de verdad
// (por sus bytes, images.ts) y que no pase de 1 MB. Orden: subir la nueva → guardar su URL → borrar la vieja.
// Si falla el borrado, queda un archivo huérfano (se registra), pero la barbería nunca se queda sin foto.

import { randomBytes } from "node:crypto";
import type { Result } from "./booking.service";
import { setMediaUrl } from "./db";
import { detectImage, MAX_IMAGE_BYTES } from "./images";
import type { ImageResponse } from "./contract";
import { getStorage } from "./storage";

export type MediaTarget = { kind: "barber" | "service"; id: string } | { kind: "logo" };

const NOT_FOUND: Record<MediaTarget["kind"], string> = {
  barber: "Ese barbero no existe.",
  service: "Ese servicio no existe.",
  logo: "Esa barbería no existe.",
};

const fail = (code: "NOT_FOUND" | "INVALID_INPUT", message: string) => ({ ok: false as const, code, message });

function keyFor(shopId: string, target: MediaTarget, ext: string): string {
  const random = randomBytes(6).toString("hex");
  return target.kind === "logo" ? `${shopId}/logo-${random}.${ext}` : `${shopId}/${target.kind}s/${target.id}-${random}.${ext}`;
}

async function removeOld(url: string | null) {
  if (!url) return;
  try {
    await getStorage().remove(url);
  } catch (err) {
    console.error("[media] no se pudo borrar la imagen anterior:", (err as Error).message);
  }
}

export async function subirImagen(shopId: string, target: MediaTarget, body: unknown): Promise<Result<ImageResponse>> {
  if (!Buffer.isBuffer(body) || body.length === 0) return fail("INVALID_INPUT", "No llegó ninguna imagen.");
  if (body.length > MAX_IMAGE_BYTES) return fail("INVALID_INPUT", "La imagen pesa más de 1 MB.");
  const type = detectImage(body);
  if (!type) return fail("INVALID_INPUT", "Sube una foto en JPG, PNG o WebP.");

  const url = await getStorage().put(keyFor(shopId, target, type.ext), body, type.contentType);
  const saved = await setMediaUrl(shopId, target, url);
  if (!saved) {
    await removeOld(url); // el barbero o servicio no existe: no dejamos el archivo suelto
    return fail("NOT_FOUND", NOT_FOUND[target.kind]);
  }
  await removeOld(saved.previous);
  return { ok: true, data: { url } };
}

export async function quitarImagen(shopId: string, target: MediaTarget): Promise<Result<ImageResponse>> {
  const saved = await setMediaUrl(shopId, target, null);
  if (!saved) return fail("NOT_FOUND", NOT_FOUND[target.kind]);
  await removeOld(saved.previous);
  return { ok: true, data: { url: null } };
}
