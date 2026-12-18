import type { AppointmentStatus } from "@contract";
import { Badge } from "./ui";

export const STATUS_LABEL: Record<AppointmentStatus, string> = {
  booked: "Reservada",
  cancelled: "Cancelada",
  no_show: "No vino",
};

export function StatusBadge({ status }: { status: AppointmentStatus }) {
  const tone = ({ booked: "accent", cancelled: "neutral", no_show: "danger" } as const)[status];
  return <Badge tone={tone}>{STATUS_LABEL[status]}</Badge>;
}
