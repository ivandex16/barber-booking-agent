// Cifra secretos que se guardan en la base (el token de WhatsApp de cada barbería, fase 6a).
// AES-256-GCM: además de cifrar, detecta si alguien cambió el texto guardado (la "etiqueta" no cuadra).
// Formato guardado: "v1.<iv>.<etiqueta>.<cifrado>" en base64url. El "v1" deja cambiar de método después.
//
// La llave sale de WHATSAPP_TOKEN_KEY (un texto aleatorio largo, solo en .env / Render). Si se pierde,
// los tokens guardados ya no se pueden leer: cada barbería tendría que volver a pegar el suyo.

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const MIN_KEY_LENGTH = 32;

export class MissingKeyError extends Error {
  constructor() {
    super("Falta WHATSAPP_TOKEN_KEY (32 caracteres o más) para guardar tokens de WhatsApp.");
  }
}

/** La llave de 32 bytes, derivada del texto de la variable (así sirve cualquier texto aleatorio largo). */
function keyFrom(env: NodeJS.ProcessEnv): Buffer {
  const raw = env.WHATSAPP_TOKEN_KEY;
  if (!raw || raw.length < MIN_KEY_LENGTH) throw new MissingKeyError();
  return createHash("sha256").update(raw).digest();
}

export function canEncrypt(env: NodeJS.ProcessEnv = process.env): boolean {
  return !!env.WHATSAPP_TOKEN_KEY && env.WHATSAPP_TOKEN_KEY.length >= MIN_KEY_LENGTH;
}

export function encryptSecret(plain: string, env: NodeJS.ProcessEnv = process.env): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFrom(env), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

/** Lanza si la llave es otra o el texto fue alterado. */
export function decryptSecret(stored: string, env: NodeJS.ProcessEnv = process.env): string {
  const [version, iv, tag, data] = stored.split(".");
  if (version !== "v1" || !iv || !tag || !data) throw new Error("Secreto guardado con un formato desconocido.");
  const decipher = createDecipheriv("aes-256-gcm", keyFrom(env), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}
