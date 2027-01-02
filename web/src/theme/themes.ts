// Lista de temas y cómo aplicarlos. Los colores viven en themes.css; aquí solo los nombres.
// Para elegir el tema de la barbería: cambia DEFAULT_THEME, o VITE_THEME en el .env de la web.

export const THEMES = [
  { id: "vino", label: "Vino" },
  { id: "bosque", label: "Bosque" },
  { id: "violeta", label: "Violeta" },
  { id: "rosa", label: "Rosa" },
  { id: "acero", label: "Acero" },
  { id: "oro", label: "Oro" },
  { id: "menta", label: "Menta" },
  { id: "electrico", label: "Eléctrico" },
  { id: "clasico", label: "Clásico (claro)" },
] as const;

export type ThemeId = (typeof THEMES)[number]["id"];

export const DEFAULT_THEME: ThemeId = "vino";

const STORAGE_KEY = "barberia-theme";

export function isThemeId(value: unknown): value is ThemeId {
  return THEMES.some((t) => t.id === value);
}

/**
 * Tema inicial, en este orden:
 *   1) ?theme=oro en la URL (para compartir una vista previa),
 *   2) el último elegido en el selector (solo en desarrollo),
 *   3) VITE_THEME del .env, 4) DEFAULT_THEME.
 */
export function initialTheme(): ThemeId {
  const fromUrl = new URLSearchParams(window.location.search).get("theme");
  if (isThemeId(fromUrl)) return fromUrl;
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (isThemeId(saved)) return saved;
  } catch {
    // localStorage puede no estar disponible (modo privado, webview de WhatsApp): se ignora.
  }
  const fromEnv = import.meta.env.VITE_THEME;
  return isThemeId(fromEnv) ? fromEnv : DEFAULT_THEME;
}

export function applyTheme(id: ThemeId, persist = false): void {
  document.documentElement.dataset.theme = id;
  if (!persist) return;
  try {
    window.localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // sin almacenamiento: el tema dura solo esta visita
  }
}
