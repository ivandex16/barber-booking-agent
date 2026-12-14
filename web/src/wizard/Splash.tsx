import { BRAND } from "../config";

/** Pantalla de entrada mientras cargan la sesión y el catálogo (como la animación del logo del video). */
export function Splash() {
  return (
    <div className="grid min-h-dvh place-items-center" style={{ background: "var(--hero-gradient)" }} role="status" aria-label="Cargando">
      <div className="splash-logo text-center text-on-hero">
        <p className="font-heading text-[length:var(--text-hero)] leading-[0.9] uppercase">{BRAND.name}</p>
        <p className="font-heading text-xl tracking-[0.2em] uppercase opacity-80">{BRAND.suffix}</p>
      </div>
    </div>
  );
}
