// Achica la foto en el navegador antes de subirla: una foto de celular pesa 3–8 MB y la API acepta 1 MB.
// Así se sube rápido (también con datos móviles) y no hace falta procesar imágenes en el servidor.

export type ImagePreset = "photo" | "logo";

const PRESETS: Record<ImagePreset, { max: number; type: "image/jpeg" | "image/png"; quality?: number }> = {
  // Barberos y servicios: JPEG (lo lee también la tarjeta de WhatsApp), lado mayor de 800 px.
  photo: { max: 800, type: "image/jpeg", quality: 0.85 },
  // Logo: PNG para no perder el fondo transparente.
  logo: { max: 512, type: "image/png" },
};

const MAX_UPLOAD = 1024 * 1024;

export class ImageReadError extends Error {}

function toBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

export async function prepareImage(file: File, preset: ImagePreset): Promise<Blob> {
  if (!file.type.startsWith("image/")) throw new ImageReadError("Ese archivo no es una imagen.");
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: "from-image" }); // respeta la rotación del celular
  } catch {
    throw new ImageReadError("No pudimos abrir esa imagen. Prueba con una foto JPG o PNG.");
  }
  const { max, type, quality } = PRESETS[preset];
  const scale = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(bitmap.width * scale);
  canvas.height = Math.round(bitmap.height * scale);
  const ctx = canvas.getContext("2d")!;
  if (type === "image/jpeg") {
    ctx.fillStyle = "#fff"; // JPEG no tiene transparencia: blanco en vez de negro
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  bitmap.close();

  let blob = await toBlob(canvas, type, quality);
  // Un PNG muy detallado puede pasar de 1 MB: entonces WebP (también guarda la transparencia).
  if (blob && blob.size > MAX_UPLOAD) blob = await toBlob(canvas, "image/webp", 0.9);
  if (!blob || blob.size > MAX_UPLOAD) throw new ImageReadError("La imagen sigue muy pesada. Prueba con otra.");
  return blob;
}
