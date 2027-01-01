// Datos de la barbería que se muestran en la web. Marca ficticia (ver DESIGN.md).
// Para otra barbería basta con cambiar este archivo, el tema y las fotos.

export const BRAND = {
  name: "Filo",
  suffix: "Barber Club",
  /** Número de WhatsApp de la barbería en formato internacional sin "+" (ej. 573001234567). */
  whatsappNumber: import.meta.env.VITE_WHATSAPP_NUMBER ?? "",
} as const;

/** Demo pública del chat (simulador de WhatsApp en la API). Vacío = no se muestra el botón. */
export const DEMO_CHAT_URL = import.meta.env.VITE_DEMO_CHAT_URL ?? "";

/** Enlace para volver al chat de WhatsApp. Vacío si no hay número configurado. */
export function whatsappLink(text?: string, whatsapp?: string | null): string {
  const number = whatsapp ? `57${whatsapp}` : BRAND.whatsappNumber;
  if (!number) return "";
  const q = text ? `?text=${encodeURIComponent(text)}` : "";
  return `https://wa.me/${number}${q}`;
}
