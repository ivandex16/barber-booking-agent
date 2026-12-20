// Revisa que lo subido de verdad sea una imagen, mirando sus primeros bytes (el "número mágico"),
// no el Content-Type ni la extensión, que el navegador (o alguien con curl) puede inventar.

export const MAX_IMAGE_BYTES = 1024 * 1024; // 1 MB: la web las achica a ~512 px antes de subir (~50 KB)

export type ImageType = { contentType: "image/jpeg" | "image/png" | "image/webp"; ext: "jpg" | "png" | "webp" };

const startsWith = (buf: Uint8Array, bytes: number[], offset = 0) => bytes.every((b, i) => buf[offset + i] === b);

/** El tipo de imagen según su contenido, o null si no es JPEG, PNG ni WebP. */
export function detectImage(buf: Uint8Array): ImageType | null {
  if (startsWith(buf, [0xff, 0xd8, 0xff])) return { contentType: "image/jpeg", ext: "jpg" };
  if (startsWith(buf, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return { contentType: "image/png", ext: "png" };
  // RIFF....WEBP
  if (startsWith(buf, [0x52, 0x49, 0x46, 0x46]) && startsWith(buf, [0x57, 0x45, 0x42, 0x50], 8)) return { contentType: "image/webp", ext: "webp" };
  return null;
}
