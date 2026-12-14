// B2: pantalla de comprobación. Demuestra que funcionan juntos Vite + React + Tailwind + temas
// + TanStack Query + MSW + el contrato. El wizard real (B3–B6) reemplaza este contenido.

import { useCatalog, useSession } from "./api/hooks";
import { ApiError } from "./api/client";
import { ThemeSwitcher } from "./dev/ThemeSwitcher";

const cop = new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });

export function App() {
  const token = new URLSearchParams(window.location.search).get("t");
  const session = useSession(token);
  const catalog = useCatalog();

  return (
    <div className="mx-auto flex min-h-dvh max-w-[var(--content-max)] flex-col gap-6 px-5 py-6">
      <header className="flex items-center justify-between">
        <span className="font-heading text-lg uppercase">
          Filo <span className="text-accent">Barber Club</span>
        </span>
        <span className="text-xs font-bold tracking-[0.12em] text-muted uppercase">B2 · comprobación</span>
      </header>

      <section className="rounded-[var(--radius-md)] border border-border bg-surface p-4">
        <p className="text-xs font-bold tracking-[0.12em] text-muted uppercase">Sesión</p>
        {!token && <p className="text-muted">Sin token. Prueba con <code>?t=demo</code>, <code>?t=vencido</code> o <code>?t=usado</code>.</p>}
        {session.isLoading && <p className="text-muted">Cargando…</p>}
        {session.data && <p className="font-heading text-3xl uppercase">¡Hola, {session.data.clientName ?? "bienvenido"}!</p>}
        {session.error && (
          <p className="text-danger">
            {session.error instanceof ApiError ? `${session.error.code}: ${session.error.message}` : "No se pudo conectar."}
          </p>
        )}
      </section>

      <section className="flex flex-col gap-3">
        <h1 className="font-heading text-2xl leading-[0.95] uppercase">Elige tu barbero</h1>
        {catalog.isLoading && <p className="text-muted">Cargando catálogo…</p>}
        {catalog.error && <p className="text-danger">No se pudo cargar el catálogo: {String(catalog.error.message)}</p>}
        {catalog.data?.barbers.map((b) => (
          <div key={b.id} className="flex items-center gap-3 rounded-[var(--radius-md)] border border-border bg-surface p-3">
            <div className="grid size-11 place-items-center rounded-[var(--radius-sm)] bg-surface-raised font-heading text-accent">
              {b.name[0]}
            </div>
            <div className="flex-1">
              <p className="font-heading text-lg uppercase">{b.name}</p>
              <p className="text-sm text-muted">{b.specialty}</p>
            </div>
          </div>
        ))}
      </section>

      <section className="flex flex-col gap-2">
        <h2 className="font-heading text-xl uppercase">Servicios</h2>
        {catalog.data?.services.map((s) => (
          <div key={s.id} className="flex items-baseline justify-between rounded-[var(--radius-md)] border border-border bg-surface px-4 py-3">
            <span className="font-heading text-lg uppercase">{s.name}</span>
            <span className="font-bold text-accent">{cop.format(s.priceCOP)}</span>
          </div>
        ))}
      </section>

      <button
        type="button"
        className="mt-auto flex w-full items-center justify-between rounded-[var(--radius-md)] bg-accent px-5 py-4 text-lg font-bold text-on-accent shadow-[var(--shadow-accent)] transition-colors hover:bg-accent-strong focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-text"
      >
        Agendar cita <span aria-hidden="true">→</span>
      </button>

      {import.meta.env.DEV && <ThemeSwitcher />}
    </div>
  );
}
