// Cifra secretos que se guardan en la base: el token de WhatsApp de cada barbería (fase 6a, llave WHATSAPP_TOKEN_KEY)
// y el secreto del segundo paso de cada dueño (SEC-03b, llave MFA_KEY).
// AES-256-GCM: además de cifrar, detecta si alguien cambió el texto guardado (la "etiqueta" no cuadra).
// Formato guardado: "v1.<iv>.<etiqueta>.<cifrado>" en base64url. El "v1" deja cambiar de método después.
//
// La llave sale de WHATSAPP_TOKEN_KEY (un texto aleatorio largo, solo en .env / Render). Si se pierde,
// los tokens guardados ya no se pueden leer: cada barbería tendría que volver a pegar el suyo.

import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const MIN_KEY_LENGTH = 32;

/** Cada uso tiene SU llave: que se filtre una no abre lo de la otra. */
export type KeyName = "WHATSAPP_TOKEN_KEY" | "MFA_KEY";

export class MissingKeyError extends Error {
  constructor(name: KeyName = "WHATSAPP_TOKEN_KEY") {
    super(`Falta ${name} (32 caracteres o más) para guardar secretos en la base.`);
  }
}

/** La llave de 32 bytes, derivada del texto de la variable (así sirve cualquier texto aleatorio largo). */
function keyFrom(env: NodeJS.ProcessEnv, name: KeyName): Buffer {
  const raw = env[name];
  if (!raw || raw.length < MIN_KEY_LENGTH) throw new MissingKeyError(name);
  return createHash("sha256").update(raw).digest();
}

export function canEncrypt(env: NodeJS.ProcessEnv = process.env, name: KeyName = "WHATSAPP_TOKEN_KEY"): boolean {
  return (env[name]?.length ?? 0) >= MIN_KEY_LENGTH;
}

export function encryptSecret(plain: string, env: NodeJS.ProcessEnv = process.env, name: KeyName = "WHATSAPP_TOKEN_KEY"): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFrom(env, name), iv);
  const data = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

/** Lanza si la llave es otra o el texto fue alterado. */
export function decryptSecret(stored: string, env: NodeJS.ProcessEnv = process.env, name: KeyName = "WHATSAPP_TOKEN_KEY"): string {
  const [version, iv, tag, data] = stored.split(".");
  if (version !== "v1" || !iv || !tag || !data) throw new Error("Secreto guardado con un formato desconocido.");
  const decipher = createDecipheriv("aes-256-gcm", keyFrom(env, name), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}
