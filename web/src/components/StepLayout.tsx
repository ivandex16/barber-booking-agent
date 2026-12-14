// Esqueleto común de los pasos 2–4: barra superior, progreso, contenido y botón abajo (zona del pulgar).

import type { ReactNode } from "react";
import { TOTAL_STEPS } from "../wizard/state";
import { TopBar } from "./TopBar";

export function StepLayout({
  step,
  children,
  footer,
  onBack,
}: {
  step: number;
  children: ReactNode;
  footer: ReactNode;
  /** Volver al paso anterior. El Wizard usa history.back() para que el botón atrás del celular haga lo mismo. */
  onBack?: () => void;
}) {
  return (
    <div className="flex min-h-dvh flex-col">
      <TopBar />
      <div className="flex flex-col gap-2 px-5" aria-label={`Paso ${step} de ${TOTAL_STEPS}`}>
        <div className="flex items-center justify-between">
          {onBack ? (
            <button
              type="button"
              onClick={onBack}
              className="-ml-1 rounded px-1 text-sm font-semibold text-accent focus-visible:outline-3 focus-visible:outline-text"
            >
              ← Atrás
            </button>
          ) : (
            <span />
          )}
          <span className="text-xs font-bold tracking-[0.12em] text-muted uppercase">
            Paso {step}/{TOTAL_STEPS}
          </span>
        </div>
        <div className="h-1 overflow-hidden rounded-full bg-surface-raised" aria-hidden="true">
          <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${(step / TOTAL_STEPS) * 100}%` }} />
        </div>
      </div>
      <main className="step-enter flex flex-1 flex-col gap-4 px-5 pt-4 pb-4">{children}</main>
      {/* sticky: en pantallas bajas el botón sigue visible mientras se desplaza la lista */}
      <div className="sticky bottom-0 bg-gradient-to-t from-bg from-70% to-transparent px-5 pt-6 pb-6">{footer}</div>
    </div>
  );
}
