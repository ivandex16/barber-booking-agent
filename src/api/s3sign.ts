// Firma AWS Signature Version 4 para S3, sin el SDK de AWS (~1 MB menos y nada que instalar).
// Neon Object Storage habla S3: con esto se suben y borran fotos (storage.ts).
// Referencia: https://docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-header-based-auth.html

import { createHash, createHmac } from "node:crypto";

export interface S3Credentials {
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
}

const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");
const hmac = (key: string | Buffer, data: string) => createHmac("sha256", key).update(data).digest();

/** Cada parte del path se codifica como pide S3 (RFC 3986), sin tocar las "/". */
export const encodePath = (path: string) =>
  path
    .split("/")
    .map((p) => encodeURIComponent(p).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`))
    .join("/");

/**
 * Devuelve los encabezados firmados (Authorization, x-amz-date, x-amz-content-sha256) para una petición.
 * `headers` son los que también se mandan (ej. content-type, range); todos entran en la firma.
 */
export function signS3Request(input: {
  method: string;
  url: URL;
  headers?: Record<string, string>;
  body?: Uint8Array | string;
  credentials: S3Credentials;
  now?: Date;
}): Record<string, string> {
  const { method, url, credentials } = input;
  const amzDate = (input.now ?? new Date()).toISOString().replace(/[:-]|\.\d{3}/g, ""); // 20130524T000000Z
  const date = amzDate.slice(0, 8);
  const payloadHash = sha256(input.body ?? "");

  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(input.headers ?? {})) headers[k.toLowerCase()] = v.trim();
  headers.host = url.host;
  headers["x-amz-content-sha256"] = payloadHash;
  headers["x-amz-date"] = amzDate;

  const signedNames = Object.keys(headers).sort();
  const canonicalHeaders = signedNames.map((k) => `${k}:${headers[k]}\n`).join("");
  const signedHeaders = signedNames.join(";");
  const query = [...url.searchParams.entries()]
    .map(([k, v]) => [encodeURIComponent(k), encodeURIComponent(v)] as const)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");

  const canonicalRequest = [method, encodePath(decodeURIComponent(url.pathname)), query, canonicalHeaders, signedHeaders, payloadHash].join("\n");
  const scope = `${date}/${credentials.region}/s3/aws4_request`;
  const stringToSign = ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonicalRequest)].join("\n");

  const kDate = hmac(`AWS4${credentials.secretAccessKey}`, date);
  const kRegion = hmac(kDate, credentials.region);
  const kService = hmac(kRegion, "s3");
  const kSigning = hmac(kService, "aws4_request");
  const signature = createHmac("sha256", kSigning).update(stringToSign).digest("hex");

  const { host: _host, ...sent } = headers; // fetch pone el host solo
  return {
    ...sent,
    authorization: `AWS4-HMAC-SHA256 Credential=${credentials.accessKeyId}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
  };
}
