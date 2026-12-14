// Selector de tema. Solo aparece en desarrollo (npm run dev), nunca en producción.
// Plegado es una pestaña pequeña arriba al centro (entre la marca y el menú) para no tapar nada.

import { useState } from "react";
import { applyTheme, THEMES, type ThemeId } from "../theme/themes";

export function ThemeSwitcher() {
  const [current, setCurrent] = useState(() => document.documentElement.dataset.theme as ThemeId);
  return (
    <details className="fixed top-0 left-1/2 z-50 -translate-x-1/2 rounded-b-[var(--radius-md)] border border-t-0 border-border bg-surface text-xs text-muted shadow-lg">
      <summary className="cursor-pointer list-none px-3 py-1 select-none" title="Cambiar tema (solo desarrollo)">
        🎨 tema
      </summary>
      <select
        aria-label="Tema"
        className="m-2 mt-0 rounded bg-surface-raised px-2 py-1 text-text outline-none"
        value={current}
        onChange={(e) => {
          const id = e.target.value as ThemeId;
          applyTheme(id, true);
          setCurrent(id);
        }}
      >
        {THEMES.map((t) => (
          <option key={t.id} value={t.id}>
            {t.label}
          </option>
        ))}
      </select>
    </details>
  );
}
