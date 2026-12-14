// Selector de tema flotante. Solo aparece en desarrollo (npm run dev), nunca en producción.
// Va arriba a la derecha, debajo del menú, para no tapar el botón principal.

import { useState } from "react";
import { applyTheme, THEMES, type ThemeId } from "../theme/themes";

export function ThemeSwitcher() {
  const [current, setCurrent] = useState(() => document.documentElement.dataset.theme as ThemeId);
  return (
    <label className="fixed top-16 right-3 z-50 flex items-center gap-2 rounded-full border border-border bg-surface px-3 py-1.5 text-xs text-muted shadow-lg">
      Tema
      <select
        className="bg-transparent text-text outline-none"
        value={current}
        onChange={(e) => {
          const id = e.target.value as ThemeId;
          applyTheme(id, true);
          setCurrent(id);
        }}
      >
        {THEMES.map((t) => (
          <option key={t.id} value={t.id} className="bg-surface">
            {t.label}
          </option>
        ))}
      </select>
    </label>
  );
}
