import type { PanelAppointment } from "../../../src/api/contract";
import { clockLabelWithPeriod, minutesOf } from "../dates";
import { Badge } from "./ui";

export const STATUS_LABEL = {
  booked: "Reservada",
  to_charge: "Por cobrar",
  charged: "Cobrada",
  no_show: "No vino",
  cancelled: "Cancelada",
} as const;
export type VisualStatus = keyof typeof STATUS_LABEL;

/** El cobro y el fin del turno solo cambian lo que se muestra en el panel. */
export function estadoVisual(cita: Pick<PanelAppointment, "status" | "charge" | "end">, ahora: Date | number): VisualStatus {
  if (cita.status === "cancelled" || cita.status === "no_show") return cita.status;
  if (cita.charge) return "charged";
  return Date.parse(cita.end) <= Number(ahora) ? "to_charge" : "booked";
}

// La leyenda usa las clases del día. El ancho de los bordes depende del espacio de cada tarjeta.
export const STATUS_STYLE = {
  booked: {
    day: "border-accent bg-accent-container text-text", time: "text-accent",
    week: "border-accent bg-accent-container/40", tone: "accent",
  },
  to_charge: {
    day: "border-accent border-dashed bg-accent-container text-text", time: "text-accent",
    week: "border-accent border-dashed bg-accent-container/40", tone: "accent",
  },
  charged: {
    day: "border-success bg-success-container text-on-success-container", time: "text-on-success-container",
    week: "border-success bg-success-container/40 text-on-success-container", tone: "success",
  },
  no_show: {
    day: "border-danger bg-danger-container text-on-danger-container", time: "text-on-danger-container",
    week: "border-danger bg-danger-container/40", tone: "danger",
  },
  cancelled: {
    day: "border-border bg-surface-raised text-muted line-through opacity-70", time: "text-muted",
    week: "border-border text-muted", tone: "neutral",
  },
} as const;

export function appointmentLabel(a: PanelAppointment, status: VisualStatus) {
  return `${clockLabelWithPeriod(minutesOf(a.start))} · ${a.clientName} · ${a.serviceName} · ${a.barberName} · ${STATUS_LABEL[status]}`;
}

export function StatusBadge({ status }: { status: VisualStatus }) {
  return <Badge tone={STATUS_STYLE[status].tone}>{STATUS_LABEL[status]}</Badge>;
}
