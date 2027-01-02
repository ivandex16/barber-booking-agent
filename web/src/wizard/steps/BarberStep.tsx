// Paso 1. Se cambia de barbero con las miniaturas, deslizando la foto o con las flechas.
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { CatalogBarber, PhotoFrameId } from "@contract";
import { BarberAvatar } from "../../components/BarberAvatar";
import { BarberPhoto } from "../../components/BarberPhoto";
import { PrimaryButton } from "../../components/PrimaryButton";
import { TopBar } from "../../components/TopBar";
import { whatsappLink } from "../../config";
import "./barber-frames.css";

const SWIPE_MIN_PX = 50;

export function BarberStep({
  barbers,
  photoFrame,
  initialBarberId,
  editing = false,
  onChoose,
}: {
  barbers: CatalogBarber[];
  photoFrame: PhotoFrameId;
  initialBarberId?: string;
  /** Vino de "Cambiar" en el resumen: el botón dice "Elegir a …" y vuelve al resumen. */
  editing?: boolean;
  onChoose: (barberId: string) => void;
}) {
  const [index, setIndex] = useState(() => Math.max(0, barbers.findIndex((b) => b.id === initialBarberId)));
  const [previous, setPrevious] = useState<CatalogBarber>();
  const startX = useRef<number | null>(null);
  const selected = useRef<HTMLButtonElement>(null);
  const barber = barbers[index]!;
  const scrollable = barbers.length >= 5;
  const wa = whatsappLink("Hola, necesito ayuda para reservar");

  useEffect(() => {
    if (!scrollable) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    selected.current?.scrollIntoView({ inline: "center", block: "nearest", behavior: reduced ? "instant" : "smooth" });
  }, [index, scrollable]);

  function select(next: number) {
    if (next === index) return;
    setPrevious(barber);
    setIndex(next);
  }

  const go = (delta: number) => select((index + delta + barbers.length) % barbers.length);
  const onPointerDown = (e: PointerEvent) => {
    startX.current = e.clientX;
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerUp = (e: PointerEvent) => {
    if (startX.current === null) return;
    const dx = e.clientX - startX.current;
    startX.current = null;
    if (Math.abs(dx) >= SWIPE_MIN_PX) go(dx < 0 ? 1 : -1);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    go(e.key === "ArrowRight" ? 1 : -1);
    requestAnimationFrame(() => selected.current?.focus({ preventScroll: true }));
  };

  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden">
      <div className="absolute inset-x-0 top-0 h-[62%]" style={{ background: "var(--hero-gradient)" }} aria-hidden="true" />
      <TopBar overHero />

      <section
        className={`barber-stage frame-${photoFrame} relative flex-1 touch-pan-y select-none`}
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (startX.current = null)}
        aria-roledescription="carrusel"
        aria-label="Barberos"
      >
        {[previous, barber].map((b) => b && (
          <div
            key={b.id}
            className={`portrait-card ${b === previous ? "leaving" : "entering"}`}
            aria-hidden={b === previous}
            onAnimationEnd={(event) => {
              if (event.target === event.currentTarget && b === previous) setPrevious(undefined);
            }}
          >
            {photoFrame === "visor" && [1, 2, 3, 4].map((n) => <i key={n} className={`corner corner-${n}`} />)}
            <BarberPhoto src={b.photoUrl} alt={`Foto de ${b.name}`} className="portrait-photo absolute inset-0" />
            <h2 className="portrait-name font-heading uppercase">{b.name}</h2>
            {b.specialty && <p className="portrait-specialty">{b.specialty}</p>}
          </div>
        ))}
      </section>

      <div className="relative z-10 flex flex-col gap-3 px-5 pb-6">
        <div className="flex items-center justify-between gap-2">
          <h1 className="font-heading text-2xl leading-[0.95] uppercase">Elige tu barbero</h1>
          {scrollable && <span className="shrink-0 text-xs text-muted" aria-live="polite">{index + 1} de {barbers.length}</span>}
        </div>

        {barbers.length > 1 && (
          <div className={`barber-thumbs ${scrollable ? "scrollable" : "justify-around"}`} role="group" aria-label="Elegir barbero" onKeyDown={onKeyDown}>
            {barbers.map((b, i) => (
              <button
                key={b.id}
                ref={i === index ? selected : null}
                type="button"
                onClick={() => select(i)}
                aria-pressed={i === index}
                aria-label={`${i + 1}: ${b.name}`}
                className="flex shrink-0 flex-col items-center gap-2 text-xs text-muted focus-visible:outline-2 focus-visible:outline-text"
              >
                <BarberAvatar name={b.name} photoUrl={b.photoUrl} className="barber-thumb" />
                <span className="max-w-[var(--thumb-size)] truncate">{b.name}</span>
              </button>
            ))}
          </div>
        )}

        <PrimaryButton onClick={() => onChoose(barber.id)}>
          {editing ? "Elegir a " : "Agendar con "}
          <span className="inline-block max-w-full overflow-hidden align-bottom">
            <span key={barber.id} className="barber-button-name block [overflow-wrap:anywhere]">{barber.name}</span>
          </span>
        </PrimaryButton>
        {wa && (
          <a href={wa} className="text-center text-sm text-muted">
            Ayuda por WhatsApp
          </a>
        )}
      </div>
    </div>
  );
}
