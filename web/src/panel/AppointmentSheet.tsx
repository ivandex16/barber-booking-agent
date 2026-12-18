// Detalle de una cita: datos del cliente (llamar / WhatsApp) y acciones (cancelar, "no vino").
// En el celular sube desde abajo; en computador es un panel a la derecha.

import { MessageCircle, Phone } from "lucide-react";
import { useState } from "react";
import type { PanelAppointment } from "@contract";
import { clockLabelWithPeriod, longDateLabel, minutesOf } from "../dates";
import { cop } from "../format";
import { errorText } from "./AuthPages";
import { useCancelAppointment, useNoShow } from "./hooks";
import { StatusBadge } from "./status";
import { Avatar, Button, FormError, Sheet } from "./ui";

const action =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-[var(--radius-md)] border border-border bg-surface-raised px-4 text-sm font-medium hover:border-muted";

export function AppointmentSheet({ slug, appointment: a, onClose }: { slug: string; appointment: PanelAppointment; onClose: () => void }) {
  const cancel = useCancelAppointment(slug);
  const noShow = useNoShow(slug);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const started = new Date(a.start) <= new Date();
  const error = cancel.error ?? noShow.error;

  const rows: Array<[string, string]> = [
    ["Fecha", longDateLabel(a.start.slice(0, 10))],
    ["Hora", `${clockLabelWithPeriod(minutesOf(a.start))} – ${clockLabelWithPeriod(minutesOf(a.end))}`],
    ["Servicio", a.serviceName],
    ["Precio", cop(a.priceCOP)],
    ["Celular", a.clientPhone.replace(/(\d{3})(\d{3})(\d{4})/, "$1 $2 $3")],
  ];

  return (
    <Sheet
      title={a.clientName}
      subtitle={
        <span className="flex items-center gap-2">
          <StatusBadge status={a.status} />
          <span>Cita {a.id}</span>
        </span>
      }
      onClose={onClose}
    >
      <div className="grid grid-cols-2 gap-2">
        <a href={`tel:+57${a.clientPhone}`} className={action}>
          <Phone className="size-4 text-accent" aria-hidden="true" />
          Llamar
        </a>
        <a href={`https://wa.me/57${a.clientPhone}`} target="_blank" rel="noopener noreferrer" className={action}>
          <MessageCircle className="size-4 text-accent" aria-hidden="true" />
          WhatsApp
        </a>
      </div>

      <div className="flex items-center gap-3 rounded-[var(--radius-md)] border border-border bg-surface-raised p-3">
        <Avatar name={a.barberName} />
        <div>
          <p className="text-xs text-muted">Barbero</p>
          <p className="font-medium">{a.barberName}</p>
        </div>
      </div>

      <dl className="flex flex-col divide-y divide-border rounded-[var(--radius-md)] border border-border">
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-center justify-between gap-4 px-3 py-2.5 text-sm">
            <dt className="text-muted">{k}</dt>
            <dd className="text-right font-medium tabular-nums first-letter:uppercase">{v}</dd>
          </div>
        ))}
      </dl>

      <FormError message={errorText(error)} />

      {a.status === "booked" && (
        <div className="flex flex-col gap-2">
          <Button
            variant="ghost"
            disabled={!started}
            loading={noShow.isPending}
            onClick={() => noShow.mutate(a.id, { onSuccess: onClose })}
            title={started ? undefined : "Se puede marcar cuando llegue la hora de la cita"}
          >
            No vino
          </Button>
          {confirmCancel ? (
            <div className="flex flex-col gap-2 rounded-[var(--radius-md)] border border-danger/50 p-3">
              <p className="text-sm">¿Cancelar la cita de {a.clientName}? La hora queda libre para otro cliente.</p>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="ghost" onClick={() => setConfirmCancel(false)}>
                  No
                </Button>
                <Button variant="danger" loading={cancel.isPending} onClick={() => cancel.mutate(a.id, { onSuccess: onClose })}>
                  Sí, cancelar
                </Button>
              </div>
            </div>
          ) : (
            <Button variant="danger" onClick={() => setConfirmCancel(true)}>
              Cancelar cita
            </Button>
          )}
          {!started && <p className="text-xs text-muted">"No vino" se activa cuando llega la hora de la cita.</p>}
        </div>
      )}
    </Sheet>
  );
}
