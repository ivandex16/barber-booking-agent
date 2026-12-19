// Dónde se guardan las fotos y logos (fase 5c de PLAN-SAAS.md). Tres opciones, con la misma forma:
//
//   - S3 (Neon Object Storage en producción): si están AWS_ENDPOINT_URL_S3, AWS_ACCESS_KEY_ID,
//     AWS_SECRET_ACCESS_KEY y MEDIA_BUCKET. El bucket es de lectura pública: la URL sirve directo en <img>.
//   - Carpeta local (desarrollo): uploads/ en la raíz, servida por la API en /uploads.
//   - Memoria (pruebas): setStorage(memoryStorage()).
//
// Las claves (keys) son "<shopId>/<tipo>/<id>-<aleatorio>.<ext>": una foto nueva tiene otra URL,
// así el navegador y WhatsApp nunca muestran la vieja guardada en caché.

import { mkdir, unlink, writeFile } from "node:fs/promises";
import path from "node:path";
import { encodePath, signS3Request, type S3Credentials } from "./s3sign";

export interface Storage {
  /** Guarda el archivo y devuelve la URL pública. */
  put(key: string, body: Buffer, contentType: string): Promise<string>;
  /** Borra un archivo por su URL. Si la URL no es de este almacenamiento (ej. /img/... de la demo), no hace nada. */
  remove(url: string): Promise<void>;
  /** Para leer una foto propia sin pasar por internet (la tarjeta de WhatsApp). null si no es de aquí. */
  localPath?(url: string): string | null;
}

// ---------------------------------------------------------------------------
// S3 (Neon Object Storage)
// ---------------------------------------------------------------------------

export interface S3StorageConfig extends S3Credentials {
  endpoint: string; // https://<branch>.storage.<region>.aws.neon.tech
  bucket: string;
  /** Base pública de las URLs. Por defecto <endpoint>/<bucket> (estilo path, como pide Neon). */
  publicBaseUrl?: string;
}

export function s3Storage(config: S3StorageConfig, fetchFn: typeof fetch = fetch): Storage {
  const endpoint = config.endpoint.replace(/\/+$/, "");
  const publicBase = (config.publicBaseUrl || `${endpoint}/${config.bucket}`).replace(/\/+$/, "");
  const objectUrl = (key: string) => new URL(`${endpoint}/${config.bucket}/${encodePath(key)}`);

  async function send(method: "PUT" | "DELETE", key: string, body?: Buffer, contentType?: string) {
    const url = objectUrl(key);
    const headers = signS3Request({
      method,
      url,
      headers: contentType ? { "content-type": contentType, "cache-control": "public, max-age=31536000, immutable" } : {},
      body,
      credentials: config,
    });
    const res = await fetchFn(url, { method, headers, body: body ? new Uint8Array(body) : undefined, signal: AbortSignal.timeout(15_000) });
    // 404 al borrar = ya no estaba: está bien.
    if (!res.ok && !(method === "DELETE" && res.status === 404)) {
      throw new Error(`[storage] ${method} ${key} respondió ${res.status}`);
    }
  }

  return {
    async put(key, body, contentType) {
      await send("PUT", key, body, contentType);
      return `${publicBase}/${encodePath(key)}`;
    },
    async remove(url) {
      if (!url.startsWith(`${publicBase}/`)) return;
      await send("DELETE", decodeURIComponent(url.slice(publicBase.length + 1)));
    },
  };
}

// ---------------------------------------------------------------------------
// Carpeta local (desarrollo)
// ---------------------------------------------------------------------------

export const LOCAL_UPLOADS_DIR = path.resolve(process.cwd(), "uploads");

/**
 * publicBaseUrl: cómo la ve el navegador. La web en desarrollo llama a la API por /api (proxy de Vite),
 * así que por defecto es /api/uploads; la API sirve la carpeta en /uploads (app.ts).
 */
export function diskStorage(dir = LOCAL_UPLOADS_DIR, publicBaseUrl = "/api/uploads"): Storage {
  const base = publicBaseUrl.replace(/\/+$/, "");
  const fileOf = (url: string) => {
    if (!url.startsWith(`${base}/`)) return null;
    const file = path.resolve(dir, decodeURIComponent(url.slice(base.length + 1)));
    return file.startsWith(dir + path.sep) ? file : null; // nada de ../ para salirse de la carpeta
  };
  return {
    async put(key, body) {
      const file = path.resolve(dir, key);
      await mkdir(path.dirname(file), { recursive: true });
      await writeFile(file, body);
      return `${base}/${encodePath(key)}`;
    },
    async remove(url) {
      const file = fileOf(url);
      if (file) await unlink(file).catch(() => undefined);
    },
    localPath: fileOf,
  };
}

// ---------------------------------------------------------------------------
// Memoria (pruebas)
// ---------------------------------------------------------------------------

export function memoryStorage(base = "https://media.test") {
  const files = new Map<string, { body: Buffer; contentType: string }>();
  const storage: Storage & { files: typeof files } = {
    files,
    async put(key, body, contentType) {
      files.set(key, { body, contentType });
      return `${base}/${key}`;
    },
    async remove(url) {
      if (url.startsWith(`${base}/`)) files.delete(url.slice(base.length + 1));
    },
  };
  return storage;
}

// ---------------------------------------------------------------------------
// El que se usa
// ---------------------------------------------------------------------------

export function storageFromEnv(env: NodeJS.ProcessEnv = process.env): Storage {
  const { AWS_ENDPOINT_URL_S3, AWS_ACCESS_KEY_ID, AWS_SECRET_ACCESS_KEY, MEDIA_BUCKET } = env;
  if (AWS_ENDPOINT_URL_S3 && AWS_ACCESS_KEY_ID && AWS_SECRET_ACCESS_KEY && MEDIA_BUCKET) {
    return s3Storage({
      endpoint: AWS_ENDPOINT_URL_S3,
      accessKeyId: AWS_ACCESS_KEY_ID,
      secretAccessKey: AWS_SECRET_ACCESS_KEY,
      region: env.AWS_REGION || "us-east-2",
      bucket: MEDIA_BUCKET,
      publicBaseUrl: env.MEDIA_PUBLIC_URL,
    });
  }
  return diskStorage(LOCAL_UPLOADS_DIR, env.MEDIA_LOCAL_URL || "/api/uploads");
}

let current: Storage | undefined;

export function getStorage(): Storage {
  return (current ??= storageFromEnv());
}

/** Para las pruebas (memoryStorage) o para volver al de las variables de entorno (undefined). */
export function setStorage(storage: Storage | undefined): void {
  current = storage;
}
