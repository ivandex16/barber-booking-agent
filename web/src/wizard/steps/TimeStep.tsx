// Paso 3: ¿cuándo vienes? Tira de días y horas agrupadas en Mañana / Tarde.
//
// La API devuelve las horas LIBRES cada 10 min. La pantalla muestra una cuadrícula cada 30 min
// (como la referencia): las libres se pueden tocar y las ocupadas salen tachadas. Así el cliente
// entiende que el día no está vacío, solo lleno. Las horas que ya pasaron hoy no se muestran.

import { Tag } from "lucide-react";
import { OfferPrice } from "../OfferPrice";
import { useEffect, useState } from "react";
import type { CatalogBarber, CatalogResponse, CatalogService } from "@contract";
import { ApiError } from "../../api/client";
import { useSlots } from "../../api/hooks";
import { useShop } from "../../shop";
import { ChosenCard } from "../../components/ChosenCard";
import { PrimaryButton } from "../../components/PrimaryButton";
import { StepLayout } from "../../components/StepLayout";
import {
  addDays,
  bogotaDateTime,
  clockLabel,
  dayNumber,
  longDateLabel,
  minutesOf,
  monthLabel,
  nowMinutesInBogota,
  todayInBogota,
  toMinutes,
  weekdayLabel,
  weekdayOf,
} from "../../dates";
import { cop, duration } from "../../format";

const DAYS_SHOWN = 7;
const GRID_STEP_MIN = 30;
const AFTERNOON_FROM = 12 * 60;

export function TimeStep({
  barber,
  service,
  businessHours,
  initialDate,
  initialStart,
  notice,
  onChooseDate,
  onChooseTime,
  onBack,
  onChangeBarber,
  onChangeService,
}: {
  barber: CatalogBarber;
  service: CatalogService;
  businessHours: CatalogResponse["businessHours"];
  initialDate?: string;
  initialStart?: string;
  notice?: string;
  onChooseDate: (date: string) => void;
  onChooseTime: (start: string) => void;
  onBack?: () => void;
  onChangeBarber?: () => void;
  onChangeService?: () => void;
}) {
  const today = todayInBogota();
  const days = Array.from({ length: DAYS_SHOWN }, (_, i) => addDays(today, i));
  const isOpen = (date: string) => businessHours.days.includes(weekdayOf(date)) && barber.workDays.includes(weekdayOf(date));

  // Se conserva el día elegido antes si este barbero atiende ese día; si no, el primero disponible.
  const [date, setDate] = useState(() => (initialDate && days.includes(initialDate) && isOpen(initialDate) ? initialDate : days.find(isOpen)));
  // La hora elegida antes queda marcada solo si sigue en ese día y sigue libre (otro barbero o servicio
  // pueden no tenerla): así el cliente no tiene que volver a elegirla cuando cambia otra cosa.
  const [start, setStart] = useState(initialStart?.startsWith(date ?? "-") ? initialStart : undefined);
  const slots = useSlots({ shop: useShop()?.slug, barberId: barber.id, serviceId: service.id, date });
  useEffect(() => {
    if (start && slots.data && !slots.data.slots.some((s) => minutesOf(s) === minutesOf(start))) setStart(undefined);
  }, [slots.data, start]);

  const offer = slots.data?.offers?.find((o) => o.start === start);
  const pickDate = (d: string) => {
    setDate(d);
    setStart(undefined);
    onChooseDate(d);
  };

  return (
    <StepLayout
      step={onBack ? 1 : 3}
      total={onBack ? 2 : undefined}
      footer={
        <>
          {offer && (
            <p aria-live="polite" className="mb-2 rounded-[var(--radius-sm)] bg-surface px-3 py-2 text-center">
              <OfferPrice offer={offer} />
            </p>
          )}
          <PrimaryButton disabled={!start} onClick={() => start && onChooseTime(start)}>
            {start ? "Continuar" : "Elige una hora"}
          </PrimaryButton>
        </>
      }
    >
      <ChosenCard
        label={`${service.name} · ${duration(service.durationMin)} · ${cop(offer?.totalCOP ?? service.priceCOP)}`}
        title={barber.name}
        imageUrl={barber.photoUrl}
        initial={barber.name}
        actions={onBack ? [{ label: "Volver a mis citas", onClick: onBack }] : onChangeBarber && onChangeService ? [
          { label: "Cambiar barbero", onClick: onChangeBarber },
          { label: "Cambiar servicio", onClick: onChangeService },
        ] : []}
      />
      <h1 className="font-heading text-2xl leading-[0.95] uppercase">¿Cuándo vienes?</h1>
      {notice && (
        <p role="alert" className="rounded-[var(--radius-sm)] border border-danger/40 bg-danger/10 px-3 py-2 text-sm text-danger">
          {notice}
        </p>
      )}

      <section aria-label="Día">
        <p className="mb-2 text-xs font-bold tracking-[0.12em] text-muted uppercase">{monthLabel(date ?? today)}</p>
        <div className="grid grid-cols-7 gap-1.5" role="radiogroup" aria-label="Día">
          {days.map((d) => {
            const open = isOpen(d);
            const selected = d === date;
            return (
              <button
                key={d}
                type="button"
                role="radio"
                aria-checked={selected}
                aria-label={`${longDateLabel(d)}${open ? "" : ", cerrado"}`}
                disabled={!open}
                onClick={() => pickDate(d)}
                className={`rounded-[var(--radius-sm)] border py-2 text-center transition-colors focus-visible:outline-3 focus-visible:outline-text disabled:opacity-35 ${
                  selected ? "border-accent bg-accent text-on-accent" : "border-border bg-surface hover:bg-surface-raised"
                }`}
              >
                <span className={`block text-[10px] uppercase ${selected ? "" : "text-muted"}`}>{d === today ? "hoy" : weekdayLabel(d)}</span>
                <span className="block font-heading text-lg">{dayNumber(d)}</span>
              </button>
            );
          })}
        </div>
      </section>

      {!date ? (
        <p className="text-muted">{barber.name} no atiende en los próximos {DAYS_SHOWN} días.{onChangeBarber && " Elige otro barbero."}</p>
      ) : (
        <TimeGrid
          key={date /* reinicia la animación al cambiar de día */}
          date={date}
          isToday={date === today}
          serviceMin={service.durationMin}
          businessHours={businessHours}
          free={slots.data?.slots}
          discounted={new Set(slots.data?.offers?.map((o) => o.start))}
          loading={slots.isLoading}
          error={slots.error}
          onRetry={() => void slots.refetch()}
          selected={start}
          onSelect={setStart}
        />
      )}
    </StepLayout>
  );
}

function TimeGrid({
  date,
  isToday,
  serviceMin,
  businessHours,
  free,
  discounted,
  loading,
  error,
  onRetry,
  selected,
  onSelect,
}: {
  date: string;
  isToday: boolean;
  serviceMin: number;
  businessHours: CatalogResponse["businessHours"];
  free?: string[];
  discounted: Set<string>;
  loading: boolean;
  error: Error | null;
  onRetry: () => void;
  selected?: string;
  onSelect: (start: string) => void;
}) {
  if (error) {
    return (
      <div className="flex flex-col items-start gap-2">
        <p className="text-danger">{error instanceof ApiError && error.status < 500 ? error.message : "No pudimos cargar los horarios."}</p>
        <button type="button" onClick={onRetry} className="text-sm font-semibold text-accent">
          Reintentar
        </button>
      </div>
    );
  }

  // Cuadrícula de horas: desde la apertura, cada 30 min, mientras el servicio quepa antes del cierre.
  const open = toMinutes(businessHours.open);
  const close = toMinutes(businessHours.close);
  const nowMin = isToday ? nowMinutesInBogota() : -1;
  const grid: number[] = [];
  for (let m = open; m + serviceMin <= close; m += GRID_STEP_MIN) if (m > nowMin) grid.push(m);

  const freeSet = new Set((free ?? []).map(minutesOf));
  const groups = [
    { label: "Mañana", times: grid.filter((m) => m < AFTERNOON_FROM) },
    { label: "Tarde", times: grid.filter((m) => m >= AFTERNOON_FROM) },
  ].filter((g) => g.times.length > 0);

  if (!loading && freeSet.size === 0) {
    return <p className="text-muted">No quedan horas libres este día. Prueba con otro.</p>;
  }

  return (
    <div className="step-enter flex flex-col gap-4">
      {groups.map((g) => (
        <section key={g.label} aria-label={g.label}>
          <p className="mb-2 text-xs font-bold tracking-[0.12em] text-muted uppercase">{g.label}</p>
          <div className="grid grid-cols-3 gap-2">
            {g.times.map((m) => {
              if (loading) return <span key={m} className="h-12 animate-pulse rounded-[var(--radius-sm)] bg-surface" aria-hidden="true" />;
              const value = bogotaDateTime(date, m);
              const available = freeSet.has(m);
              const isSelected = value === selected;
              return (
                <button
                  key={m}
                  type="button"
                  disabled={!available}
                  aria-pressed={isSelected}
                  aria-label={`${clockLabel(m)} ${m < AFTERNOON_FROM ? "de la mañana" : "de la tarde"}${available ? "" : ", ocupada"}${discounted.has(value) ? ", con descuento" : ""}`}
                  onClick={() => onSelect(value)}
                  className={`relative h-12 rounded-[var(--radius-sm)] border font-semibold transition-colors focus-visible:outline-3 focus-visible:outline-text ${
                    isSelected
                      ? "border-accent bg-accent-soft shadow-[inset_0_0_0_1px_var(--accent)]"
                      : available
                        ? "border-border bg-surface hover:bg-surface-raised"
                        : "cursor-not-allowed border-transparent text-disabled line-through"
                  }`}
                >
                  {clockLabel(m)}
                  {discounted.has(value) && <Tag aria-hidden="true" className="absolute top-1 right-1 size-3 text-accent" />}
                </button>
              );
            })}
          </div>
        </section>
      ))}
    </div>
  );
}
