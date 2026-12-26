// Firma de los webhooks de Meta.
//
// Meta firma cada POST con HMAC-SHA256 usando el App Secret de tu app y manda la firma en la cabecera
// X-Hub-Signature-256: sha256=<hex>. Si recalculamos la firma sobre el body CRUDO (los bytes exactos que
// llegaron) y coincide, el mensaje viene de Meta y nadie lo modificó en el camino.

import { createHash, createHmac, timingSafeEqual } from "node:crypto";

export const SIGNATURE_HEADER = "x-hub-signature-256";

/** "sha256=<hex>" de un body con un secreto. Lo usan las pruebas y el simulador para firmar como Meta. */
export function signPayload(rawBody: Buffer | string, appSecret: string): string {
  return "sha256=" + createHmac("sha256", appSecret).update(rawBody).digest("hex");
}

/** Compara dos secretos en tiempo constante. Se comparan sus hashes, así tampoco se nota el largo. */
export function sameSecret(a: string, b: string): boolean {
  const digest = (s: string) => createHash("sha256").update(s).digest();
  return timingSafeEqual(digest(a), digest(b));
}

/**
 * ¿La firma recibida es la correcta para este body?
 * timingSafeEqual compara en tiempo constante: con una comparación normal (===), un atacante podría
 * medir cuánto tarda la respuesta y adivinar la firma carácter por carácter.
 */
export function isValidSignature(rawBody: Buffer, header: string | undefined, appSecret: string): boolean {
  if (!header || !header.startsWith("sha256=")) return false;
  const expected = Buffer.from(signPayload(rawBody, appSecret));
  const received = Buffer.from(header);
  return expected.length === received.length && timingSafeEqual(expected, received);
}
