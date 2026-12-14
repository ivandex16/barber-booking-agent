// Esqueleto común de los pasos 2–4: barra superior, progreso, contenido y botón abajo (zona del pulgar).

import type { ReactNode } from "react";
import { TOTAL_STEPS } from "../wizard/state";
import { TopBar } from "./TopBar";

// Sin botón "← Atrás": cada paso tiene "Cambiar" para lo ya elegido, y el atrás del celular
// vuelve al paso anterior (useStepHistory). Dos formas de hacer lo mismo en pantalla sobraban.
export function StepLayout({ step, children, footer }: { step: number; children: ReactNode; footer: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <TopBar />
      <div className="flex flex-col gap-2 px-5" aria-label={`Paso ${step} de ${TOTAL_STEPS}`}>
        <span className="text-xs font-bold tracking-[0.12em] text-muted uppercase">
          Paso {step}/{TOTAL_STEPS}
        </span>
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
