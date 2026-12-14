// Cita agendada: check animado, "¡Listo, Andrés!" y la tarjeta-ticket. El resumen también llega por WhatsApp (A5).

import type { AppointmentResponse, CatalogBarber } from "@contract";
import { TopBar } from "../../components/TopBar";
import { whatsappLink } from "../../config";
import { clockLabel, longDateLabel, minutesOf } from "../../dates";
import { cop } from "../../format";

export function DoneStep({ appointment, barber }: { appointment: AppointmentResponse; barber: CatalogBarber }) {
  const min = minutesOf(appointment.start);
  const firstName = appointment.clientName.split(" ")[0];
  const wa = whatsappLink(`Hola, tengo la cita ${appointment.id} y quiero moverla o cancelarla`);

  return (
    <div className="flex min-h-dvh flex-col">
      <TopBar />
      <main className="flex flex-1 flex-col items-center justify-center gap-5 px-5 text-center">
        <div className="done-check grid size-24 place-items-center rounded-full bg-accent text-5xl text-on-accent shadow-[var(--shadow-accent)]" aria-hidden="true">
          ✓
        </div>
        <h1 className="font-heading text-3xl leading-[1.05] uppercase">
          ¡Listo,
          <br />
          {firstName}!
        </h1>
        <p className="text-muted">Tu cita quedó agendada. Te enviamos el resumen por WhatsApp.</p>

        <div className="flex w-full items-center gap-3 rounded-[var(--radius-md)] border border-l-4 border-border border-l-accent bg-surface p-4 text-left">
          <div className="grid size-11 shrink-0 place-items-center rounded-[var(--radius-sm)] bg-surface-raised font-heading text-lg text-accent">
            {barber.name[0]}
          </div>
          <div>
            <p className="font-heading text-xl leading-none">
              {clockLabel(min)} <span className="text-sm text-accent">{min < 12 * 60 ? "a. m." : "p. m."}</span>
            </p>
            <p className="mt-1 text-sm text-muted first-letter:uppercase">
              {longDateLabel(appointment.start.slice(0, 10))} · {appointment.service} con {appointment.barber} · {cop(appointment.priceCOP)}
            </p>
          </div>
        </div>
        <p className="text-xs text-muted">Código de tu cita: {appointment.id}</p>
      </main>
      {wa && (
        <div className="px-5 pb-6 text-center">
          <a href={wa} className="text-sm font-semibold text-accent">
            ¿Necesitas moverla? Escríbenos por WhatsApp
          </a>
        </div>
      )}
    </div>
  );
}
