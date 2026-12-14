// Marcador para los pasos que aún no existen (B4–B6). Muestra lo elegido para comprobar el estado.

import { TopBar } from "../../components/TopBar";
import type { WizardState } from "../state";

export function ComingSoonStep({ state, task, onBack }: { state: WizardState; task: string; onBack: () => void }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <TopBar />
      <main className="flex flex-1 flex-col gap-4 px-5">
        <p className="text-xs font-bold tracking-[0.12em] text-muted uppercase">Próximamente · {task}</p>
        <pre className="overflow-auto rounded-[var(--radius-md)] border border-border bg-surface p-4 text-sm">{JSON.stringify(state, null, 2)}</pre>
        <button type="button" onClick={onBack} className="self-start text-sm font-semibold text-accent">
          ← Volver
        </button>
      </main>
    </div>
  );
}
