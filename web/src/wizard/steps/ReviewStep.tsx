// Paso 4: revisa tu cita. Resumen grande (como la referencia) y el botón que reserva de verdad.

import type { CatalogBarber, CatalogService } from "@contract";
import { BarberPhoto } from "../../components/BarberPhoto";
import { PrimaryButton } from "../../components/PrimaryButton";
import { StepLayout } from "../../components/StepLayout";
import { whatsappLink } from "../../config";
import { clockLabel, longDateLabel, minutesOf } from "../../dates";
import { cop, duration } from "../../format";

export function ReviewStep({
  barber,
  service,
  start,
  clientName,
  submitting,
  error,
  onConfirm,
  onChangeTime,
}: {
  barber: CatalogBarber;
  service: CatalogService;
  start: string;
  clientName: string | null;
  submitting: boolean;
  error?: string;
  onConfirm: () => void;
  onChangeTime: () => void;
}) {
  const min = minutesOf(start);
  const wa = whatsappLink("Hola, quiero mover o cancelar mi cita");

  const rows: [string, string][] = [
    ["Día", longDateLabel(start.slice(0, 10))],
    ["Servicio", `${service.name} · ${duration(service.durationMin)}`],
    ["Precio", cop(service.priceCOP)],
    ...(clientName ? ([["A nombre de", clientName]] as [string, string][]) : []),
  ];

  return (
    <StepLayout
      step={4}
      footer={
        <div className="flex flex-col gap-3">
          {error && (
            <p role="alert" className="rounded-[var(--radius-sm)] border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
              {error}
            </p>
          )}
          <PrimaryButton loading={submitting} onClick={onConfirm}>
            {submitting ? "Reservando…" : "¡Confirmar cita!"}
          </PrimaryButton>
          {wa && <p className="text-center text-xs text-muted">Si necesitas moverla, escríbenos por WhatsApp.</p>}
        </div>
      }
    >
      <h1 className="font-heading text-2xl leading-[0.95] uppercase">Revisa tu cita</h1>

      <article className="overflow-hidden rounded-[var(--radius-lg)] border border-border bg-surface shadow-[var(--shadow-card)]">
        {/* Cabecera con el degradado del tema y la foto del barbero */}
        <div className="relative h-44" style={{ background: "var(--hero-gradient)" }}>
          <div className="absolute top-4 left-4 text-on-hero">
            <p className="text-xs font-bold tracking-[0.12em] uppercase opacity-80">Tu barbero</p>
            <p className="font-heading text-3xl leading-none uppercase">{barber.name}</p>
          </div>
          <BarberPhoto src={barber.photoUrl} alt={`Foto de ${barber.name}`} className="absolute right-2 bottom-0 h-40 w-32 rounded-t-[64px]" />
        </div>

        <div className="flex flex-col gap-4 p-4">
          <p className="font-heading leading-none">
            <span className="text-[length:var(--text-hero)]">{clockLabel(min)}</span>{" "}
            <span className="text-xl text-accent">{min < 12 * 60 ? "a. m." : "p. m."}</span>
          </p>
          <dl className="flex flex-col divide-y divide-border text-sm">
            {rows.map(([k, v]) => (
              <div key={k} className="flex justify-between gap-4 py-2">
                <dt className="text-muted">{k}</dt>
                <dd className="text-right font-semibold first-letter:uppercase">{v}</dd>
              </div>
            ))}
          </dl>
          <button type="button" onClick={onChangeTime} className="self-start text-sm font-semibold text-accent">
            Cambiar día u hora
          </button>
        </div>
      </article>
    </StepLayout>
  );
}
