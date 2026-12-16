import type { AppointmentStatus } from "@contract";

export const STATUS_LABEL: Record<AppointmentStatus, string> = {
  booked: "Agendada",
  cancelled: "Cancelada",
  no_show: "No vino",
};

export function StatusBadge({ status }: { status: AppointmentStatus }) {
  const styles = {
    booked: "bg-accent-soft text-accent",
    cancelled: "bg-surface-raised text-muted",
    no_show: "bg-danger/15 text-danger",
  }[status];
  return <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${styles}`}>{STATUS_LABEL[status]}</span>;
}
