// Paso 4: revisa tu cita. Resumen grande (como la referencia) y el botón que reserva de verdad.
// Cada dato tiene su "Cambiar": se puede corregir cualquier cosa sin empezar de nuevo.

import type { CatalogBarber, CatalogService } from "@contract";
import { useSlots } from "../../api/hooks";
import { useShop } from "../../shop";
import { BarberPhoto } from "../../components/BarberPhoto";
import { PrimaryButton } from "../../components/PrimaryButton";
import { StepLayout } from "../../components/StepLayout";
import { whatsappLink } from "../../config";
import { clockLabel, longDateLabel, minutesOf, weekdayOf } from "../../dates";
import { cop, duration } from "../../format";
import { OfferPrice } from "../OfferPrice";
import type { ReactNode } from "react";

export function ReviewStep({
  barber,
  service,
  start,
  clientName,
  submitting,
  error,
  onConfirm,
  onChangeBarber,
  onChangeService,
  onChangeTime,
}: {
  barber: CatalogBarber;
  service: CatalogService;
  start: string;
  clientName: string | null;
  submitting: boolean;
  error?: string;
  onConfirm: () => void;
  onChangeBarber: () => void;
  onChangeService: () => void;
  onChangeTime: () => void;
}) {
  const min = minutesOf(start);
  // ¿La hora sigue libre con ESTE barbero y ESTE servicio? (pudo cambiar con "Cambiar", o alguien la tomó)
  const slots = useSlots({ shop: useShop()?.slug, barberId: barber.id, serviceId: service.id, date: start.slice(0, 10) });
  const unavailable = !!slots.data && !slots.data.slots.some((s) => minutesOf(s) === min);
  const date = start.slice(0, 10);
  const worksThatDay = barber.workDays.includes(weekdayOf(date));
  const dayName = longDateLabel(date).split(",")[0]; // "martes"
  const wa = whatsappLink("Hola, quiero mover o cancelar mi cita");

  const offer = slots.data?.offers?.find((o) => o.start === start);
  const rows: { label: string; value: ReactNode; onChange?: () => void; changeLabel?: string }[] = [
    { label: "Día", value: longDateLabel(start.slice(0, 10)), onChange: onChangeTime, changeLabel: "Cambiar día u hora" },
    { label: "Servicio", value: `${service.name} · ${duration(service.durationMin)}`, onChange: onChangeService, changeLabel: "Cambiar servicio" },
    { label: "Precio", value: offer ? <OfferPrice offer={offer} /> : cop(service.priceCOP) },
    ...(clientName ? [{ label: "A nombre de", value: clientName }] : []),
  ];

  return (
    <StepLayout
      step={4}
      footer={
        <div className="flex flex-col gap-3">
          {unavailable && (
            <div role="alert" className="flex flex-col gap-2 rounded-[var(--radius-sm)] border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
              <p>
                {worksThatDay ? (
                  <>
                    A las {clockLabel(min)} {min < 12 * 60 ? "a. m." : "p. m."} no hay espacio para {service.name.toLowerCase()} con {barber.name}
                    {service.durationMin > 30 ? ` (dura ${duration(service.durationMin)})` : ""}.
                  </>
                ) : (
                  <>
                    {barber.name} no atiende los {dayName}.
                  </>
                )}
              </p>
              <button type="button" onClick={onChangeTime} className="self-start font-semibold underline">
                Elegir otra hora
              </button>
            </div>
          )}
          {error && (
            <p role="alert" className="rounded-[var(--radius-sm)] border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
              {error}
            </p>
          )}
          <PrimaryButton loading={submitting} disabled={unavailable} onClick={onConfirm}>
            {submitting ? "Reservando…" : "¡Confirmar cita!"}
          </PrimaryButton>
          <p className="text-center text-xs text-muted">
            Al confirmar aceptas la{" "}
            <a
              href="/privacidad.html"
              target="_blank"
              rel="noopener noreferrer"
              className="font-semibold text-accent underline underline-offset-2 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-text"
            >
              política de privacidad
            </a>
            .
          </p>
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
            <button
              type="button"
              onClick={onChangeBarber}
              aria-label="Cambiar barbero"
              className="mt-2 rounded-full bg-bg/30 px-3 py-1 text-xs font-semibold backdrop-blur-sm focus-visible:outline-3 focus-visible:outline-text"
            >
              Cambiar
            </button>
          </div>
          <BarberPhoto src={barber.photoUrl} alt={`Foto de ${barber.name}`} className="absolute right-2 bottom-0 h-40 w-32 rounded-t-[64px]" />
        </div>

        <div className="flex flex-col gap-4 p-4">
          <div className="flex items-end justify-between gap-2">
            <p className="font-heading leading-none whitespace-nowrap">
              <span className="text-[length:var(--text-hero)]">{clockLabel(min)}</span>{" "}
              <span className="text-xl text-accent">{min < 12 * 60 ? "a. m." : "p. m."}</span>
            </p>
            <button type="button" onClick={onChangeTime} aria-label="Cambiar hora" className="pb-2 text-sm font-semibold text-accent">
              Cambiar
            </button>
          </div>
          <dl className="flex flex-col divide-y divide-border text-sm">
            {rows.map((r) => (
              <div key={r.label} className="flex items-center justify-between gap-3 py-2">
                <dt className="text-muted">{r.label}</dt>
                <dd className="flex items-center gap-3 text-right font-semibold">
                  <span className="first-letter:uppercase">{r.value}</span>
                  {r.onChange && (
                    <button type="button" onClick={r.onChange} aria-label={r.changeLabel} className="text-xs font-semibold text-accent">
                      Cambiar
                    </button>
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </article>
    </StepLayout>
  );
}
