// Teléfonos: la base y la API guardan el celular colombiano de 10 dígitos (3001234567);
// WhatsApp identifica a cada persona con su número internacional sin "+" (573001234567), su "wa_id".
// La conversión vive SOLO aquí, para no repetirla (ni equivocarla) en varios lugares.

const COLOMBIA = "57";
const LOCAL_MOBILE = /^3\d{9}$/; // celular colombiano: 10 dígitos, empieza por 3

/** "3001234567" → "573001234567". Lanza si no es un celular colombiano válido. */
export function toWhatsAppId(localPhone: string): string {
  if (!LOCAL_MOBILE.test(localPhone)) throw new Error(`Celular colombiano inválido: ${localPhone}`);
  return COLOMBIA + localPhone;
}

/**
 * wa_id de WhatsApp → celular local, o null si no es un celular colombiano.
 * Acepta "573001234567" y también "+57 300 123 4567" (espacios, guiones, +).
 */
export function fromWhatsAppId(waId: string): string | null {
  const digits = waId.replace(/[\s()+-]/g, "");
  if (!/^\d+$/.test(digits) || !digits.startsWith(COLOMBIA)) return null;
  const local = digits.slice(COLOMBIA.length);
  return LOCAL_MOBILE.test(local) ? local : null;
}

/** Para logs: "573001234567" → "57******4567". Nunca se registra el número completo. */
export function maskPhone(phone: string): string {
  return phone.length <= 4 ? "****" : phone.slice(0, 2) + "*".repeat(phone.length - 6) + phone.slice(-4);
}
