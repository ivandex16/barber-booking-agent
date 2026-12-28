// Detalle de una cita: datos del cliente (llamar / WhatsApp) y acciones (cobrar, anular, cancelar, "no vino").
// En el celular sube desde abajo; en computador es un panel a la derecha.

import { Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import type { PanelAppointment } from "@contract";
import { clockLabelWithPeriod, longDateLabel, minutesOf } from "../dates";
import { cop, phoneLabel } from "../format";
import { useCancelAppointment, useCharge, useNoShow, useVoidCharge } from "./hooks";
import { StatusBadge } from "./status";
import { Avatar, Button, ContactActions, Sheet } from "./ui";

export function AppointmentSheet({ slug, appointment: a, owner, onClose }: { slug: string; owner: boolean; appointment: PanelAppointment; onClose: () => void }) {
  const cancel = useCancelAppointment(slug);
  const noShow = useNoShow(slug);
  const charge = useCharge(slug);
  const voidCharge = useVoidCharge(slug);
  const busy = charge.isPending || voidCharge.isPending || cancel.isPending || noShow.isPending;
  const [confirm, setConfirm] = useState<"void" | "cancel">();
  const [now, setNow] = useState(Date.now);
  const start = Date.parse(a.start);
  const started = start <= now;

  // Si la hoja sigue abierta al empezar la cita, habilita ambas acciones sin esperar otra consulta.
  useEffect(() => {
    if (started || a.status !== "booked") return;
    // Los navegadores limitan la duración de un temporizador. Para citas lejanas, revisar una vez al día.
    const timer = window.setTimeout(() => setNow(Date.now()), Math.min(start - Date.now(), 86_400_000));
    return () => window.clearTimeout(timer);
  }, [a.status, start, started, now]);

  const rows: Array<[string, string]> = [
    ["Fecha", longDateLabel(a.start.slice(0, 10))],
    ["Hora", `${clockLabelWithPeriod(minutesOf(a.start))} – ${clockLabelWithPeriod(minutesOf(a.end))}`],
    ["Servicio", a.serviceName],
    ["Precio", cop(a.priceCOP)],
  ];
  if (a.charge) rows.push(["Cobrada", `${cop(a.charge.totalCOP)} · ${clockLabelWithPeriod(minutesOf(a.charge.chargedAt))}`]);
  if (a.clientPhone) rows.push(["Celular", phoneLabel(a.clientPhone)]);

  return (
    <Sheet
      title={a.clientName}
      subtitle={
        <span className="flex flex-wrap items-center gap-2">
          <StatusBadge status={a.status} />
          <span>Cita {a.id}</span>
          {a.clientPhone && a.clientId && (
            <Link to="/panel/$slug/clientes/$clientId" params={{ slug, clientId: a.clientId }} className="font-semibold text-accent hover:underline">
              Ver historial
            </Link>
          )}
        </span>
      }
      onClose={onClose}
    >
      {a.clientPhone ? (
        <ContactActions phone={a.clientPhone} />
      ) : (
        <p className="text-sm text-muted">Cliente de paso, sin datos de contacto</p>
      )}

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

      {a.charge && owner && (
        confirm === "void" ? (
          <div className="flex flex-col gap-2 rounded-[var(--radius-md)] border border-danger/50 p-3">
            <p className="text-sm">¿Anular el cobro? La cita vuelve a quedar sin cobrar.</p>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="ghost" disabled={busy} onClick={() => setConfirm(undefined)}>No</Button>
              <Button variant="danger" loading={voidCharge.isPending} loadingText="Anulando…"
                onClick={() => voidCharge.mutate(a.id, { onSuccess: () => setConfirm(undefined) })}>
                Sí, anular
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="ghost" disabled={busy} onClick={() => setConfirm("void")}>Anular cobro</Button>
        )
      )}

      {a.status === "booked" && !a.charge && (
        <div className="flex flex-col gap-2">
          <Button variant="primary" disabled={!started || busy} loading={charge.isPending} loadingText="Cobrando…"
            onClick={() => charge.mutate(a.id, { onSuccess: () => setConfirm(undefined) })}>
            Cobrar {cop(a.priceCOP)}
          </Button>
          <Button
            variant="ghost"
            disabled={!started || busy}
            loading={noShow.isPending}
            onClick={() => noShow.mutate(a.id, { onSuccess: onClose })}
            title={started ? undefined : "Se puede marcar cuando llegue la hora de la cita"}
          >
            No vino
          </Button>
          {confirm === "cancel" ? (
            <div className="flex flex-col gap-2 rounded-[var(--radius-md)] border border-danger/50 p-3">
              <p className="text-sm">¿Cancelar la cita de {a.clientName}? La hora queda libre para otro cliente.</p>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="ghost" disabled={busy} onClick={() => setConfirm(undefined)}>
                  No
                </Button>
                <Button variant="danger" disabled={busy} loading={cancel.isPending} loadingText="Cancelando…" onClick={() => cancel.mutate(a.id, { onSuccess: onClose })}>
                  Sí, cancelar
                </Button>
              </div>
            </div>
          ) : (
            <Button variant="danger" disabled={busy} onClick={() => setConfirm("cancel")}>
              Cancelar cita
            </Button>
          )}
          {!started && <p className="text-xs text-muted">«Cobrar» y «No vino» se activan cuando llega la hora de la cita.</p>}
        </div>
      )}
    </Sheet>
  );
}
