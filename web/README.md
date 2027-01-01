# Web de reservas

Wizard de 4 pasos (barbero → servicio → día y hora → confirmar) que se abre desde el enlace de WhatsApp.
Diseño y temas: [`DESIGN.md`](./DESIGN.md). Plan general: [`../PLAN-WHATSAPP.md`](../PLAN-WHATSAPP.md).

## Arrancar

```powershell
cd web
cp .env.example .env        # en PowerShell: Copy-Item .env.example .env
npm run dev                 # http://localhost:5173/?t=demo
```

- `VITE_USE_MOCKS=true` → datos simulados (MSW), no necesita la API.
- `VITE_USE_MOCKS=false` → usa la API real en `API_PROXY_TARGET` (por defecto `http://localhost:3001`).
  Crea un enlace real con `npx tsx --env-file-if-exists=.env scripts/new-session.ts 3001234567 "Mateo"` desde la raíz.

Tokens de prueba con MSW: `?t=demo` (válido), `?t=vencido`, `?t=usado`, cualquier otro (no existe).

Para «Mis citas», usa `GET /api/client-links/citas` (tres citas, una dentro del plazo), `/api/client-links/vencido` (410) o `/api/client-links/vacio` (sin citas). Son identificadores cortos solo para MSW. Los cambios con `POST …/appointments/:id/cancel` o `POST …/appointments/:id/move` con `{ start }` duran hasta recargar la página.
Al reservar a las **11:00** el simulador responde 409 (hora ocupada).

## Cómo está armado

| Pieza | Para qué |
| --- | --- |
| Vite + React + TypeScript | La app |
| Tailwind CSS 4 | Clases conectadas a los tokens de `src/theme/themes.css` (`bg-accent`, `text-muted`, `font-heading`…) |
| TanStack Query | Llamadas a la API con caché y estados (`src/api/hooks.ts`) |
| MSW | Simula la API en el navegador (`src/mocks/`) |
| `@contract` | Alias a `../src/api/contract.ts`: los mismos tipos que la API |

`zod` no se instala aquí: se usa el de la raíz del repo (el contrato lo importa desde allí). Por eso hace falta `npm install` también en la raíz.

## Calificaciones simuladas (R5)

Con MSW activo, prueba GET y POST en `/api/ratings/:token`. Usa `ok` para calificar una vez, `usado` para una cita ya calificada y `vencido` para un enlace caducado. Al recargar se reinicia la simulación. El perfil de Filo incluye `askRating` apagado al inicio. El dueño puede consultar `/api/panel/api/shops/filo/ratings?limit=3` y `/api/panel/api/shops/filo/ratings/summary?desde=AAAA-MM-DD&hasta=AAAA-MM-DD`.
