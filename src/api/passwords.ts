// Contraseñas con scrypt (viene en Node: sin dependencias). scrypt es lento y gasta memoria A PROPÓSITO:
// probar millones de contraseñas contra un hash robado sale carísimo.
//
// Formato guardado: scrypt$N$r$p$<sal>$<hash>. Los parámetros van dentro del texto, así se pueden
// subir más adelante sin romper las contraseñas que ya existen (cada una se verifica con los suyos).

import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual, type ScryptOptions } from "node:crypto";

/** N = 2^15, r = 8 → 32 MB por cálculo: seguro y cabe en el plan gratis de Render (512 MB). */
const PARAMS = { N: 2 ** 15, r: 8, p: 1 };
const KEY_LENGTH = 32;
const MAX_MEMORY = 64 * 1024 * 1024; // el límite por defecto de Node (32 MB) se queda justo

/**
 * Máximo de scrypt a la vez (SEC-02): cada uno usa 32 MB. Sin tope, 20 logins simultáneos gastan 640 MB y tumban
 * un servicio de 512 MB. Los demás esperan su turno en fila (unos 100 ms cada uno).
 */
export const MAX_CONCURRENT_SCRYPT = 2;
let active = 0;
const waiting: Array<() => void> = [];

async function withSlot<T>(fn: () => Promise<T>): Promise<T> {
  if (active >= MAX_CONCURRENT_SCRYPT) await new Promise<void>((resolve) => waiting.push(resolve)); // el turno se hereda: active no baja
  else active++;
  try {
    return await fn();
  } finally {
    const next = waiting.shift();
    if (next) next();
    else active--;
  }
}

/** Para las pruebas: cuántos scrypt corren y cuántos esperan turno. */
export const scryptLoad = () => ({ active, waiting: waiting.length });

function scrypt(password: string, salt: Buffer, keyLength: number, options: ScryptOptions): Promise<Buffer> {
  return withSlot(
    () =>
      new Promise<Buffer>((resolve, reject) =>
        scryptCallback(password, salt, keyLength, options, (err, key) => (err ? reject(err) : resolve(key))),
      ),
  );
}

/** NFKC: la misma contraseña escrita en otro teclado (tildes compuestas o no) da el mismo hash. */
const normalize = (password: string) => password.normalize("NFKC");

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16); // sal distinta por contraseña: dos personas con "12345678" no comparten hash
  const hash = await scrypt(normalize(password), salt, KEY_LENGTH, { ...PARAMS, maxmem: MAX_MEMORY });
  return `scrypt$${PARAMS.N}$${PARAMS.r}$${PARAMS.p}$${salt.toString("base64url")}$${hash.toString("base64url")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parts = stored.split("$");
  if (parts.length !== 6 || parts[0] !== "scrypt") return false;
  const [, n, r, p, salt, hash] = parts as [string, string, string, string, string, string];
  const expected = Buffer.from(hash, "base64url");
  const actual = await scrypt(normalize(password), Buffer.from(salt, "base64url"), expected.length, {
    N: Number(n),
    r: Number(r),
    p: Number(p),
    maxmem: MAX_MEMORY,
  });
  // Comparación en tiempo constante: el tiempo no delata cuántos bytes coinciden.
  return timingSafeEqual(actual, expected);
}

let dummy: Promise<string> | undefined;
/**
 * Hash de una contraseña que nadie conoce. Si el correo no existe, igual se verifica contra este:
 * así "correo no existe" tarda lo mismo que "contraseña mala" y el tiempo no revela qué correos tienen cuenta.
 */
export function dummyHash(): Promise<string> {
  dummy ??= hashPassword(randomBytes(16).toString("hex"));
  return dummy;
}

/** Tokens de sesión y de "olvidé mi contraseña": 32 bytes al azar para el usuario, SHA-256 para la base. */
export function newToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token) };
}

export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
