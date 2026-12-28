// Formatos para mostrar al cliente (Colombia).

const copFormatter = new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });

/** 25000 -> "$25.000" (Intl pone un espacio después de "$"; se quita para que se vea como en la referencia). */
export const cop = (value: number) => copFormatter.format(value).replace(/\s/g, "");

export const normalizePhone = (phone: string) => phone.replace(/[\s-]/g, "");

export const phoneLabel = (phone: string) => phone.replace(/^(\d{3})(\d{3})(\d{4})$/, "$1 $2 $3");

export const visitsLabel = (count: number) => `${count} ${count === 1 ? "visita" : "visitas"}`;

/** 50 -> "50 min", 90 -> "1 h 30 min" */
export function duration(min: number): string {
  if (min < 60) return `${min} min`;
  const h = Math.floor(min / 60);
  const m = min % 60;
  return m ? `${h} h ${m} min` : `${h} h`;
}
