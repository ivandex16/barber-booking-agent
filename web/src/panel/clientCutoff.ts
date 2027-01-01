function cutoffLabel(minutes: number) {
  if (!minutes) return "Hasta la hora de la cita";
  const hours = Math.floor(minutes / 60) % 24;
  const days = Math.floor(minutes / 1440);
  const rest = minutes % 60;
  const parts = [
    days && `${days} día${days === 1 ? "" : "s"}`,
    hours && `${hours} hora${hours === 1 ? "" : "s"}`,
    rest && `${rest} minuto${rest === 1 ? "" : "s"}`,
  ].filter(Boolean);
  return new Intl.ListFormat("es").format(parts.map(String)) + " antes";
}

export function cutoffOptions(saved: number) {
  return [...new Set([0, 60, 120, 1440, saved])].map((id) => ({ id, label: cutoffLabel(id) }));
}
