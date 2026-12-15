# Plan v2: reservas por WhatsApp + web de agendamiento (en paralelo)

Objetivo: el cliente escribe por WhatsApp, recibe un enlace, elige barbero, servicio y hora en una web con la marca de la barbería, confirma, y la reserva vuelve a su chat con un resumen y una tarjeta con imagen (como la demo "Barber Mafia" de TikTok).

Diferencia frente al video: además del botón, el cliente puede **escribir en lenguaje natural** ("con Carlos mañana a las 4") y responde el agente de Gemini que ya existe. Los dos caminos terminan en el mismo `booking.service.ts`.

> Versión 2 (13 dic 2026): actualizada con lo que ya está hecho en el repo (API Express, EXCLUDE, Docker, MCP).

---

## 1. Punto de partida (ya hecho, se reutiliza)

| Pieza | Dónde | Estado |
| --- | --- | --- |
| Reglas de negocio | `src/api/booking.service.ts` | ✅ |
| API REST Express 5 | `src/api/app.ts`, `routes.ts`, `http-errors.ts` | ✅ `/health`, `/barbers`, `/slots`, `/appointments`, `/appointments/:id/cancel` |
| Esquemas Zod compartidos | `src/api/schemas.ts` | ✅ (una sola fuente de verdad) |
| Anti-cruce en la base | `db/02-no-overlap.sql` (EXCLUDE) | ✅ |
| Docker (db + api) | `docker-compose.yml`, `Dockerfile` | ✅ |
| Agente Gemini | `src/agent/` | ✅ |
| Servidor MCP | `src/mcp/` | 🟡 cambios sin commit en `feat/mcp-server` |
| Tests | `tests/` (Jest + supertest) | ✅ |

**Antes de empezar:** terminar y hacer commit/merge de `feat/mcp-server` (hay 6 archivos modificados sin commit). Así todo lo nuevo sale de un `main` limpio.

## 2. ¿Se puede trabajar en paralelo? Sí, con un "contrato" primero

La clave es acordar **antes** qué datos se intercambian la web y el backend. Con ese contrato fijado:

- **Carril A (WhatsApp/backend)** construye el webhook, las sesiones y la confirmación.
- **Carril B (web visual)** construye el wizard contra datos **simulados (MSW)** con la forma exacta del contrato, sin esperar al backend.

Al final se quita el simulador y la web habla con la API real. Si el contrato se respetó, encaja a la primera.

```
Semana →        1                 2                    3                  4
Fase 0  [Contrato + datos visuales]
Carril A        [Sesiones+token] [Webhook+botones]   [Confirmación+tarjeta] [Agente en WA]
Carril B        [Diseño+maqueta] [Wizard 4 pasos]    [Animaciones+pulido]
Integración                                          [Web ↔ API real]       [E2E + deploy]
```

Con 10–20 h/semana, cada bloque ≈ 4–8 h. Si trabajas solo, alterna los carriles por días (lunes WhatsApp, martes web…): el contrato evita que uno bloquee al otro.

## 3. Fase 0 — Contrato (lo primero, ~1 día)

> **Estado (13 dic):** ✅ escrito en la rama `feat/whatsapp-contract`: `db/03-whatsapp.sql`, `src/api/contract.ts`, `src/api/catalog.service.ts`, `GET /catalog`, `tests/contract.test.ts`. Typecheck OK. Falta: correr `npm test` con Docker y hacer commit.

### 3.1 Cambios en la base: `db/03-whatsapp.sql` (solo agrega)

Versión final en el repo (incluye CHECKs: formato del token, `expires_at > created_at`, usada ⇔ tiene cita). El bloque de abajo es el boceto original.

```sql
ALTER TABLE barbers  ADD COLUMN photo_url TEXT, ADD COLUMN specialty TEXT;
ALTER TABLE services ADD COLUMN description TEXT, ADD COLUMN image_url TEXT;

CREATE TABLE booking_sessions (
  token        TEXT PRIMARY KEY,                 -- crypto.randomBytes(32) en base64url
  client_phone TEXT NOT NULL CHECK (client_phone ~ '^3\d{9}$'),
  client_name  TEXT,
  expires_at   TIMESTAMPTZ NOT NULL,             -- +30 min
  used_at      TIMESTAMPTZ,                      -- un solo uso
  appointment_id TEXT REFERENCES appointments(id),
  created_at   TIMESTAMPTZ DEFAULT NOW()
);

CREATE TABLE whatsapp_inbound (                  -- idempotencia: Meta reintenta webhooks
  wamid       TEXT PRIMARY KEY,
  from_phone  TEXT NOT NULL,
  received_at TIMESTAMPTZ DEFAULT NOW()
);

UPDATE barbers SET specialty = 'Fades y color', photo_url = '/img/barbers/carlos.webp' WHERE id = 'carlos';
-- ... resto de datos ficticios
```

### 3.2 Endpoints nuevos (el contrato)

| Método | Ruta | Respuesta | Carril |
| --- | --- | --- | --- |
| GET | `/catalog` | **nuevo** (✅): barberos con `specialty`, `photoUrl`; servicios con `description`, `imageUrl`; `businessHours`. `/barbers` no cambia (es lo que ve el agente) | A |
| GET | `/sessions/:token` | `{ clientName, expiresAt }` · 404 no existe · 410 vencido/usado | A |
| POST | `/sessions/:token/appointments` | `{ barberId, serviceId, start }` → 201 con la cita · 409 `CONFLICT` · 410 sesión | A |
| GET | `/slots` | ya existe | — |
| GET/POST | `/webhook/whatsapp` | verificación de Meta / mensajes entrantes | A |

El teléfono **nunca** viaja desde la web: sale de la sesión. El `POST /appointments` actual se queda para el agente, la CLI y el MCP.

Los esquemas Zod de estos endpoints van en `src/api/schemas.ts`; la web importa sus **tipos** de ahí (alias `@contract`), así un cambio rompe la compilación en los dos lados.

### 3.3 Ojo con un detalle actual

`BarberId` y `ServiceId` son `z.enum([...])` fijos en `schemas.ts`. Si agregas barberos por SQL (por ejemplo para la demo con 5 barberos), hay que actualizar el enum también. Para esta fase está bien; anótalo como deuda.

## 4. Carril A — WhatsApp y backend

| # | Tarea | Listo cuando |
| --- | --- | --- |
| A1 ✅ | `sessions.service.ts` (crear, leer, consumir token con `FOR UPDATE`), `GET /sessions/:token`, `POST /sessions/:token/appointments`, `scripts/new-session.ts` | Tests: token vencido → 410, usado → 410, reserva con token válido → 201 |
| A2 ✅ | `src/whatsapp/client.ts`: `sendText`, `sendButtons`, `sendCtaUrl`, `sendImage` con `fetch` a Graph API | Test con `fetch` simulado verifica el JSON que se envía |
| A3 ✅ | `src/whatsapp/webhook.ts`: verificación GET, firma `X-Hub-Signature-256`, responder 200 rápido, idempotencia por `wamid` | Test: firma inválida → 401, mismo `wamid` dos veces → se procesa una |
| A4 ✅ | Flujo: saludo → botones (Agendar / Ubicación / Ayuda) → `cta_url` con enlace + token | Desde tu WhatsApp llega el enlace |
| Sim ✅ | Simulador de WhatsApp en `/dev/whatsapp` (mientras Meta se destraba) | Flujo completo sin Meta |
| A5 ✅ | Al reservar desde la web: mensaje de confirmación en texto | Llega "Listo Andrés, tu reserva…" |
| A6 ✅ | Tarjeta de imagen (`satori` + `@resvg/resvg-js`) y envío como imagen | Llega la tarjeta "CITA AGENDADA" |
| A7 ✅ | Texto libre → agente Gemini; confirmar con botones Sí/No en vez de escribir "sí" | "con Carlos mañana a las 4" reserva desde WhatsApp |
| A8 ✅ | `whatsapp/phone.ts`: `573001234567` ⇄ `3001234567` | Test de tabla con casos válidos e inválidos |

## 5. Carril B — Web visual

| # | Tarea | Listo cuando |
| --- | --- | --- |
| B1 ✅ | Dirección de diseño (5 temas configurables, default "mafia"; vista previa en `web/theme-preview.html`): paleta (oscuro + naranja), tipografía condensada, componentes; escribir `web/DESIGN.md` | Una pantalla estática aprobada por ti |
| B2 ✅ | `web/` con Vite + React + TS + Tailwind; MSW con las respuestas del contrato | `npm run dev` muestra datos simulados |
| B3 ✅ | Splash con logo + Paso 1 "Elige tu barbero" (foto grande, nombre vertical, selector 1–N) | Se puede cambiar de barbero |
| B4 ✅ | Paso 2 "Elige tu servicio" (lista, precio, duración, expandir con foto, botón "Continuar · $precio") | |
| B5 ✅ | Paso 3 "¿Cuándo vienes?" (tira de días, horas mañana/tarde, ocupadas tachadas) | Usa `/slots` |
| B6 ✅ | Paso 4 "Revisa tu cita" + pantalla "¡Listo, Andrés!" | |
| B7 | Estados: cargando, sesión vencida, hora tomada (409 → volver al paso 3), sin horarios ese día | Cada estado se ve en MSW |
| B8 | Animaciones (transición entre pasos, check de éxito) y pulido móvil | Revisión en 375 px |

## 6. Integración y salida

| # | Tarea |
| --- | --- |
| I1 | Quitar MSW en `production`, `VITE_API_URL`, CORS en Express solo para el dominio de la web |
| I2 | Prueba de punta a punta real: WhatsApp → web → confirmación en el chat |
| I3 | Playwright: un test E2E del wizard contra la API en Docker |
| I4 🔧 | Deploy (preparado: `docs/DESPLIEGUE.md`, `render.yaml`, `web/vercel.json`, `npm run db:migrate`): API + webhook en Render (Docker), web en Vercel, Postgres en Neon |
| I5 | GitHub Actions: typecheck + tests en cada PR |
| I6 | README: GIF del flujo y sección "What broke first" con lo nuevo |

Después (no MVP): recordatorios con plantillas aprobadas, cancelar/mover desde el chat, panel para el barbero.

## 7. Tecnologías

### Ya en el proyecto
Node.js 22+, TypeScript, Express 5, Zod 4, PostgreSQL 18 (`pg`), Docker Compose, Gemini (`@google/genai`), MCP SDK, Jest + supertest, esbuild, tsx.

### Nuevas — backend / WhatsApp
| Tecnología | Para qué |
| --- | --- |
| **WhatsApp Business Cloud API** (Graph API, vía `fetch`, sin SDK) | Recibir y enviar mensajes, botones, `cta_url`, imágenes |
| `node:crypto` | Token de sesión y verificación HMAC de la firma |
| `satori` + `@resvg/resvg-js` | Tarjeta de confirmación (JSX → SVG → PNG) |
| `cors` | Permitir solo el dominio de la web |
| `cloudflared` (o ngrok) | HTTPS público para el webhook en local |

### Nuevas — web
| Tecnología | Para qué |
| --- | --- |
| **Vite + React + TypeScript** | La app del wizard |
| **Tailwind CSS** | Estilos rápidos y consistentes |
| **TanStack Query** | Llamadas a la API, caché, estados de carga y error |
| **Motion** (antes Framer Motion) | Transiciones entre pasos y animación de éxito |
| **MSW** | Simular la API mientras el carril A avanza |
| **Vitest + Testing Library** | Tests de componentes |
| **Playwright** | Test de punta a punta |
| Fuentes: una condensada para títulos (p. ej. Anton o Bebas Neue) + Inter | El look del video |

### Infra / despliegue
Render (API, Docker), Vercel (web), Neon (Postgres), GitHub Actions.

**Imágenes de barberos:** datos ficticios → fotos con licencia libre (Unsplash/Pexels) o generadas, nunca fotos de personas reales sin permiso.

## 8. Habilidades

### Las que ya tienes y se usan
- Node.js/Express y APIs REST → backend y webhook
- React → el wizard
- SQL/PostgreSQL y Docker → ya lo demostraste en este repo (EXCLUDE, compose)
- Zod, Jest/supertest, tool calling con Gemini → validación, tests, agente
- Despliegue en Vercel y Render → ya lo hiciste con TEMPLE

### Las que hay que reforzar (y dónde aparecen)
| Habilidad | Nivel hoy | Dónde la necesitas | Cómo cubrirla |
| --- | --- | --- | --- |
| Webhooks seguros (firma HMAC, idempotencia, reintentos) | Nueva | A3 | Docs de Meta "Webhooks" + los tests de A3 |
| WhatsApp Cloud API (mensajes interactivos, ventana de 24 h, plantillas) | Nueva | A2–A7 | Docs oficiales + número de prueba de Meta |
| Tailwind CSS | Básico | Todo B | Construir B3 con la doc abierta; es lo que más vas a usar |
| Diseño de UI móvil (jerarquía, espaciado, tipografía) | Bajo | B1, B8 | Copiar estructura del video, `DESIGN.md` antes de codificar |
| Animación en React (Motion) | Nueva | B8 | Solo dos animaciones: transición de paso y check |
| TanStack Query + MSW | Nueva | B2–B7 | Un día de práctica; patrón muy pedido en ofertas |
| Vitest / Playwright | Básico / Nueva | B, I3 | Un test por paso del wizard + un E2E |
| Generar imágenes en servidor (satori) | Nueva | A6 | Pequeña y aislada; se puede dejar al final |

Todas suman al perfil que buscas (Full Stack, y el rol de Forward Deployed AI Engineer): integración con un sistema externo real, seguridad de webhooks y frontend moderno con estados bien manejados.

### Skills de Claude útiles para este proyecto
| Skill | Cuándo |
| --- | --- |
| `website-design:web-design-system` | B1: definir colores, tipografía y componentes en `DESIGN.md` |
| `anthropic-skills:frontend-design` | B3–B6: que la UI no se vea genérica |
| `website-design:web-review` / `design:accessibility-review` | B8: revisar móvil, contraste, accesibilidad |
| `engineering:testing-strategy` | Fase 0: decidir qué se prueba en cada capa |
| `engineering:code-review` | Antes de cada merge |
| `engineering:deploy-checklist` | I4 |

**Lo que falta:** no hay una skill de WhatsApp Cloud API. Si te sirve, cuando el carril A esté funcionando podemos guardar el procedimiento (configurar Meta, túnel, webhook, firma, tipos de mensajes) como una skill propia para reutilizarla con otros negocios.

## 9. Configuración en Meta (una vez, antes de A4)

### Dónde está cada cosa en Meta (para no perderse)

| Sitio | Para qué |
|---|---|
| **developers.facebook.com** → *Mis apps* → **Filo barber** → *Casos de uso* → "Conectar en WhatsApp" → *Personalizar* → **Paso 1. Pruébalo** | Número de prueba, **Generar nuevo token** (dura 24 h), destinatarios de prueba, y más adelante el **webhook** |
| **business.facebook.com** → ⚙️ *Configuración* → *Cuentas* | **Cuentas de WhatsApp** (el número) y **Cuentas de mensajes** (plantillas y pago): aquí se asignan **personas** y permisos |

Atajo a "Pruébalo": https://developers.facebook.com/apps/1925734408591484/use_cases/customize/api-testing-v2/?business_id=615051029395110&use_case_enum=WHATSAPP_BUSINESS_MESSAGING

IDs (no son secretos): app `1925734408591484` · negocio `615051029395110` · número de prueba `1632058353314048` (+1 555-650-3353) · cuenta de WhatsApp `1318967543726334` · cuenta de mensajes `2034775957204042`.

Error visto: **(#10) Viewer cannot access the provided Paid Message Account** → al usuario le falta acceso a la cuenta de mensajes. Arreglo: *Cuentas de mensajes* → vincular el número (pestaña *WhatsApp accounts*) y *Asignar personas* → tu usuario → control total; luego generar token nuevo.


1. developers.facebook.com → crear app tipo **Business** → producto **WhatsApp**.
2. Usar el **número de prueba** de Meta (gratis; envía a hasta 5 números verificados, por ejemplo el tuyo).
3. Copiar `PHONE_NUMBER_ID` y el token temporal (24 h); luego crear un **System User token** permanente.
4. Webhook: URL del túnel + `WHATSAPP_VERIFY_TOKEN`; suscribirse a `messages`.

Variables nuevas en `.env.example`:

```
WHATSAPP_TOKEN=
WHATSAPP_PHONE_NUMBER_ID=
WHATSAPP_VERIFY_TOKEN=
WHATSAPP_APP_SECRET=
PUBLIC_WEB_URL=http://localhost:5173
```

## 10. Detalles que no se pueden olvidar

- Verificar la firma sobre el **body crudo** (`express.raw` solo en la ruta del webhook).
- Responder 200 rápido; si no, Meta reintenta y duplica.
- **Ventana de 24 h:** mensajes libres solo si el cliente escribió en las últimas 24 h; recordatorios necesitan plantilla aprobada.
- El token del enlace vence en 30 min y es de un solo uso; el teléfono nunca va en la URL.
- Las reglas siguen en `booking.service.ts` y en la base; ni la web ni el webhook deciden si una hora está libre.

## 11. Para la entrevista

- **Determinístico vs. no determinístico:** botones + web (determinístico) y texto libre con agente (no determinístico), ambos sobre las mismas reglas y la misma restricción EXCLUDE.
- **Integración real:** Meta Cloud API con firma, idempotencia y reintentos.
- **Concurrencia:** web y bot pidiendo la misma hora → la base rechaza el segundo y la web lo maneja (409 → elegir otra hora).
- **Trabajo por contrato:** frontend y backend en paralelo con MSW y tipos compartidos.
