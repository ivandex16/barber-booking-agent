import { BRAND } from "../config";

/** Barra superior con la marca. `overHero`: va sobre el degradado del paso 1 (usa --on-hero). */
export function TopBar({ overHero = false, active = "reservas" }: { overHero?: boolean; active?: "inicio" | "reservas" }) {
  return (
    <header className={`relative z-10 flex items-center justify-between px-5 pt-5 pb-3 ${overHero ? "text-on-hero" : ""}`}>
      <span className="font-heading text-lg tracking-[0.02em] uppercase">
        {BRAND.name} <span className={overHero ? "opacity-75" : "text-accent"}>{BRAND.suffix}</span>
      </span>
      <nav className={`flex gap-4 text-sm ${overHero ? "text-on-hero/75" : "text-muted"}`} aria-label="Secciones">
        <span className={active === "inicio" ? (overHero ? "border-b-2 text-on-hero" : "border-b-2 text-text") : ""}>Inicio</span>
        <span className={active === "reservas" ? (overHero ? "border-b-2 text-on-hero" : "border-b-2 text-text") : ""}>Reservas</span>
      </nav>
    </header>
  );
}
