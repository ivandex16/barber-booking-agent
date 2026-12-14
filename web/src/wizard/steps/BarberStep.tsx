// Paso 1: elige tu barbero. Foto grande sobre el degradado, nombre vertical, selector 1…N.
// Se cambia de barbero tocando un número, deslizando el dedo sobre la foto o con las flechas del teclado.

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import type { CatalogBarber } from "@contract";
import { BarberPhoto } from "../../components/BarberPhoto";
import { PrimaryButton } from "../../components/PrimaryButton";
import { TopBar } from "../../components/TopBar";
import { whatsappLink } from "../../config";

const SWIPE_MIN_PX = 50;

export function BarberStep({
  barbers,
  initialBarberId,
  editing = false,
  onChoose,
}: {
  barbers: CatalogBarber[];
  initialBarberId?: string;
  /** Vino de "Cambiar" en el resumen: el botón dice "Elegir a …" y vuelve al resumen. */
  editing?: boolean;
  onChoose: (barberId: string) => void;
}) {
  const [index, setIndex] = useState(() => Math.max(0, barbers.findIndex((b) => b.id === initialBarberId)));
  const startX = useRef<number | null>(null);
  const barber = barbers[index]!;
  const wa = whatsappLink("Hola, necesito ayuda para reservar");

  const go = (delta: number) => setIndex((i) => (i + delta + barbers.length) % barbers.length);

  const onPointerDown = (e: PointerEvent) => (startX.current = e.clientX);
  const onPointerUp = (e: PointerEvent) => {
    if (startX.current === null) return;
    const dx = e.clientX - startX.current;
    startX.current = null;
    if (Math.abs(dx) >= SWIPE_MIN_PX) go(dx < 0 ? 1 : -1);
  };
  const onKeyDown = (e: KeyboardEvent) => {
    if (e.key === "ArrowRight") go(1);
    if (e.key === "ArrowLeft") go(-1);
  };

  return (
    <div className="relative flex min-h-dvh flex-col overflow-hidden">
      <div className="absolute inset-x-0 top-0 h-[62%]" style={{ background: "var(--hero-gradient)" }} aria-hidden="true" />
      <TopBar overHero />

      {/* Zona de la foto: se puede deslizar */}
      <section
        className="relative min-h-[380px] flex-1 touch-pan-y select-none"
        onPointerDown={onPointerDown}
        onPointerUp={onPointerUp}
        onPointerCancel={() => (startX.current = null)}
        aria-roledescription="carrusel"
        aria-label="Barberos"
      >
        <div key={barber.id} className="step-enter absolute inset-0">
          <BarberPhoto
            src={barber.photoUrl}
            alt={`Foto de ${barber.name}`}
            className="absolute top-4 bottom-0 left-1/2 w-[min(300px,75%)] -translate-x-1/2 rounded-t-[150px]"
          />
          <h2 className="absolute top-12 left-3 rotate-180 font-heading text-3xl leading-none text-on-hero uppercase [writing-mode:vertical-rl] [text-shadow:0_2px_12px_rgb(0_0_0/0.35)]">
            {barber.name}
          </h2>
          {barber.specialty && <p className="absolute bottom-10 left-20 rounded-full bg-bg/70 px-2 py-0.5 text-sm text-muted backdrop-blur-sm">{barber.specialty}</p>}
        </div>
      </section>

      <div className="relative z-10 flex flex-col gap-4 px-5 pb-6">
        <h1 className="font-heading text-2xl leading-[0.95] uppercase">Elige tu barbero</h1>

        <div className="flex items-baseline justify-between px-4" role="group" aria-label="Elegir barbero" onKeyDown={onKeyDown}>
          {barbers.map((b, i) => (
            <button
              key={b.id}
              type="button"
              onClick={() => setIndex(i)}
              aria-pressed={i === index}
              aria-label={`${i + 1}: ${b.name}`}
              className={`font-heading transition-all duration-200 focus-visible:outline-3 focus-visible:outline-text ${
                i === index ? "text-3xl text-accent" : "text-xl text-muted hover:text-text"
              }`}
            >
              {i + 1}
            </button>
          ))}
        </div>

        <PrimaryButton onClick={() => onChoose(barber.id)}>{editing ? `Elegir a ${barber.name}` : `Agendar con ${barber.name}`}</PrimaryButton>
        {wa && (
          <a href={wa} className="text-center text-sm text-muted">
            Ayuda por WhatsApp
          </a>
        )}
      </div>
    </div>
  );
}
