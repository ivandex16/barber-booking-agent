import { splitName, useShop } from "../shop";

/**
 * Barra superior con la marca. `overHero`: va sobre el degradado del paso 1 (usa --on-hero).
 * Sin menú: el flujo es de un solo camino y unos enlaces "Inicio / Reservas" que no llevan
 * a ningún lado confunden. "Mis reservas" llegará junto con cancelar/mover desde WhatsApp.
 */
export function TopBar({ overHero = false }: { overHero?: boolean }) {
  const [first, rest] = splitName(useShop()?.name);
  return (
    <header className={`relative z-10 flex items-center px-5 pt-5 pb-3 ${overHero ? "text-on-hero" : ""}`}>
      <span className="font-heading text-lg tracking-[0.02em] uppercase">
        {first} {rest && <span className={overHero ? "opacity-75" : "text-accent"}>{rest}</span>}
      </span>
    </header>
  );
}
