// Etiqueta del estado de una cita. La regla y los colores viven en visualStatus.ts (sin React).
import { Badge } from "./ui";
import { STATUS_LABEL, STATUS_STYLE, type VisualStatus } from "./visualStatus";

export { appointmentLabel, estadoVisual, STATUS_LABEL, STATUS_STYLE, type VisualStatus } from "./visualStatus";

export function StatusBadge({ status }: { status: VisualStatus }) {
  return <Badge tone={STATUS_STYLE[status].tone}>{STATUS_LABEL[status]}</Badge>;
}
