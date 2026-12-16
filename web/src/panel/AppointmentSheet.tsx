// Detalle de una cita: datos del cliente (llamar / WhatsApp) y acciones (cancelar, "no vino").

import { useState } from "react";
import type { PanelAppointment } from "@contract";
import { clockLabelWithPeriod, longDateLabel, minutesOf } from "../dates";
import { cop } from "../format";
import { errorText } from "./AuthPages";
import { useCancelAppointment, useNoShow } from "./hooks";
import { StatusBadge } from "./status";
import { Button, FormError, Sheet } from "./ui";

export function AppointmentSheet({ slug, appointment: a, onClose }: { slug: string; appointment: PanelAppointment; onClose: () => void }) {
  const cancel = useCancelAppointment(slug);
  const noShow = useNoShow(slug);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const started = new Date(a.start) <= new Date();
  const error = cancel.error ?? noShow.error;

  const rows: Array<[string, string]> = [
    ["Fecha", longDateLabel(a.start.slice(0, 10))],
    ["Hora", `${clockLabelWithPeriod(minutesOf(a.start))} – ${clockLabelWithPeriod(minutesOf(a.end))}`],
    ["Barbero", a.barberName],
    ["Servicio", `${a.serviceName} · ${cop(a.priceCOP)}`],
  ];

  return (
    <Sheet title={a.clientName} onClose={onClose}>
      <div className="flex items-center gap-2">
        <StatusBadge status={a.status} />
        <span className="text-sm text-muted">Cita {a.id}</span>
      </div>

      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-muted">{k}</dt>
            <dd className="font-semibold first-letter:uppercase">{v}</dd>
          </div>
        ))}
      </dl>

      <div className="grid grid-cols-2 gap-2">
        <a href={`tel:+57${a.clientPhone}`} className="rounded-[var(--radius-md)] border border-border px-4 py-3 text-center font-bold hover:bg-surface-raised">
          Llamar
        </a>
        <a
          href={`https://wa.me/57${a.clientPhone}`}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-[var(--radius-md)] border border-border px-4 py-3 text-center font-bold hover:bg-surface-raised"
        >
          WhatsApp
        </a>
      </div>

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
            <Button variant="danger" loading={cancel.isPending} onClick={() => cancel.mutate(a.id, { onSuccess: onClose })}>
              Sí, cancelar la cita
            </Button>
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
