# Bitácora: WhatsApp + web de reservas

Registro de lo que se va construyendo según [`PLAN-WHATSAPP.md`](../PLAN-WHATSAPP.md).
Cada entrada dice **qué** se hizo, **por qué**, **dónde** quedó, **qué decisiones** se tomaron y **qué falló** en el camino.
Lo que hay que estudiar de cada entrada está en [`ESTUDIO.md`](./ESTUDIO.md).

## Estado general

| Fase / tarea | Estado | Rama |
| --- | --- | --- |
| Fase 0: contrato | ✅ mergeable | `feat/whatsapp-contract` |
| A1: sesiones con token | ✅ commit `3be530b` | `feat/booking-sessions` |
| A2: cliente de WhatsApp (+ A8: teléfonos) | ✅ commit `c5580a4` | `feat/whatsapp-client` |
| Cuenta de Meta | 🟡 app creada; número de prueba sin registrar (límite temporal de Meta) | — |
| A3: webhook seguro | ✅ tests OK con Postgres | `feat/whatsapp-webhook` |
| A4: bot (saludo, botones, enlace) | ✅ escrito, 10 tests | `feat/whatsapp-bot` |
| Simulador de WhatsApp, A5–A7 | ⏳ | — |
| B1: diseño y temas | ✅ commit `72d4854` | `feat/booking-sessions` |
| B2: proyecto web (Vite + Tailwind + Query + MSW) | ✅ commit `e4eddf7`, typecheck y `npm run dev` OK | `feat/booking-sessions` |
| B3: bienvenida + paso 1 (barbero) | ✅ commit `bd9e1c2` | `feat/booking-sessions` |
| B4: paso 2 (servicio) | ✅ | `feat/booking-sessions` |
| B5: paso 3 (día y hora) | ✅ | `feat/booking-sessions` |
| B6: paso 4 (revisar y reservar) + "¡Listo!" | ✅ probado de punta a punta con la API real | `feat/booking-sessions` |
| Imágenes con IA (barberos y servicios) | ✅ commit `2d21de9` | `feat/web-images` |
| B8 (parte 1): quitar menú decorativo, foto del barbero en "¡Listo!", cambiar opciones antes de confirmar, atrás del celular | ✅ escrito, probado | `feat/web-polish` |
| B7–B8 (resto): estados y animaciones | ⏳ | — |

---

## 2026-12-11 — Idea y análisis

- Se analizó cuadro por cuadro una demo de TikTok (@grills_ofi, "Barber Mafia"): el cliente escribe por WhatsApp → recibe botones → abre una web → elige barbero, servicio, día y hora → confirma → recibe en el chat un texto y una tarjeta con imagen.
- **Decisión:** construirlo sobre el proyecto existente (`barber-booking-agent`) y no en un repo nuevo. La API, las reglas de negocio y el agente ya existen; WhatsApp y la web son dos clientes más.
- **Decisión:** usar la **Meta WhatsApp Cloud API oficial** (gratis para pruebas con número de test).
- **Diferenciador frente al video:** además del botón, el cliente podrá escribir en lenguaje natural y responderá el agente de Gemini.

## 2026-12-13 — Plan v2: dos carriles en paralelo

- El repo ya tenía API Express, EXCLUDE contra cruces, Docker, MCP y CI. El plan se reescribió partiendo de ahí.
- **Decisión:** trabajar en dos carriles (A: WhatsApp/backend, B: web) con un **contrato** acordado primero. La web avanza con datos simulados (MSW) sin esperar al backend.

## 2026-12-13 — Fase 0: contrato

**Rama:** `feat/whatsapp-contract` · **Commit:** `3004267` · **Tests:** 74/74 ✅

**Qué se hizo**

| Archivo | Cambio |
| --- | --- |
| `db/03-whatsapp.sql` | Nuevo. Columnas visuales (`specialty`, `photo_url`, `description`, `image_url`), tabla `booking_sessions`, tabla `whatsapp_inbound`, datos ficticios |
| `src/api/contract.ts` | Nuevo. Esquemas Zod de lo que la web pide y recibe |
| `src/api/catalog.service.ts` | Nuevo. Arma la respuesta de `GET /catalog` |
| `src/api/db.ts` | Agregado: `listCatalogBarbers`, `listCatalogServices`. Cambiado: `resetDb()` también limpia las tablas nuevas |
| `src/api/routes.ts` | Agregado: `GET /catalog` |
| `tests/contract.test.ts` | Nuevo. Respuestas reales contra el contrato + restricciones SQL |

**Decisiones**

- **`GET /catalog` nuevo en vez de ampliar `/barbers`.** `/barbers` es lo mismo que ve el agente; meterle URLs de fotos gastaría tokens del modelo y rompería tests del agente y del MCP. Un endpoint por consumidor.
- **El teléfono nunca viaja desde la web.** `SessionBookingBody` solo acepta `barberId`, `serviceId`, `start`; Zod descarta cualquier otro campo.
- **Las reglas también en la base:** formato del token, `expires_at > created_at`, "usada ⇔ tiene cita". Si el código falla, Postgres igual rechaza datos inválidos.
- **Chequeo de tipos del contrato en compilación:** `tests/contract.test.ts` tiene una función que obliga a que `AppointmentView` quepa en `AppointmentResponse`. Si uno cambia sin el otro, `npm run typecheck` falla.

**Qué falló / se aprendió**

- `resetDb()` hacía `TRUNCATE appointments`. Con `booking_sessions` apuntando a `appointments` (llave foránea), ese TRUNCATE habría fallado y tumbado **todos** los tests. Se cambió a truncar las tres tablas juntas.
- Git mostraba 7 archivos "modificados" sin cambios reales: eran solo saltos de línea (CRLF de Windows vs LF). Pendiente: `.gitattributes` en un commit aparte.

## 2026-12-13 — A1: sesiones de reserva con token

**Rama:** `feat/booking-sessions` (sale de `feat/whatsapp-contract`) · **Commit:** `3be530b` · **Typecheck:** ✅

**Qué se hizo**

| Archivo | Cambio |
| --- | --- |
| `src/api/sessions.service.ts` | Nuevo. `crearSesion`, `leerSesion`, `reservarConSesion` |
| `src/api/routes.ts` | Agregado: `GET /sessions/:token`, `POST /sessions/:token/appointments` |
| `src/api/http-errors.ts` | Agregado: `SESSION_NOT_FOUND` → 404, `SESSION_EXPIRED` / `SESSION_USED` → 410 |
| `tests/sessions.test.ts` | Nuevo. Creación, lectura, reserva, reuso, hora ocupada, doble clic, vencida |
| `scripts/new-session.ts` | Nuevo. Crea un enlace de prueba sin WhatsApp |

**Decisiones**

- **Token de 32 bytes con `crypto.randomBytes`** en base64url (43 caracteres). No se puede adivinar ni recorrer.
- **Vence en 30 min y sirve una sola vez.**
- **Si la hora está ocupada (409), la sesión NO se gasta:** el cliente puede volver al paso 3 y elegir otra.
- **Doble clic → una sola cita:** `SELECT ... FOR UPDATE` bloquea la fila de la sesión dentro de una transacción; la segunda petición espera, ve `used_at` lleno y recibe 410.
- **`created_at` lo pone el código, no `NOW()`:** permite crear sesiones "del pasado" en las pruebas sin violar el CHECK `expires_at > created_at`.
- **Nombre del perfil de WhatsApp limpio:** se recortan espacios; si queda con menos de 2 letras se guarda `NULL` y la cita usa "Cliente WhatsApp".

**Qué falló / se aprendió**

- `relation "booking_sessions" does not exist` al correr el script: la base de **desarrollo** se creó antes de `03-whatsapp.sql`, y Docker solo ejecuta `db/*.sql` cuando el volumen está vacío. Solución: aplicar el archivo a mano o `docker compose down -v`. Los tests no fallan porque crean `barberia_test` desde cero cada vez.
- `/catalog` respondía 404 en `localhost:3001`: el contenedor `api` corría una **imagen vieja**. Docker no reconstruye solo; hace falta `docker compose up -d --build api`.
- ✅ Después de `--build`, `http://localhost:3001/catalog` responde con barberos y servicios con sus datos visuales.
- La API de Docker está en el puerto **3001** de tu PC (`API_PORT=3001` en `.env`), no en 3000.

**Cómo verificar**

```powershell
npm test
npx tsx --env-file-if-exists=.env scripts/new-session.ts 3001234567 "Andrés"
# abrir http://localhost:3001/sessions/<token>  → {"clientName":"Andrés", ...}
```

## 2026-12-13 — B1: diseño de la web con temas configurables

**Qué se hizo**

| Archivo | Cambio |
| --- | --- |
| `web/DESIGN.md` | Nuevo. Dirección, colores con su rol, tipografía, espaciado, componentes, guía de fotos con IA, cómo cambiar el tema |
| `web/src/theme/themes.css` | Nuevo. Tokens y 5 temas: `mafia` (default, como el video), `oro`, `menta`, `electrico`, `clasico` (claro) |
| `web/src/theme/themes.ts` | Nuevo. Lista de temas, tema inicial (`?theme=`, localStorage, `VITE_THEME`) y `applyTheme` |
| `web/theme-preview.html` | Nuevo. Vista previa de las 4 pantallas con selector de tema y panel "Personalizar" con contraste en vivo |

**Decisiones**

- **Temas con variables CSS y `data-theme`** en `<html>`: cambiar de tema no recarga ni reconstruye nada; los componentes solo usan roles (`var(--accent)`).
- **Default "mafia"** (azul noche + naranja), como pidió Ivan, con 4 alternativas para comparar.
- **Marca ficticia propia: "Filo Barber Club".** Se toma la estructura del video, no su nombre ni sus fotos.
- **Contraste verificado** en cada tema. El blanco sobre naranja da 3.1:1: solo sirve para texto grande en negrita, así que los botones van a 20 px bold y nunca hay texto pequeño sobre el acento.
- **Token `--on-hero`:** el texto del menú sobre el degradado del paso 1 tiene su propio color (en el tema claro el degradado arriba es oscuro).
- **Fotos de barberos con IA** (decisión de Ivan): un prompt base común para que las tres parezcan del mismo estudio; fondo liso oscuro para que combine con cualquier tema; 1080×1350 webp.

**Qué falló / se aprendió**

- En la primera captura, "BARBER CLUB" salía naranja sobre el degradado naranja (invisible) y en el tema claro el menú quedaba oscuro sobre oscuro. Se resolvió con `--on-hero`. Lección: revisar **cada** tema, no solo el default.
- "¡LISTO, ANDRÉS!" en dos líneas se montaba por las tildes con interlineado 0.95; se subió a 1.05.

**Cómo verificar:** doble clic en `web/theme-preview.html` (o `?theme=oro`).

## 2026-12-13 — B2: proyecto de la web

**Qué se hizo:** `web/` pasa a ser un proyecto propio (Vite + React + TypeScript) con Tailwind conectado a los temas, TanStack Query para las llamadas, MSW para simular la API y el contrato compartido. `App.tsx` es una pantalla de comprobación; el wizard real llega en B3–B6.

| Archivo | Para qué |
| --- | --- |
| `web/package.json`, `vite.config.ts`, `tsconfig.json`, `index.html` | Proyecto Vite; alias `@contract`; proxy `/api` → `localhost:3001` |
| `web/src/index.css` | Tailwind + `themes.css` + `@theme inline` (crea `bg-accent`, `text-muted`, `font-heading`…) |
| `web/src/api/client.ts` | `fetch` a `/api`, valida cada respuesta con el contrato, `ApiError` con el código |
| `web/src/api/hooks.ts` | `useCatalog`, `useSession`, `useSlots`, `useBookWithSession` |
| `web/src/mocks/*` | Datos simulados validados con el contrato; tokens `demo` / `vencido` / `usado`; 409 a las 11:00 |
| `web/src/dev/ThemeSwitcher.tsx` | Selector de tema flotante, solo en desarrollo |
| `web/README.md`, `web/.env.example` | Cómo arrancar |

**Decisiones**

- **Proxy de Vite (`/api` → API):** en desarrollo la web y la API parecen el mismo origen, así no hace falta configurar CORS todavía (eso va en I1).
- **Cada respuesta se valida con el contrato** en el cliente: si la API cambia de forma, el error aparece en un solo lugar y con un mensaje claro.
- **No reintentar errores 4xx:** un 410 (enlace vencido) no se arregla reintentando; un error de red o 5xx sí se reintenta una vez.
- **Tras un 409 se invalidan los horarios en caché:** si la hora se ocupó, la lista que tenía la web ya no es cierta.
- **`zod` no se instala en `web/`:** se usa el de la raíz (el contrato lo importa desde allí). Dos copias de Zod dan errores de tipos raros. Consecuencia para el deploy (I4): hay que instalar también la raíz.
- **Los tamaños `--text-*` de `themes.css` reemplazan la escala de Tailwind**, así `text-lg` = 20 px de DESIGN.md. Solo se usan los tamaños del diseño.
- **Las dependencias se instalan por nombre, sin versión fija** (no había red desde el entorno de Claude para consultar versiones): npm toma la última estable y la anota en `package.json`.

**Qué falló / se aprendió**

- `npm install` sin versión trajo **mayores nuevas**: Vite 8, TypeScript 7 (compilador nativo), MSW 3, Tailwind 4.3, TanStack Query 5.108. Dos errores de `typecheck`:
  - MSW 3 renombró `onUnhandledRequest` → `onUnhandledFrame` en `worker.start()`.
  - `retry: (failures, error: unknown)` hacía que TanStack Query **dedujera** `error: unknown` para toda la query; `catalog.error.message` no compilaba. Se tipó `error: Error`. Lección: en librerías genéricas, la firma de un callback puede cambiar el tipo del resultado.
- Ivan corrió `npm install` en la raíz antes de que `web/` tuviera `package.json`: no pasó nada malo (solo saltos de línea en `package-lock.json`), pero el install de la web va **dentro de `web/`**.

## 2026-12-13 — B3: bienvenida y paso 1 (elige tu barbero)

**Qué se hizo**

| Archivo | Para qué |
| --- | --- |
| `web/src/wizard/state.ts` | Estado del wizard con `useReducer`: paso actual y lo elegido. Cambiar de barbero borra día y hora; cambiar de servicio borra la hora |
| `web/src/wizard/Wizard.tsx` | Carga sesión y catálogo, decide qué pantalla mostrar |
| `web/src/wizard/Splash.tsx` | Bienvenida con el logo animado (mínimo 0,9 s para que no parpadee) |
| `web/src/wizard/SessionProblem.tsx` | Sin token, enlace vencido/usado/inválido, sin conexión (B7 lo pule) |
| `web/src/wizard/steps/BarberStep.tsx` | Foto grande, nombre vertical, especialidad, selector 1…N, deslizar con el dedo, flechas del teclado |
| `web/src/wizard/steps/ComingSoonStep.tsx` | Marcador temporal de los pasos 2–4 (muestra el estado) |
| `web/src/components/` | `TopBar`, `PrimaryButton` (con estado cargando), `BarberPhoto` (silueta si la foto no existe) |
| `web/src/config.ts` | Nombre de la barbería y número de WhatsApp (`VITE_WHATSAPP_NUMBER`) |
| `web/src/index.css` | Animaciones: entrada de paso, logo, silueta |

**Decisiones**

- **Sin librerías nuevas** (no había red para instalarlas): animaciones con CSS; Motion se evalúa en B8.
- **Fotos con respaldo:** si `/img/barbers/<id>.webp` no existe todavía, se ve la silueta. Cuando Ivan agregue las fotos con IA aparecen solas.
- **Enlaces a WhatsApp ocultos** si no hay número configurado, en vez de enlaces rotos.
- **Si MSW no arranca, la app no se queda en blanco:** avisa en consola y sigue con la API real.

**Probado** en el navegador de la app (375×812, temas mafia y oro), contra el catálogo real de la API en Docker y con la sesión simulada desde la consola: carga, tocar "2" → Carlos, deslizar → Luis, botón → paso 2 con `barberId: "luis"`.

**Qué falló / se aprendió**

- **Pantalla en blanco por `useEffect(() => window.scrollTo(...))`.** Sin llaves, la flecha devuelve lo que devuelve `scrollTo`, y en Chrome reciente es una promesa. React trata lo devuelto como función de limpieza → `destroy is not a function` → el componente se desmonta. Se corrigió con llaves. (Estudio, tema 16.)
- **El navegador integrado de la app no permite Service Workers**, así que MSW no arranca ahí. En Chrome sí. Por eso se agregó el `try/catch` en `main.tsx`.
- La foto con alto fijo dejaba un hueco grande antes del título; ahora la zona de la foto crece con la pantalla (`flex-1`).
- El selector de tema (solo desarrollo) tapaba el botón principal; se movió arriba a la derecha.

## 2026-12-13 — B4: paso 2 (elige tu servicio)

**Qué se hizo**

| Archivo | Para qué |
| --- | --- |
| `web/src/wizard/steps/ServiceStep.tsx` | Lista de servicios con precio y duración; el elegido se resalta y se expande con su foto; botón "Continuar · $25.000" deshabilitado hasta elegir |
| `web/src/components/StepLayout.tsx` | Esqueleto de los pasos 2–4: barra, "PASO n/4" con progreso, contenido y botón fijo abajo |
| `web/src/components/ChosenCard.tsx` | Tarjeta "Tu barbero · Carlos · Cambiar" (se reutiliza en pasos 3 y 4) |
| `web/src/format.ts` | `cop(25000)` → `$25.000`, `duration(90)` → `1 h 30 min` |
| `web/src/wizard/Wizard.tsx` | Paso "service" conectado; si falta el barbero, vuelve al paso 1 |
| `web/src/dev/ThemeSwitcher.tsx` | Ahora es una pestaña plegable arriba al centro: no tapa nada |

**Decisiones**

- **La selección es local hasta "Continuar":** tocar un servicio solo lo marca; el estado del wizard cambia al confirmar. Así volver atrás conserva lo elegido.
- **Accesible como grupo de opciones:** `role="radiogroup"` y cada fila `role="radio"` con `aria-checked`; un lector de pantalla dice "Corte, seleccionado, 2 de 3".
- **Animar la altura sin JavaScript:** la foto se expande con `grid-template-rows: 0fr → 1fr` (truco CSS moderno; antes había que medir la altura con JS).
- **Botón pegado abajo (`sticky`)** con un degradado detrás: en celulares bajos la lista se desplaza y el botón sigue a la vista.

**Probado** en el navegador de la app (375×812): elegir Carlos → paso 2 → botón deshabilitado → elegir Corte (se expande, botón "Continuar · $25.000") → Continuar (estado `{barberId: carlos, serviceId: corte}`) → Volver (Corte sigue elegido) → Cambiar (paso 1 con Carlos seleccionado).

**Qué falló / se aprendió**

- `Intl.NumberFormat("es-CO", { currency: "COP" })` devuelve `$ 25.000` con un espacio (en realidad un espacio "duro"). Se quita con `.replace(/\s/g, "")`.
- El selector de tema arriba a la derecha tapaba la barra de progreso de los pasos 2–4; se convirtió en pestaña plegable.

## 2026-12-13 — B5: paso 3 (¿cuándo vienes?)

**Qué se hizo**

| Archivo | Para qué |
| --- | --- |
| `web/src/dates.ts` | Fechas en Bogotá sin librerías: hoy, sumar días, día de la semana, etiquetas en español, minutos ↔ "10:30", instante con `-05:00` |
| `web/src/wizard/steps/TimeStep.tsx` | Tira de 7 días desde hoy y cuadrícula de horas (Mañana / Tarde) con libres, ocupadas tachadas, cargando, error y "sin horas" |
| `web/src/components/ChosenCard.tsx` | Prop `initial` para la letra del cuadrito |
| `web/src/wizard/Wizard.tsx` | Paso "time" conectado |

**Decisiones**

- **Cuadrícula cada 30 min** aunque la API dé horas libres cada 10 min. 60 botones serían ilegibles en un celular. Una hora se muestra libre si su inicio exacto (10:00, 10:30…) está libre.
- **Ocupadas tachadas, no ocultas:** el cliente entiende que el día está lleno, no vacío. Se tachan (no solo gris) para no depender del color.
- **Días cerrados deshabilitados:** los que la barbería no abre o el barbero no trabaja. Se elige solo el primer día disponible.
- **Las horas que ya pasaron hoy no se muestran.**
- **Fechas como texto `YYYY-MM-DD` y cálculos al mediodía UTC:** así la zona horaria del celular del cliente nunca mueve el día. Es el mismo bug "hoy era mañana después de las 7 p. m." que ya se resolvió en la API (README, *What broke first* #1).
- **Cambiar de día borra la hora elegida** (en el reductor y en el estado local).

**Probado** con los horarios **reales** de la API en Docker: domingo 13 (hoy) y lunes 14 cerrados, martes 15 elegido solo, horas de 9:00 a 6:30. Con horas ocupadas simuladas en la consola: 9:30, 10:00 y 3:00 tachadas; elegir miércoles 16 a las 11:00 → estado `{date: "2026-12-16", start: "2026-12-16T11:00:00-05:00"}` → volver conserva día y hora.

**Qué falló / se aprendió**

- El cuadrito de la tarjeta mostraba "3" (primera letra de "30 MIN"): la tarjeta adivinaba la inicial del título. Ahora recibe `initial`.

## 2026-12-13 — B6: revisa tu cita, reservar y "¡Listo!"

**Qué se hizo**

| Archivo | Para qué |
| --- | --- |
| `web/src/wizard/steps/ReviewStep.tsx` | Tarjeta grande: degradado con el barbero, hora en grande, día, servicio, precio, "a nombre de"; botón "¡Confirmar cita!" con estado "Reservando…" |
| `web/src/wizard/steps/DoneStep.tsx` | Check animado, "¡Listo, {nombre}!", tarjeta-ticket y código de la cita |
| `web/src/wizard/Wizard.tsx` | `confirm()`: valida el cuerpo con el contrato, llama `POST /sessions/:token/appointments` y decide según la respuesta |
| `web/src/wizard/state.ts` | Campo `notice` y acción `slotTaken` |
| `web/src/wizard/steps/TimeStep.tsx` | Muestra el aviso (`notice`) arriba |
| `web/src/index.css` | Animación del check con rebote |

**Qué pasa con cada respuesta al confirmar**

| Respuesta | Qué ve el cliente |
| --- | --- |
| 201 | "¡Listo, Andrés!" con la cita |
| 409 `CONFLICT` | Vuelve al paso 3, sin hora, con "Esa hora se acaba de ocupar"; los horarios se recargan solos (`hooks.ts` invalida la caché) y la sesión **no** se gasta (A1) |
| 404 / 410 | Pantalla de enlace no válido / vencido / usado |
| 422, 5xx, red | Mensaje en el mismo paso para reintentar |

**Decisiones**

- **El cuerpo se valida con `SessionBookingBody` antes de enviarlo.** El catálogo trae los ids como texto libre y el contrato solo acepta los conocidos (`z.enum`); TypeScript lo detectó. Validar es mejor que forzar el tipo con `as`.
- **Se muestra solo el primer nombre** en "¡Listo, Andrés!" (el perfil de WhatsApp puede traer nombre completo).
- **El código de la cita (A007) se muestra** para que el cliente pueda citarlo por WhatsApp.

**Probado** en el navegador de la app con las respuestas simuladas desde la consola: "Reservando…" con indicador → 409 vuelve al paso 3 con aviso → elegir otra hora → 201 "¡Listo, Andrés!" → y en otro intento 410 "Tu enlace venció". **Prueba de punta a punta (13 dic, 9:14 p. m.):** con `VITE_USE_MOCKS=false` y un token real de `scripts/new-session.ts`, Ivan reservó Corte + barba con Andrés el martes 15 a las 2:00 p. m. La API guardó la cita **A001** (2:00–2:50, teléfono y nombre tomados de la sesión) y `/slots` dejó de ofrecer 1:40–2:40. Primer flujo completo web → API → Postgres.

**Tropiezos de la prueba:** (1) `web/.env` seguía con `VITE_USE_MOCKS=true` y la primera "reserva" la respondió el simulador (que siempre dice A001): la base estaba vacía. Lección: verificar en la base, no en la pantalla. (2) Se abrió la web sin `?t=<token>` y salió "Enlace no válido"; el enlace hay que copiarlo completo.

**Qué falló / se aprendió**

- TypeScript rechazó enviar `barber.id` (string) donde el contrato espera `"carlos" | "andres" | "luis"`. Es la deuda de los `z.enum` fijos en `schemas.ts` apareciendo en el frontend.
- Claude dejó por error preparada en Git (`git rm --cached`) la eliminación de `ComingSoonStep.tsx`; se deshizo con `git reset HEAD -- <archivo>`. El archivo ya no se usa: Ivan lo borra con `git rm web/src/wizard/steps/ComingSoonStep.tsx`.

## 2026-12-13 — Imágenes de barberos y servicios (IA)

**Qué se hizo**

- Ivan generó 6 imágenes con ChatGPT usando prompts preparados por Claude (guardados en `web/design-assets/PROMPTS.md`): Carlos (fade platinado), Andrés (barba poblada), Luis (clásico con canas) y los servicios corte, barba y corte + barba. Personas ficticias.
- Claude las revisó (manos, ojos, ropa sin logos), las recortó (barberos 4:5 desde arriba; servicios 2:1 con la franja ajustada a cada foto) y las convirtió a WebP calidad 82: 54–83 KB cada una (límite: 200 KB).
- Quedaron en `web/public/img/barbers/` y `web/public/img/services/`. La web las muestra sin cambiar código (ya buscaba esas rutas y mostraba la silueta mientras no existían).

**Decisiones**

- **Originales fuera de `public/`:** los PNG (≈13 MB) se movieron a `web/design-assets/originales/` y se excluyeron en `.gitignore`. Todo lo de `public/` se publica con la web; los originales no deben viajar al celular del cliente.
- **Nombre vertical en `--on-hero` con sombra:** en el tema claro el nombre era oscuro sobre la foto oscura y no se leía. La especialidad va en una pastilla semitransparente.

**Probado** en el navegador de la app (375×812): los 3 barberos en el paso 1, miniatura en "Tu barbero", foto del corte al expandir el servicio, temas mafia y clásico. Para simular la sesión con la API real se cargó la app en un `iframe` y se reemplazó `fetch` antes de que arrancara.

## 2026-12-13 — B8 (parte 1): menú decorativo y claridad cliente / barbero

**Rama:** `feat/web-polish` (sale de `feat/web-images`). Desde aquí se trabaja **una rama por tarea**, como en la API.

**Qué detectó Ivan al probar**

1. En "¡Listo, Andrés!" no quedaba claro si Andrés era el cliente o el barbero. Era el **cliente** (nombre de la sesión), pero en las pruebas se usaba "Andrés", que también es un barbero.
2. "Inicio" y "Reservas" en la barra superior **nunca funcionaron**: eran texto decorativo copiado del diseño de referencia. Un enlace que no hace nada confunde.

**Qué se hizo**

| Archivo | Cambio |
| --- | --- |
| `web/src/components/TopBar.tsx` | Solo la marca; se quitó el menú |
| `web/src/components/BarberAvatar.tsx` | Nuevo. Foto pequeña del barbero con la inicial de respaldo |
| `web/src/components/ChosenCard.tsx` | Usa `BarberAvatar` (sin código repetido) |
| `web/src/wizard/steps/DoneStep.tsx` | Ticket con la foto del barbero y "Corte con **Luis**" destacado |
| `web/src/mocks/*`, `web/README.md`, `scripts/new-session.ts` | Cliente de prueba "Mateo" (ningún barbero se llama así) |

**Decisión:** quitar el menú en vez de hacerlo funcionar. "Mis reservas" necesita un endpoint nuevo (`GET /sessions/:token/appointments`) y encaja mejor junto con **cancelar/mover la cita desde WhatsApp**, para diseñarlo una sola vez.

**Probado** en el navegador de la app (tema oro): paso 1 sin menú; reserva con Luis → "¡Listo, Mateo!" con la foto de Luis en el ticket.

### Cambiar opciones antes de confirmar y botón atrás del celular

**Pedido de Ivan:** en las pantallas antes de confirmar debe poder cambiarse cualquier opción.

**Antes:** solo se podía cambiar una cosa por pantalla, y el botón atrás del celular **salía de la página** (el wizard no tocaba el historial del navegador).

| Archivo | Cambio |
| --- | --- |
| `web/src/wizard/useStepHistory.ts` | Nuevo. El historial del navegador sigue el **orden** de los pasos: avanzar = `pushState`; volver (Cambiar, ← Atrás, "esa hora se ocupó") = `history.go(-n)`; atrás/adelante del navegador = `popstate` → ir a ese paso si tiene sentido; en "¡Listo!" el atrás no hace nada |
| `web/src/wizard/state.ts` | `canShow(state, step)`: no se puede ir a un paso incompleto; `goTo` no sale de "done" y borra el aviso |
| `web/src/components/StepLayout.tsx` | "← Atrás" junto a "PASO n/4" |
| `web/src/wizard/steps/ReviewStep.tsx` | "Cambiar" en barbero, hora, día y servicio |
| `ServiceStep`, `TimeStep`, `Wizard` | Conectan "← Atrás" y los "Cambiar" |

**Qué se conserva al volver:** todo, salvo lo que deja de tener sentido. Cambiar de barbero borra día y hora (otros horarios) y conserva el servicio; cambiar de servicio borra la hora (otra duración) y conserva el día.

**Probado** con un recorrido automático en el navegador de la app (14 pasos): Cambiar servicio → Barba (hora borrada) → resumen; atrás del navegador ×3 (paso 3 con hora, paso 2, paso 1 con Luis); adelante; Cambiar barbero → Carlos (servicio conservado, hora borrada); ← Atrás; Confirmar; atrás tras reservar → se queda en "¡Listo!".

**Qué falló / se aprendió**

- Primera versión: cada cambio de paso hacía `pushState`. Tras "Cambiar servicio", el atrás del navegador volvía a "Revisa tu cita" (el navegador recuerda el orden de **visita**, no el de los pasos). Se cambió a `history.go(-n)` al retroceder. (Estudio, tema 20.)
- "10:30 a. m." se partía en dos líneas al agregar "Cambiar" al lado: `whitespace-nowrap`.

### Cambiar una opción sin repetir las demás

**Lo que notó Ivan:** al usar "Cambiar servicio" tenía que volver a elegir la hora, aunque solo quería cambiar el servicio.

**Por qué pasaba:** el reductor borraba la hora al cambiar de servicio (y día y hora al cambiar de barbero) "por si acaso" ya no cabían.

**Ahora:**

- **Nunca se borran día ni hora al cambiar barbero o servicio.** La validez se comprueba con la API, que es la que sabe:
  - el **resumen** pide `/slots` para la combinación actual; si la hora ya no está libre muestra el motivo ("Luis no atiende los martes" o "A las 1:30 p. m. no hay espacio para corte + barba con Andrés (dura 50 min)"), un botón "Elegir otra hora" y **deshabilita Confirmar**;
  - el **paso 3** deja marcada la hora traída solo si sigue libre, y conserva el día solo si el barbero atiende ese día.
- **"Cambiar" desde el resumen vuelve directo al resumen** al elegir (acción `edit` y bandera `returnToReview` en el reductor). Los botones lo dicen: "Elegir a Luis", "Guardar cambio · $15.000".
- El historial apila los pasos intermedios al saltar del 2 al 4, para que "atrás" desde el resumen siga llevando al paso 3.

**Probado con la API real** (la cita real A001 ocupa a Andrés el martes de 2:00 a 2:50): Andrés · Corte · 1:30 → Cambiar servicio → Barba: vuelve al resumen con 1:30 → Corte + barba: aviso "no hay espacio… dura 50 min" y Confirmar deshabilitado → atrás: paso 3 sin hora marcada → 1:00: resumen sin aviso → Cambiar barbero → Luis: "Luis no atiende los martes" → Elegir otra hora: paso 3 en el miércoles.

**Lección:** validar contra la fuente de verdad (la API) en vez de borrar datos "por si acaso" da mejor experiencia y es más correcto: el paso 3 y el resumen usan la misma consulta que el servidor usará al reservar.

### Sin botón "← Atrás" visible

**Decisión (Ivan + Claude):** con "Cambiar" en cada paso, el "← Atrás" de arriba sobraba: dos formas de hacer lo mismo en una pantalla pequeña, y la referencia no lo tiene. **Se mantiene el atrás del celular/navegador** (`useStepHistory`): es el gesto que la gente usa sin pensar y, sin él, saldría de la página y perdería lo elegido.

| Paso | Qué se puede cambiar ahí |
| --- | --- |
| 2. Servicio | Barbero |
| 3. Día y hora | Barbero o servicio (nuevo: antes solo servicio) |
| 4. Resumen | Barbero, servicio, día y hora |
| Todos | Atrás del celular = paso anterior |

- `ChosenCard` ahora recibe `actions` (uno o varios enlaces) en vez de un solo `onChange`.
- En el paso 3 la tarjeta muestra el detalle del servicio arriba (puede ocupar dos líneas) y el barbero abajo: con dos enlaces, "30 MIN · $25.000" se cortaba.

**Probado:** sin "← Atrás" en los pasos 2–4; paso 3 con "Cambiar barbero" y "Cambiar servicio"; cambiar de Carlos a Andrés conserva el servicio y el día; atrás ×2 y adelante ×2 del navegador van paso a paso; "Corte + barba · 50 min · $35.000" se lee completo.

## 2026-12-13 — A2: cliente de WhatsApp (y A8: teléfonos)

**Rama:** `feat/whatsapp-client` (sale de `feat/web-polish`).

**Antes de escribir:** se consultó la documentación oficial de Meta. La versión más reciente de la Graph API es **v27.0** (nov. 2026); el botón con enlace (`cta_url`) admite 20 caracteres en el botón, 60 en encabezado y pie, 1.024 en el cuerpo.

| Archivo | Para qué |
| --- | --- |
| `src/whatsapp/client.ts` | `createWhatsAppClient(config)`: `sendText`, `sendButtons` (hasta 3), `sendCtaUrl` (botón con enlace), `sendImage` (por URL o media id), `sendTemplate` |
| `src/whatsapp/phone.ts` | `toWhatsAppId("3001234567")` → `"573001234567"`, `fromWhatsAppId(...)`, `maskPhone(...)` (A8) |
| `tests/whatsapp.client.test.ts` | 33 pruebas con `fetch` falso: JSON exacto enviado, límites de Meta, reintentos, logs sin token ni número |
| `scripts/whatsapp-send.ts` | Prueba manual contra Meta: `plantilla`, `texto`, `botones`, `enlace` |
| `.env.example` | `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_API_VERSION`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, `PUBLIC_WEB_URL` |

**Decisiones**

- **Sin SDK:** `fetch` a la Graph API. Menos dependencias y se ve exactamente qué se envía.
- **Validar antes de enviar** con Zod (los límites de Meta): un botón de 21 caracteres falla en nuestro código con un mensaje claro, no como un 400 de Meta.
- **Reintentos solo cuando sirven:** red caída, timeout, 429 y 5xx (hasta 3 intentos, espera que se duplica). Un 400 (ej. código 131047, fuera de la ventana de 24 h) no se reintenta.
- **`fetch` inyectable:** las pruebas pasan uno falso; nunca se llama a Meta ni se necesita token.
- **Nada sensible en los logs:** ni el token ni el número completo (`57******4567`).
- **Versión configurable** (`WHATSAPP_API_VERSION`, por defecto v27.0): Meta retira versiones cada ~2 años.

**Qué falló / se aprendió**

- Los métodos lanzaban el error de validación de forma **síncrona** (el `parse` ocurría antes de devolver la promesa), así que `await cliente.enviar(...).catch(...)` no lo atrapaba. Ocho pruebas lo detectaron. Se hicieron `async`. (Estudio, tema 21.)
- Las pruebas de este archivo no necesitan Postgres; se pueden correr solas con `--globalSetup` vacío.

## 2026-12-13/14 — Cuenta de Meta: lo que pasó

Para que no se repita, y para contarlo en una entrevista ("integraciones reales tienen fricción").

1. **Registro de desarrollador** bloqueado al agregar el correo: *"no puedes realizar el cambio… dispositivo que no usas habitualmente"*. Causa: se hizo en **Safari**, y para Meta es otro dispositivo aunque la app de Facebook esté en el mismo iPhone. Se resolvió entrando por el camino de confianza.
2. **App "Filo barber"** creada con el caso de uso "Conectarte con los clientes a través de WhatsApp" y el portafolio "Ivan javier". Cuenta de WhatsApp de prueba: "Test Messaging Account". Número de prueba: +1 555 650 3353.
3. **Token sin acceso** (`whatsapp-check.ts`: código 100/33 al leer el número y la cuenta). Al generar el token se eligió "solo cuentas actuales" sin marcar la de prueba. Se quitó la integración en Facebook → Integraciones comerciales para que la ventana de permisos volviera a salir.
4. **"Se produjo un problema al registrar +1 (555) 650-3353"** y **"No se pudo enviar el código de verificación (#2655019)"**. En WhatsApp Manager la cuenta aparece **sin números**: el número de prueba nunca quedó registrado. No era el aviso de Términos (no había). Conclusión: **límite temporal de Meta sobre la cuenta/app nueva**. Se decidió no insistir (reintentar puede alargarlo) y volver a probar en 24–48 h.

**Herramienta nueva:** `scripts/whatsapp-check.ts` (no envía nada, no imprime el token): dice si el token es válido, sus permisos, si ve el número y qué números tiene la cuenta.

**Decisión:** seguir con A3 y un **simulador de WhatsApp** para no depender de Meta.

## 2026-12-14 — A3: webhook seguro

**Rama:** `feat/whatsapp-webhook`.

| Archivo | Para qué |
| --- | --- |
| `src/whatsapp/signature.ts` | `signPayload` y `isValidSignature`: HMAC-SHA256 con el App Secret, comparación en tiempo constante |
| `src/whatsapp/inbound.ts` | Esquema tolerante del webhook de Meta → `InboundMessage` (`text`, `button`, `unsupported`); `recordInbound` (idempotencia en `whatsapp_inbound`) |
| `src/whatsapp/webhook.ts` | `GET` verificación (challenge) y `POST` mensajes: firma → 401, responder 200 ya, procesar después, uno por uno, errores aislados |
| `src/api/app.ts` | `createApp({ whatsappWebhook })`: el webhook se monta **antes** de `express.json()` |
| `src/api/server.ts` | Monta el webhook solo si hay `WHATSAPP_VERIFY_TOKEN` y `WHATSAPP_APP_SECRET`; por ahora solo registra lo que llega (el bot es A4) |
| `tests/whatsapp.webhook.test.ts` | Verificación, firma (sin, falsa, body alterado), texto, botón, tipos no soportados, solo estados, duplicado (con Postgres), bot que falla, logs sin número |

**Decisiones**

- **Body crudo para la firma** (`express.raw` solo en esta ruta): si Express lo convierte a JSON y de vuelta a texto, cambian espacios u orden y la firma ya no coincide.
- **`timingSafeEqual`**: comparar firmas con `===` filtra información por el tiempo de respuesta.
- **200 aunque el JSON no se reconozca** (si la firma es válida): si no, Meta reintenta sin fin.
- **Idempotencia en la base** con `INSERT … ON CONFLICT DO NOTHING`: atómico incluso con dos POST simultáneos.
- **Sin configuración, la ruta no existe** (404): la API funciona igual sin WhatsApp.

**Verificado sin Postgres** con una copia temporal de la prueba (fuera del repo): challenge, 403, 401 sin firma, 200 firmado, mismo mensaje dos veces → procesado una vez, el resto de la API sigue leyendo JSON. **Faltan** los tests con Postgres (`npm test`).

## 2026-12-14 — A4: el bot

**Rama:** `feat/whatsapp-bot` (sale de `feat/whatsapp-webhook`).

| Archivo | Para qué |
| --- | --- |
| `src/whatsapp/bot.ts` | `createBot(deps)` → función que el webhook llama con cada mensaje |
| `tests/whatsapp.bot.test.ts` | 10 pruebas con cliente y sesión falsos (sin red ni base) |
| `src/api/server.ts` | El webhook ahora entrega los mensajes al bot, que responde con el cliente de A2 y crea sesiones con A1 |
| `.env.example` | `BARBERSHOP_NAME`, `BARBERSHOP_ADDRESS`, `BARBERSHOP_HOURS`, `BARBERSHOP_MAPS_URL` (opcionales) |

**Qué responde**

| Llega | Responde |
| --- | --- |
| Cualquier texto | "¡Hola, Mateo! 👋 Bienvenido a *Filo Barber Club*. ¿En qué te podemos ayudar?" + botones **Agendar cita · Ver ubicación · Necesito ayuda** |
| Botón "Agendar cita" | Crea la sesión (celular local + nombre del perfil) y manda el botón **Reservar cita** con `PUBLIC_WEB_URL/reservar?t=<token>` |
| Botón "Ver ubicación" | Dirección y horario (y enlace de mapa si hay `BARBERSHOP_MAPS_URL`) |
| Botón "Necesito ayuda" | Cómo hablar con una persona |
| Foto, audio, sticker… | "Por ahora solo entiendo texto y botones 🙂" + saludo |
| Botón desconocido | Saludo |
| Número de otro país | Aviso; no se crea sesión (las sesiones guardan el celular colombiano) |

**Decisiones**

- **El bot no sabe de HTTP ni de Meta:** recibe el mensaje ya interpretado y usa dependencias que se le pasan (`wa`, `createSession`). Se prueba con dobles, en milisegundos.
- **Primer nombre** en el saludo (el perfil puede traer nombre completo).
- **Datos de la barbería por variables de entorno** con valores ficticios por defecto: cambiar de barbería no exige tocar código.
- **Si crear la sesión falla, el error sube** y el webhook lo registra (A3); no se manda un enlace roto.
- Por ahora **todo texto recibe el saludo**; el texto libre irá al agente de Gemini en A7.

**Git:** los archivos de A3 quedaron preparados (`git add`) pero sin commit, y Claude creó `feat/whatsapp-bot` desde ahí antes de notarlo. Se volvió a `feat/whatsapp-webhook` para hacer el commit de A3 y luego mover `feat/whatsapp-bot` encima (ver comandos del chat).

---

## Simulador de WhatsApp (rama `feat/whatsapp-simulator`)

**Por qué:** la cuenta de Meta quedó con límites temporales (no deja registrar el número de prueba). En vez de esperar, se armó un simulador para probar el flujo completo sin Meta.

**Cómo funciona**

- `src/whatsapp/simulator.ts` tiene dos lados:
  - **Salida:** un `fetch` falso que se le pasa al cliente de WhatsApp. Lo que el bot "manda a Meta" se guarda en memoria y responde como Meta (`{ messages: [{ id }] }`).
  - **Entrada:** `POST /dev/whatsapp/send` arma un payload con la misma forma que manda Meta, **lo firma con el App Secret** y lo manda al webhook real (`/webhook/whatsapp`). O sea: firma, idempotencia, bot y sesiones se prueban de verdad.
- `src/whatsapp/simulator-page.ts`: el chat (HTML+JS sin dependencias) en `http://localhost:3000/dev/whatsapp`. Consulta `/messages` cada segundo, pinta burbujas, los botones se pueden tocar y "Reservar cita" abre la web.
- `src/whatsapp/setup.ts`: decide el modo al arrancar → **simulador** (`WHATSAPP_SIMULATOR=true` y no producción), **Meta** (variables `WHATSAPP_*`) o **apagado**. `server.ts` quedó corto.
- Sin `WHATSAPP_APP_SECRET`, el simulador inventa uno aleatorio en cada arranque.

**Decisiones**

- **Nunca en producción:** se exige `WHATSAPP_SIMULATOR=true` **y** `NODE_ENV !== "production"`. Cualquiera podría escribir "como" otro cliente si quedara expuesto.
- **Montado antes de `express.json()`** no hace falta (usa su propio `express.json`); el webhook sí sigue antes por el body crudo.
- **Mensajes en memoria**, no en Postgres: se pierden al reiniciar, y está bien (es herramienta de desarrollo). Botón "Limpiar" → `POST /reset`.
- En pruebas, `deliver` se inyecta para entrar con supertest a la misma app (sin abrir puerto).

**Navegador interno:** como en WhatsApp, el botón "Reservar cita" abre la web **encima del chat**, en un `<iframe>`, con una barra para cerrar (✕ o Esc), recargar o abrir en el navegador. Al cerrar se vuelve a la conversación. La web está en otro puerto (otro origen), así que la página del simulador no puede leer ni controlar lo que pasa dentro del iframe; solo la muestra.

**Fallos al probarlo**

- *"hola" y no pasaba nada:* el JS de la página vive dentro de un template literal de TypeScript. Ahí `\/` se convierte en `/`, así que la regex `/\/$/` llegó al navegador como `//$/`, que es **un comentario**, y todo el script dejó de funcionar. `tsc` no lo ve porque para él es solo texto. Arreglo: escribir `\\/`. La prueba de la página ahora compila el script con `new Function` para atrapar esto.
- *Express 5 y el puerto ocupado:* `app.listen(port, cb)` llama `cb(error)` también cuando falla. El log decía "API en http://localhost:3001" y el proceso terminaba. Ahora se revisa el error y se avisa que el puerto está ocupado.
- *Puertos:* el contenedor `api` usa el 3001 y otro programa tenía el 3000. Para desarrollar con el simulador se usó `$env:PORT=3002; npm run api` y `API_PROXY_TARGET=http://localhost:3002` en `web/.env`.

**Pruebas:** `tests/whatsapp.simulator.test.ts` (necesita Postgres): página, flujo completo hola → botones → enlace → sesión en BD → reserva 201, firma incorrecta → 401 sin respuesta del bot, foto → aviso, validación 400, filtro por celular y reset.

---

## A5 · Confirmación por WhatsApp al reservar (rama `feat/whatsapp-confirmation`)

**Qué hace:** cuando el cliente confirma en la web, la API guarda la cita, responde 201 y **después** manda al chat:

```
✅ ¡Listo, Mateo! Tu cita quedó agendada.
✂️ Corte con Carlos
📅 Martes 15 de diciembre
🕐 10:00 a. m. – 10:30 a. m.
💵 $25.000
📍 Filo Barber Club · Calle 30 # 8-15…
Código de tu cita: A001
```

**Archivos**

- `src/whatsapp/confirmation.ts`: arma el texto (`confirmationText`) y `createBookingNotifier`, que lo envía y **nunca lanza**.
- `src/api/routes.ts`: ahora es `createRouter({ onSessionBooked })` en vez de un `router` global, para poder inyectar el aviso. Solo la ruta con enlace (`/sessions/:token/appointments`) lo llama, y solo si la reserva salió bien.
- `src/api/app.ts`: `AppOptions` hereda `onSessionBooked`.
- `src/whatsapp/setup.ts`: el modo simulador y el modo Meta devuelven `onSessionBooked` usando el mismo cliente de WhatsApp que el bot.

**Decisiones**

- **Primero la respuesta, después WhatsApp.** El aviso corre cuando el 201 ya salió: la pantalla "¡Listo!" no espera a Meta.
- **Si WhatsApp falla, la cita sigue.** Ya está guardada en Postgres; el error va al log (con el celular enmascarado). Mostrar "error" al cliente sería mentirle.
- **Texto libre, no plantilla:** el cliente nos escribió hace menos de 30 min (lo que dura la sesión), así que estamos dentro de la ventana de 24 h.
- **Sin `Intl`** para fechas y precios: se arman a mano para no depender de los datos de idioma de Node (en Docker `node:alpine` pueden faltar).
- **Las reservas del agente (`POST /appointments`) no avisan:** el agente ya responde en su propia conversación.

**Límite conocido:** si la API se reinicia justo entre el 201 y el envío, el mensaje se pierde. Para algo serio se usaría una tabla "outbox" (ver ESTUDIO, tema 25). Para este proyecto se acepta.

**Pruebas:** `tests/whatsapp.confirmation.test.ts` (formatos, texto, notificador, y con Postgres: se avisa tras el 201, falla del aviso no tumba la reserva, 409 no avisa, reserva del agente no avisa). `tests/whatsapp.simulator.test.ts`: el flujo completo ahora termina con la confirmación en el chat.

---

## A6 · Tarjeta "CITA AGENDADA" en imagen (rama `feat/whatsapp-booking-card`)

**Qué hace:** la confirmación de A5 ahora llega como una **imagen** (como en el video) con el resumen de texto como pie de foto. Muestra: barbería, "CITA AGENDADA", nombre, hora grande, día, hasta qué hora, foto del barbero, servicio, barbero, duración, precio, dirección y código. Muestra en `docs/media/tarjeta-cita-agendada.png`.

**Cómo se genera (sin navegador)**

1. `src/whatsapp/card.ts` arma un árbol `{ type, props }` (lo mismo que produce JSX) con flexbox y los colores del tema "mafia".
2. **satori** lo convierte en SVG usando las fuentes de la web (Anton e Inter, en `assets/card/fonts/`, licencia OFL).
3. **@resvg/resvg-js** convierte el SVG en PNG de 1080×1350 (~190 KB, ~0,3 s; la primera vez ~2 s porque carga fuentes y el motor de layout).
4. El cliente de WhatsApp lo **sube a Meta** (`uploadMedia` → `POST /{phone-number-id}/media`, multipart) y lo manda con `sendImage({ mediaId, caption })`.

**Decisiones**

- **Subir el archivo en vez de mandar una URL:** con `link` Meta tendría que descargar la imagen desde una URL pública; `localhost` no sirve y obligaría a guardar y publicar imágenes. Subirla da un `mediaId` y listo.
- **Si la tarjeta falla (render, subida o envío), se manda el texto de A5.** La imagen es un extra; la confirmación nunca se pierde por ella.
- **Fotos en JPG en `assets/card/barbers/`:** satori/resvg no leen WebP de forma fiable. Se convirtieron desde `web/public/img/barbers/` a 540 px. Si un barbero no tiene foto, se muestra su inicial.
- **Fuentes `.woff` (no `.woff2`):** satori no lee WOFF2.
- **Interop ESM/CommonJS de satori:** según quién lo cargue (Node ESM, esbuild, Jest), el import por defecto llega como función o como `{ default }`. `card.ts` cubre los dos casos; sin eso, Jest fallaba con "satori is not a function".
- **Docker:** la imagen ahora copia `assets/` (`COPY assets ./assets`).
- **Simulador:** recibe la subida en `/media`, guarda el PNG en memoria y lo sirve en `/dev/whatsapp/media/:id`; el chat lo muestra como imagen.

**Fallos en el camino**

- Primera versión de la tarjeta: el contenido se salía por la derecha y por abajo. En satori el `padding` del contenedor raíz se suma al ancho; se resolvió con un contenedor interior de tamaño fijo.
- `ZodError` en Zod 4 no se comporta como un `Error` normal en `rejects.toThrow`; la validación de tamaño de la subida usa `RangeError`.

**Pruebas:** `tests/whatsapp.card.test.ts` (contenido de la tarjeta, foto con tilde, barbero sin foto, PNG real 1080×1350 < 1 MB), `tests/whatsapp.client.test.ts` (subida multipart, reintento, límites de tamaño), `tests/whatsapp.confirmation.test.ts` (imagen con pie de foto; si falla render, subida o envío → texto), `tests/whatsapp.simulator.test.ts` (la imagen llega al chat y se puede descargar).

---

## A7 · Texto libre por WhatsApp → agente de Gemini (rama `feat/whatsapp-agent`)

**Qué hace:** el cliente puede escribir "corte con Carlos el martes a las 10" y el agente (el mismo del CLI) consulta horarios y propone la cita. Para reservar o cancelar, WhatsApp muestra el resumen con botones **✅ Sí, confirmar / ❌ No**; solo con ✅ se ejecuta. Al reservar llega la tarjeta de A6.

**Qué va a dónde**

| Mensaje | Qué pasa |
|---|---|
| "hola", "buenas", "menú"… | Menú con botones (no gasta Gemini). Ahora sugiere "también puedes escribirme…" |
| Cualquier otro texto | Agente de Gemini (si hay `GEMINI_API_KEY`; si no, el menú como antes) |
| "hola" en medio de una conversación | Sigue con el agente |
| ✅ / ❌ (o escribir "sí" / "no") | Destraba la confirmación pendiente |
| Otro texto mientras espera ✅/❌ | Cuenta como "no" y se atiende lo nuevo |

**Archivos**

- `src/agent/agent.ts`: `BookingAgent` acepta `AgentOptions` (opcional, el CLI no cambia): `extraInstructions`, `guardArgs` (revisar/ajustar argumentos antes de confirmar y ejecutar) y `onToolResult`.
- `src/whatsapp/assistant.ts` (nuevo): una conversación por celular, en memoria, que vence tras 30 min. Botones Sí/No, cola por cliente, límites, reglas del celular.
- `src/whatsapp/bot.ts`: decide entre menú y agente.
- `src/whatsapp/setup.ts`: crea el asistente si hay `GEMINI_API_KEY` y `WHATSAPP_AGENT` no es `off`.

**Decisiones**

- **La confirmación "espera" un mensaje futuro.** En el CLI, `confirm()` espera lo que escribas. En WhatsApp, `confirm()` manda los botones y devuelve una promesa que se cumple cuando llega el ✅/❌ **en otro webhook** (o a los 10 min como "no"). El agente no cambió: sigue llamando `await confirm(...)`.
- **El webhook no se bloquea:** el bot deja el turno en la cola del cliente y vuelve. Si esperara, el mensaje del botón (que llega después) quedaría detrás del turno que lo está esperando: un bloqueo.
- **Reglas en código, no en el prompt.** El prompt dice "usa el celular 300…", pero un prompt se puede saltar ("reserva a nombre del 311…" o un texto malicioso). `guardArgs` impone el celular de quien escribe en `reservarCita` y `misCitas`, y en `cancelarCita` solo deja cancelar citas propias. Si la cita es de otro, responde "no la encontré", sin revelar que existe.
- **Costos:** "hola" no llama a Gemini; mensajes de más de 500 caracteres no llegan al agente; máximo 30 mensajes por conversación.
- **Formato:** Gemini escribe `**negrita**` (Markdown) y WhatsApp usa `*negrita*`: `toWhatsAppText` convierte.
- **Límite conocido:** las conversaciones viven en memoria. Si la API se reinicia, se olvidan, y con varias instancias cada una tendría las suyas. Para producción con varias instancias: Redis o Postgres.

**¿Y la página? (análisis con Ivan).** Con A7, en cuanto el cliente escribía algo más que un saludo, entraba al agente y **nunca se enteraba de que existe la página**. Peor: el botón "Escribir por WhatsApp" de la página vencida manda *"Hola, necesito un enlace nuevo para reservar"*, que iba al agente, y el agente no podía mandar enlaces. Conclusión: un cliente que no sabe que la página existe nunca la va a pedir; hay que **ofrecerla**. Cambios:

| Situación | Antes | Ahora |
|---|---|---|
| Primera respuesta del agente en una conversación | Solo texto | Texto **+ botón "Reservar cita"** ("¿Prefieres ver barberos, precios y horarios en pantalla?"). Una vez por conversación, y no si en ese turno se está confirmando o ya se reservó |
| Cliente duda, pregunta horarios en general o pide el enlace | El agente decía "escribe menú" | El agente usa la herramienta `enviarEnlaceReserva` y el sistema manda el botón **después** de su texto |
| Mensaje con "enlace", "link" o "liga" | Iba al agente | Enlace nuevo directo, **sin Gemini** (salvo que haya un ✅/❌ pendiente) |
| "hola" a mitad de una conversación | Seguía con el agente | Menú con botones (salvo ✅/❌ pendiente) |
| Límite de mensajes alcanzado | "Escribe menú…" | Manda el enlace |

Decisión clave: **la oferta automática la hace el código, no el modelo.** Si dependiera de que Gemini "se acuerde", a veces no pasaría. La herramienta queda para los casos en que hace falta criterio (el cliente duda). El agente ganó `extraTools` (herramientas propias de un canal, sin confirmación ni `guardArgs` porque no cambian reservas); el envío del enlace se sacó del bot a `createBookingLinkSender` para que lo usen el menú, los pedidos de enlace y el asistente.

**Nombre equivocado en la prueba de Ivan:** cambió el nombre del simulador a "ivan" y la reserva salió a nombre de "Mateo". La conversación del agente se guarda por celular 30 min y había empezado con "Mateo"; "Limpiar" solo borraba la pantalla. Arreglo: si cambia el nombre del perfil (y no hay ✅/❌ pendiente) la conversación empieza de nuevo, y "Limpiar" llama `assistant.reset()` (olvida todo; lo que el agente estuviera haciendo ya no se manda al chat).

**Primera prueba con Gemini real:** "¿qué horarios tiene Carlos el sábado para corte?" respondió bien… pero a los **1 min 42 s**, y mientras tanto el chat no mostraba nada (parecía que no respondía). Además, el "hola" que el cliente escribió mientras esperaba quedó en la cola detrás. Arreglo: si el agente tarda más de 4 s, el bot manda *"⏳ Un momento, lo estoy revisando…"* (no se manda si el agente está esperando ✅/❌). Cada respuesta registra su duración en el log (`[asistente] respuesta … en N ms`) para encontrar la causa de la demora (reintentos de Gemini o modelo de respaldo).

**Diagnóstico de la demora (log real):** cada llamada a `gemini-3.8-flash` tardó **33 s, 41 s y 28 s** con respuestas de 13–72 tokens; las herramientas (Postgres) tardaron **78 ms y 139 ms**. La demora es del modelo (lento o saturado), no del código. Medidas:
- **Catálogo en el prompt:** el primer paso solo servía para pedir `listarBarberosYServicios`. Ahora el asistente le pasa barberos y servicios (con ids, días, duración y precio) en las instrucciones del canal → **una llamada menos a Gemini** por conversación. Si cargar el catálogo falla, el agente sigue y usa la herramienta.
- `scripts/gemini-latency.ts`: mide cada modelo del `.env` **sin reintentos**, para ver si hay errores 429/503 escondidos por los reintentos del SDK y comparar el modelo principal con el de respaldo.

**Pruebas:** `tests/whatsapp.assistant.test.ts` (29, sin red ni base), `tests/whatsapp.bot.test.ts` (menú vs. agente), `tests/agent.test.ts` (opciones del agente), `tests/whatsapp.agent-e2e.test.ts` (simulador + Gemini falso + Postgres: ✅ reserva con el celular correcto aunque el modelo pida otro; ❌ no reserva; "hola" no llama a Gemini).

---

## Meta: primer mensaje real (15 dic 2026)

Tras los límites del 14 de diciembre, el número de prueba **+1 555-650-3353** ya aparecía en "Pruébalo". Pasos hasta el primer mensaje:

1. Token vencido (`190/463`, "session was invalidated"): el token temporal dura 24 h → generar uno nuevo.
2. Con el token nuevo, `whatsapp-check` dio ✅ (token, permisos `whatsapp_business_messaging` y `whatsapp_business_management`, y ve el número).
3. Pero todo envío (plantilla y texto) fallaba con **(#10) Viewer cannot access the provided Paid Message Account 1318967543726334**. Causa: Meta separó la **cuenta de WhatsApp** (el número) de la nueva **cuenta de mensajes** (plantillas y pago). Cada mensaje pasa por una cuenta de mensajes, aunque cueste $0, y el usuario no tenía acceso.
4. Arreglo en business.facebook.com → Configuración → Cuentas: la *Test Messaging Account* (`2034775957204042`) vinculada al número (pestaña *WhatsApp accounts*), **Asignar personas → Ivan → control total** en la cuenta de mensajes y en la de WhatsApp, y token nuevo.
5. `scripts/whatsapp-send.ts 3218816736 texto` → **llegó al celular** ✅ (antes, Ivan le escribió "hola" al número de prueba para abrir la ventana de 24 h).

Lección: un error de "permisos" puede no estar en el token sino en una cuenta que ni sabías que existía. El diagnóstico por partes (`whatsapp-check`: token → permisos → número → cuenta) ayudó a ver que el token estaba bien y el problema era de la cuenta.

---

## Despliegue (rama `feat/deploy`)

Guía paso a paso en [`DESPLIEGUE.md`](./DESPLIEGUE.md). Neon (Postgres) + Render (API con Docker) + Vercel (web).

**Qué se preparó en el código**

- `scripts/db-migrate.ts` (`npm run db:migrate`): aplica los `db/*.sql` que falten y lleva la cuenta en `schema_migrations`. Cada archivo en una transacción. Si la base ya tiene tablas sin registro (la de Docker), se niega; `--baseline` las marca sin ejecutarlas. Probado con un Postgres temporal: base vacía → 3 ✅; segunda vez → nada pendiente; base "tipo Docker" → se niega / `--baseline` marca.
- `render.yaml` (Blueprint): servicio web Docker, plan Free, región Ohio, `healthCheckPath: /health`; los secretos con `sync: false` (se piden en el panel, no quedan en el repo).
- `Dockerfile`: el HEALTHCHECK usaba el puerto 3000 fijo; Render asigna otro en `PORT`.
- `web/vercel.json`: `/api/*` → Render (así no hace falta CORS), `/(.*)` → `index.html` (la ruta `/reservar` es de la app), caché de rewrites apagada, e `installCommand` que también instala las dependencias de producción de la raíz.

**Decisiones**

- **Rewrite en vez de CORS:** la web llama a `/api` en su mismo dominio y Vercel reenvía a Render. El navegador nunca habla con otro origen.
- **Caché apagada a propósito:** desde abril de 2026 Vercel guarda en caché las respuestas de rewrites externos si el origen manda encabezados de caché. Nuestra API no los manda, pero horarios y sesiones no deben cachearse nunca: `x-vercel-enable-rewrite-caching: 0` lo deja explícito.
- **La web necesita `zod` de la raíz:** usa el contrato `../src/api/contract.ts`. Vercel solo instala `web/`, así que `installCommand` instala también la raíz (`--omit=dev --ignore-scripts`).
- **Misma región para API y base** (Ohio / AWS us-east-2): cada consulta cruza menos distancia.
- **El simulador de desarrollo no existe en producción** (`NODE_ENV=production`). Después se agregó la demo pública, que es otro modo (ver abajo).

**Límite conocido:** en el plan Free, Render duerme la API tras 15 min sin tráfico; la primera visita o el primer WhatsApp tarda ~1 min.

**Desplegado el 15 dic 2026** (con los conectores de Neon, Render y Vercel):

- **Neon:** proyecto `filo-barber`, Postgres 18, AWS us-east-2. Migraciones 01–03 aplicadas en una transacción y registradas en `schema_migrations` (así `npm run db:migrate` responde "nada pendiente").
- **Render:** Blueprint desde `render.yaml` → servicio `filo-barber-api-f5ml` (https://filo-barber-api-f5ml.onrender.com). Render le agregó el sufijo `-f5ml` al nombre, así que la URL no era la que suponía `web/vercel.json` → PR #28.
- **Vercel:** proyecto `filo-barber`, Root Directory `web`, `VITE_USE_MOCKS=false` → https://filo-barber-psi.vercel.app. Probado: `/api/catalog` a través de Vercel devuelve el catálogo desde Neon.
- WhatsApp real sigue apagado (sin App Secret: falta recuperar la contraseña de Facebook).

---

## Demo pública del chat (rama `feat/public-demo`)

**Problema.** Quien ve el portafolio no puede escribirle al WhatsApp real (número de prueba de Meta, solo destinatarios registrados). El simulador mostraba todo el flujo, pero estaba apagado en producción porque no era seguro abrirlo así:

| Riesgo del simulador de desarrollo | Arreglo en la demo |
|---|---|
| Los chats se guardan por celular: cualquiera ve el tuyo si escribe tu número | El servidor asigna un celular inventado (`399…`) en una **cookie firmada (HMAC)**; el número de la URL o del body se ignora |
| "Limpiar" borra las conversaciones de todos | Borra solo la tuya y la memoria del agente para tu número (`assistant.forget`) |
| Sin límites: se puede gastar la cuota de Gemini o llenar la agenda | 20 mensajes cada 10 min por visitante (429 + `Retry-After`), 500 caracteres por mensaje y **tope diario de 300 turnos** del agente; al agotarse, el bot ofrece la página (no gasta IA) |
| Memoria sin tope (512 MB en Render Free) | Máximo 200 visitantes; se olvida a los inactivos (30 min) y al más viejo si hay demasiados; 5000 mensajes y 50 imágenes como máximo |
| Las tarjetas se servían en `/media/sim-media-1, 2, 3…` (se pueden adivinar) | En la demo el id es aleatorio (24 hex) |
| Las citas de prueba se acumulan | Cada hora se borran las de celulares `399…` con más de un día (y sus sesiones y mensajes recibidos) |

**Cómo se activa:** `WHATSAPP_SIMULATOR=demo` (ya está en `render.yaml`). Si algún día se configura el WhatsApp real, la demo se apaga sola: nunca conviven. En local, `true` sigue siendo el simulador de desarrollo de siempre.

**En la web:** si alguien entra sin enlace (o con uno vencido), aparece el botón *Probar el chat de WhatsApp (demo)* (`VITE_DEMO_CHAT_URL=/api/dev/whatsapp` en Vercel). Como pasa por el rewrite de Vercel, el chat y la web quedan en el mismo dominio.

**Decisiones**

- **Prefijo 399:** no existe en Colombia, así que una cita de la demo nunca queda a nombre de una persona real, y la limpieza sabe exactamente qué borrar.
- **Cookie httpOnly + SameSite=Lax + Secure** (detrás de HTTPS se detecta con `X-Forwarded-Proto`): el JavaScript de la página no puede leerla ni otro sitio usarla. El secreto se genera en cada arranque: si Render reinicia, las cookies viejas dejan de valer y la página pide una nueva (se recarga una vez al recibir 401).
- **Sin dependencias nuevas:** la cookie se lee a mano (`readCookie`) en vez de instalar `cookie-parser` para una sola cookie.
- **El límite va antes del bot:** el mensaje que pasa el límite ni siquiera llega al webhook.

**Pruebas:** `tests/whatsapp.demo.test.ts` (cookie firmada, límites, tope diario, registro de visitantes, limpieza, y el simulador con dos visitantes: aislamiento, suplantación por body, 401, 429, Limpiar, desalojo, ids de imágenes) y dos casos nuevos en `tests/whatsapp.assistant.test.ts` (tope agotado y `forget`).

---

## SaaS · Fase 1a: barberías (rama `feat/saas-shops`)

Primera rama del plan SaaS ([`PLAN-SAAS.md`](../PLAN-SAAS.md)). Sale de `develop`; `main` (la demo) no cambia.

**Qué se hizo**

- `db/04-shops.sql`: tabla `shops` (slug, nombre, zona horaria, contador de citas). Todo lo existente pasa a la barbería `filo`.
  - `shop_id` obligatorio en `barbers`, `services`, `appointments` y `booking_sessions`.
  - Llaves compuestas `(shop_id, id)`: cada barbería puede tener su `carlos` y su `A001`. Las llaves foráneas incluyen `shop_id`, así una cita **no puede** apuntar al barbero de otra barbería (lo impide Postgres, error 23503).
  - Id de cita por barbería: un trigger toma el siguiente número de `shops.appointment_seq` (adiós a la secuencia global). El `UPDATE` bloquea la fila de la barbería un instante, así dos reservas simultáneas no repiten número.
  - El `EXCLUDE` anti-cruce ahora es `(shop_id, barber_id, horario)`.
- Código: todas las funciones de `db.ts`, `booking.service.ts`, `catalog.service.ts` y `sessions.service.ts` reciben `shopId` y todas las consultas filtran por `shop_id`. Herramientas del agente, MCP y scripts igual.
- `src/api/shops.ts`: buscar barbería por slug y la barbería por defecto (`DEFAULT_SHOP_SLUG`, `filo`), guardada en memoria.
- API: `?shop=<slug>` en las rutas públicas (404 `SHOP_NOT_FOUND` si no existe). Las sesiones no lo necesitan: el enlace guarda su barbería y solo reserva en ella.
- `schemas.ts`: `BarberId`/`ServiceId` dejaron de ser `z.enum([...])` fijos (era deuda técnica): ahora Zod revisa la **forma** (slug) y si existe en esa barbería lo decide el servicio (`NOT_FOUND`).
- WhatsApp, agente y MCP atienden la barbería por defecto hasta la fase 6.
- Neon: rama `develop` (copia de producción) con la migración 04 aplicada. La demo de `main` sigue con su base intacta.

**Pruebas:** `tests/shops.test.ts` crea una segunda barbería ("Norte") con su propio `carlos` y `corte`: catálogo separado, mismo barbero y hora en las dos sin cruce, numeración A001 en cada una (también con reservas simultáneas), un barbero de Filo no sirve en Norte, mis citas/cancelar no cruzan de barbería, la llave foránea lo impide en la base, un enlace de Norte reserva en Norte, y la API con `?shop=`. Las pruebas existentes se adaptaron (reciben la barbería `filo`).

**Para tu base local (Docker):** la migración 04 no corre sola en un volumen que ya existe. Lo más simple: `docker compose down -v && docker compose up -d` (borra las citas de prueba locales y crea todo de nuevo con 01–04).

**Siguiente:** `feat/saas-rls` — Row Level Security para que, aunque una consulta olvide el `WHERE shop_id`, la base no devuelva filas de otra barbería.

---

## SaaS · Fase 1b: Row Level Security (rama `feat/saas-rls`)

**Por qué hacía falta un rol nuevo.** En Neon, el usuario de la base (`neondb_owner`) tiene `BYPASSRLS`, y además es el dueño de las tablas: las políticas no le aplican. Si la API siguiera consultando con él, RLS no protegería nada.

**Qué se hizo**

- `db/05-rls.sql`:
  - Rol `app_user` (`NOLOGIN`, sin `BYPASSRLS`, no es dueño de nada) con permisos solo sobre las tablas de datos. El usuario de la API puede cambiar a ese rol (`GRANT app_user TO CURRENT_USER`).
  - `current_shop_id()`: lee `app.shop_id` de la transacción (NULL si no está).
  - RLS activado en `barbers`, `services`, `appointments` y `booking_sessions` con la política `shop_isolation`: `USING` (qué filas se ven) y `WITH CHECK` (qué filas se pueden escribir).
- `withShop(shopId, fn)` en `db.ts`: abre una transacción, `SET LOCAL ROLE app_user` y `set_config('app.shop_id', shopId, true)`, corre `fn`, y COMMIT (o ROLLBACK si algo lanza un error). Todas las funciones de datos de una barbería pasan por aquí.
- Sesiones: la única consulta fuera de RLS es "¿de qué barbería es este token?" (`sessionShop`); el resto de leer y usar el enlace corre dentro de `withShop` con la barbería del enlace.
- Neon (rama `develop`): migración 05 aplicada y probada (con `app_user` y sin barbería se ven 0 barberos; con Filo, 3).

**Decisiones**

- **Todo `LOCAL` a la transacción:** el pooler de Neon (PgBouncer en modo transacción) reparte cada transacción en una conexión distinta. Un `SET ROLE` de sesión se perdería o, peor, se le quedaría a la petición de otra barbería.
- **Falla cerrado:** sin `app.shop_id`, las políticas comparan con NULL y no devuelven nada.
- **Una sola ida a Postgres** para abrir la transacción: `BEGIN; SET LOCAL ROLE …; SELECT set_config(…)` va en un texto. Por eso el `shopId` se valida como uuid antes de meterlo.
- **Las migraciones, la limpieza de la demo y las pruebas** siguen como dueño de las tablas (sin RLS), igual que cualquier tarea de administración.
- **Límite honesto:** RLS protege de olvidos en el código, no de alguien que ya puede ejecutar SQL arbitrario con el usuario dueño (podría hacer `RESET ROLE`). Contra eso están las consultas parametrizadas y no exponer ese usuario.

**Pruebas:** `tests/rls.test.ts` escribe a propósito consultas **sin** `WHERE shop_id`: SELECT, UPDATE y DELETE solo tocan la barbería de la transacción; escribir o mover filas a otra barbería da 42501; ROLLBACK si algo falla; falla cerrado sin barbería; `shopId` que no es uuid se rechaza; la conexión vuelve limpia al Pool; el flujo con enlace y reservas simultáneas funciona. Más una **prueba de arquitectura**: si alguien agrega un `pool.query` fuera de las funciones permitidas, falla.

**Para tu base local (Docker):** igual que con la 04, `docker compose down -v && docker compose up -d`.

---

## SaaS · Fase 2: cuentas de dueño (rama `feat/saas-auth`)

**Qué se hizo** (solo la API; las pantallas del panel llegan con la fase 3)

- `db/06-auth.sql`: `owners` (correo en minúsculas y único, hash scrypt), `shop_members` (dueño ↔ barbería, rol `owner`/`staff`), `owner_sessions` y `password_resets` (solo el SHA-256 del token), `login_failures`. Sin RLS: un dueño puede tener varias barberías; solo las usa `auth.service.ts`.
- `src/api/passwords.ts`: scrypt de Node (N=2^15, r=8 → 32 MB, cabe en Render gratis), sal por contraseña, parámetros guardados en el hash (se pueden subir después), comparación en tiempo constante.
- `src/api/auth.service.ts` + `auth.routes.ts`:
  - `POST /auth/register` crea dueño + barbería (slug libre: `barberia-norte`, `barberia-norte-2`…) en una transacción y abre sesión.
  - `POST /auth/login`, `POST /auth/logout`, `GET /auth/me`.
  - `POST /auth/password/forgot` y `/reset`: enlace de un solo uso (1 h); al usarlo se cierran **todas** las sesiones.
  - Middlewares `requireOwner` (sesión) y `requireShop` (la barbería `:slug` debe ser del dueño). Ruta base del panel: `GET /panel/api/shops/:slug`.
- `src/api/cookies.ts` (leer/escribir cookies, HTTPS detrás de proxy) y `src/api/mailer.ts` (sin proveedor todavía: en desarrollo el correo sale en la consola; en producción no, porque llevaría un enlace secreto a los logs).
- `scripts/create-owner.ts` (`npm run owner:create`): hace dueño de una barbería que ya existe (ej. `filo`).
- Contrato: `RegisterBody`, `LoginBody`, `ForgotPasswordBody`, `ResetPasswordBody`, `OwnerResponse` en `contract.ts` (la web del panel los importará).
- Neon `develop`: migración 06 aplicada.

**Decisiones de seguridad**

| Riesgo | Cuidado |
|---|---|
| Robo de la base | Contraseñas con scrypt + sal; sesiones y enlaces guardados como SHA-256 (con la base no se pueden usar) |
| Adivinar contraseñas | 5 fallos por correo cada 15 min → 429 con `Retry-After`; pasado el límite ni la correcta entra |
| Saber qué correos tienen cuenta | Login: mismo error y mismo tiempo (scrypt contra un hash falso si el correo no existe). "Olvidé": misma respuesta siempre |
| Robo de la cookie con JavaScript (XSS) | `HttpOnly` |
| Otro sitio usando la sesión (CSRF) | `SameSite=Lax` + las rutas solo aceptan JSON |
| Cookie copiada | Logout borra la sesión en la base: la copia deja de servir |
| Ver otra barbería en el panel | La barbería sale de `shop_members` del dueño; si no es suya, 404 (no revela que existe) |

**Límites conocidos:** el registro sí dice si el correo ya existe (409), como casi todos los sitios; el bloqueo por correo permite que alguien bloquee 15 min a un dueño a propósito (preferible a permitir adivinar). Límite por IP queda para cuando se configure `trust proxy` con los saltos exactos de Vercel → Render.

**Pruebas:** `tests/auth.test.ts` (18): hash y sal, slug, registro y contrato, correo repetido con mayúsculas, validaciones, slugs repetidos, nada en claro en la base, login (mayúsculas, misma respuesta para correo inexistente, bloqueo tras 5 fallos y otro correo sin afectar, éxito borra fallos), sesión inventada/vencida/cerrada (cookie copiada), `Secure` tras HTTPS, panel solo de mis barberías, olvidé/restablecer (misma respuesta, un solo uso, cierra sesiones, vencido).

**Para tu base local (Docker):** `docker compose down -v && docker compose up -d`, y luego, para quedar como dueño de Filo:
`$env:OWNER_PASSWORD="…"`, luego `npx tsx --env-file-if-exists=.env scripts/create-owner.ts --shop filo --email tu@correo.com --name "Tu Nombre"` y al final `Remove-Item Env:OWNER_PASSWORD` (una línea a la vez; en PowerShell `npm run owner:create -- …` falla porque se come el `--`).

---

## SaaS · Fase 3: panel con la agenda (rama `feat/saas-panel-agenda`)

Primera parte del SaaS que se ve en el navegador.

**API** (`src/api/panel.routes.ts`, todas con `requireOwner` + `requireShop` y RLS debajo)

- `GET /panel/api/shops/:slug/agenda?from&to`: barberos, servicios, horario y citas (todas, de cualquier estado) del rango; máximo 31 días.
- `GET …/slots`: horas libres para crear una cita.
- `POST …/appointments`: cita creada por el dueño (cliente que llama o llega). Las **mismas** reglas que una reserva del cliente (horario, pasado, cruces).
- `POST …/appointments/:id/cancel` y `…/no-show`.
- `db/07-panel.sql`: estado `no_show` ("no vino") e índice `(shop_id, start_at)` para leer la agenda por rango.
- "No vino" solo si la cita está activa y **ya empezó** (antes, el cliente todavía puede llegar → 422 `NOT_STARTED`). Una cita "no vino" ya no se cancela.

**Web** (`web/src/panel/`, `web/src/router.tsx`)

- **TanStack Router** (rutas en código, con tipos): `/` y `/reservar` siguen siendo la reserva del cliente; el panel vive en `/panel/…`:
  - `/panel/entrar` (con `?next=` para volver), `/panel/registro`, `/panel/olvide`, `/panel/restablecer?t=…`.
  - `/panel` lleva a la agenda de tu primera barbería; `/panel/:slug/agenda?dia=…&vista=semana` (el día y la vista van en la URL: atrás del navegador y enlaces funcionan).
- **Agenda del día:** una columna por barbero con línea de tiempo (1 min = 1,4 px), citas en su hora y duración, colores por estado, "No trabaja" si el barbero no trabaja ese día, línea roja de la hora actual. En el celular las columnas se deslizan de lado y la hora queda fija.
- **Semana:** un bloque por día con sus citas; tocar el día abre su vista.
- **Detalle de la cita:** llamar, WhatsApp, "No vino", cancelar (con confirmación).
- **Nueva cita:** barbero, servicio, día, horas libres reales (de la API) y datos del cliente.
- Resumen arriba: citas activas y lo que se espera cobrar. La agenda se refresca sola cada minuto (llegan reservas de WhatsApp y de la web).
- Al salir se limpia toda la caché del navegador: otro dueño en el mismo equipo no ve nada del anterior.
- Validación con el **mismo** contrato de la API (`RegisterBody`, `PanelBookingBody`): los errores salen antes de ir al servidor.

**Pruebas:** `tests/panel.test.ts` (7): sin sesión 401 y barbería ajena 404; la agenda trae solo el rango y solo mi barbería (y cumple el contrato); rango inválido 400; crear (ocupa la hora, cruce 409, pasado 422); cancelar (y otra vez 409); "no vino" antes de la hora 422 y después OK; el dueño de Norte no puede cancelar la A001 de Filo. La web pasa `tsc` y `vite build`.

**Neon `develop`:** migración 07 aplicada.

---

## SaaS · Fase 4a: horario por barbero y ausencias (rama `feat/saas-barber-hours`)

Hasta aquí todos los barberos tenían el mismo horario fijo (9:00–19:00, escrito en el código) y solo cambiaban los días. Ahora cada barbero tiene el suyo.

**Base de datos** (`db/08-schedules.sql`)

- `barber_hours`: tramos por día de la semana (`weekday`, `start_min`, `end_min`). Varios por día: 9–12 y 14–19 deja el almuerzo libre. Un `EXCLUDE` con `int4range` impide que dos tramos del mismo día se pisen (9–12 y 12–15 sí se puede).
- `barber_time_off`: ausencias con fecha y hora (vacaciones, médico, "salgo temprano"), con motivo opcional.
- `barbers.active`: un barbero desactivado no se ofrece, pero conserva su historial.
- `work_days` desaparece: se migró a tramos de 9:00–19:00 (la demo queda igual) y los días se calculan de `barber_hours`. El horario de la barbería (catálogo, agenda) también se calcula: el primer tramo y el último de todos los barberos activos.
- Las dos tablas nuevas tienen RLS como el resto.

**Disponibilidad nueva** (`booking.service.ts`): horas libres = tramos del barbero ese día − ausencias − citas. La misma regla para la web, WhatsApp, el MCP y el panel. Mensajes claros: "no trabaja ese día", "la cita debe quedar completa dentro de ese horario", "no está disponible a esa hora (ausencia)".

**API del panel** (`src/api/barbers.service.ts`, en `panel.routes.ts`; cambiar algo exige rol `owner`, un `staff` solo ve):

- `GET …/barbers`: todos (activos e inactivos), con horario, ausencias pendientes y cuántas citas tienen por delante.
- `POST …/barbers {name, specialty?}`: el id sale del nombre (`carlos`, y si existe `carlos-2`). Arranca con martes a sábado 9–19.
- `PATCH …/barbers/:id {name?, specialty?, active?}`: no deja desactivar con citas por delante (409 `HAS_UPCOMING`).
- `PUT …/barbers/:id/hours {hours:[{weekday,start,end}]}`: reemplaza la semana completa; rechaza tramos pisados (400). Si quedan citas por fuera **no las cancela**: las devuelve en `conflicts` para que el dueño avise.
- `POST …/barbers/:id/time-off` y `DELETE …/barbers/:id/time-off/:timeOffId`: igual, la ausencia devuelve las citas que caen dentro.
- La agenda trae además `hours` y `active` de cada barbero y las ausencias del rango (`timeOff`), para pintarlas en la fase 4b.

**Agente:** cada barbero llega al prompt con su horario en texto ("martes a sábado de 9:00 a 19:00"); si hay dos con el mismo nombre, pregunta cuál.

**Pruebas:** `tests/schedules.test.ts` (12): día partido, día sin tramos, tramos pisados en la base, catálogo derivado, ausencias, barbero inactivo y la API (404 a otro dueño, `carlos-2`, staff 403, conflictos al cambiar horario y al agregar ausencia, 409 al desactivar, borrar ausencia). Las pruebas que creaban barberos con `work_days` usan ahora `seedBarber` (`tests/setup/shop.ts`).

---

## SaaS · Fase 4b: pantallas de barberos (rama `feat/saas-panel-barbers`)

Lo de la 4a, ahora manejable desde el panel.

- **Pestañas del panel:** Agenda / Barberos. La cabecera (barbería, cambiar de barbería, salir) y la revisión de sesión salieron a `PanelFrame.tsx`, compartido por las dos páginas.
- **`/panel/:slug/barberos`:** tarjeta por barbero con su horario resumido ("Mar a sáb 9–19"), próxima ausencia, citas por delante y "Inactivo". Botón "+ Agregar barbero".
- **Nuevo barbero:** nombre y especialidad. Si ya hay uno con el mismo nombre avisa (sin bloquear) que agregue apellido o apodo. Al crearlo se abre su horario.
- **Hoja del barbero**, tres pestañas:
  - *Horario:* lunes a domingo, casilla "trabaja", varios tramos por día (hasta 4), "Copiar a los demás días". Valida antes de enviar (tramos pisados, fin antes del inicio).
  - *Ausencias:* lista de próximas, "Quitar", y nueva ausencia por días completos o por horas, con motivo.
  - *Datos:* nombre, especialidad y activar/desactivar (deshabilitado si tiene citas por delante, con la explicación).
  - Si un cambio deja citas por fuera, aparece la lista con "Llamar" en vez de cancelarlas.
- **Agenda del día:** cada columna en gris donde el barbero no atiende (incluye el almuerzo) y con rayas "Ausente · motivo" en sus ausencias. Un barbero inactivo con citas viejas aparece marcado "Inactivo".
- **Nueva cita:** solo ofrece barberos activos.
- Un empleado (`staff`) ve todo en solo lectura.

**Cómo se comprobó:** `tsc` y `vite build` de la web; las ayudas de `panel/schedule.ts` (resumen de la semana, validación, texto de ausencias) probadas a mano con casos de día partido, domingo y ausencias de varios días.

**Deuda saldada:** el comando de PowerShell para `create-owner` (BITACORA y comentario del script) ahora usa `npx tsx …` en líneas separadas.

---

## Panel: rediseño con Stitch (rama `feat/panel-redesign`)

El panel funcionaba pero se veía muy simple. Se diseñó en **Google Stitch** (22 pantallas: computador y celular) y se pasó a React + Tailwind sin tocar la API ni la lógica.

- **Referencia:** `design/stitch/stitch_filo_barber_club_admin/` (un `code.html` por pantalla y `filo_barber_club_design_system.md`). El zip y las fotos de ejemplo no se suben (`.gitignore`).
- **Tema del panel:** siempre negro y dorado (`data-theme="oro"` + clase `.panel`), sea cual sea el tema de la reserva. Tokens nuevos para fondos de estado: `accent-container`, `success-container`, `danger-container` (y su texto).
- **Estructura:** en computador, menú lateral fijo (marca, barbería, Inicio/Agenda/Barberos, usuario y salir). En celular, barra arriba y pestañas abajo (Inicio, Agenda, Barberos, Más). Íconos: `lucide-react`.
- **Inicio (nuevo, `/panel/:slug/inicio`):** citas de hoy, ingresos esperados, ocupación (minutos reservados ÷ minutos que atienden los barberos, sin ausencias), "no vino" de la semana, próximas citas, barras de la semana y el equipo de hoy. Todo se calcula en la web con la agenda de la semana (`panel/metrics.ts`), sin endpoint nuevo.
- **Agenda:** cabecera con fecha (abre el calendario), resumen y Día/Semana; vista del día como tabla por barbero con "Pausa" y "No laboral", rayas en ausencias, colores por estado; semana en siete columnas.
- **Detalle de cita:** panel a la derecha en computador, hoja desde abajo en el celular.
- **Barberos:** tarjetas en cuadrícula; cada barbero tiene su **página** (`/panel/:slug/barberos/:id?tab=horario|ausencias|datos`) con interruptores por día, bloques, vista de la semana en barras y avisos de citas en conflicto.
- **Cuenta:** entrar, registro, olvidé y restablecer en una tarjeta centrada con la marca.
- Componentes base en `panel/ui.tsx`: `Button`, `Field`, `Select`, `Badge`, `Avatar` (iniciales hasta que haya fotos), `Toggle`, `Card`, `Segmented`, `Sheet`, `Empty`, `Skeleton`.

**Cómo se comprobó:** `tsc` y `vite build`; capturas de todas las pantallas (computador 1440 px y celular 390 px) con datos de prueba.

---

## SaaS · Fase 5a: servicios desde el panel (rama `feat/saas-services`)

**Base de datos** (`db/09-services.sql`)

- `services.active`: un servicio desactivado no se ofrece, pero las citas que lo usaron se conservan. Límites en la base: nombre de 2 a 60, descripción hasta 200, duración en múltiplos de 5 y hasta 8 horas.
- `barber_services`: qué barberos hacen cada servicio (antes todos hacían todo). La migración asigna todos a todos, así la demo queda igual. Con RLS.
- `appointments.price_cop`: el precio se **guarda en la cita** al reservar (trigger `appointments_set_price`). Si el dueño sube el precio, las citas ya hechas siguen mostrando lo que se cobró. Antes el precio salía del servicio con un JOIN y cambiaba hacia atrás.

**Reglas** (`booking.service.ts`): para listar horas o reservar, el barbero y el servicio tienen que estar activos y el barbero tiene que hacer ese servicio; si no, `NOT_OFFERED` (422): "Luis no hace Barba. Elige otro servicio u otro barbero." Misma regla para la web, WhatsApp, el MCP y el panel.

**API del panel** (`src/api/services.service.ts`; cambiar solo con rol `owner`):

- `GET …/services`: todos, con quién los hace y cuántas citas tienen por delante.
- `POST …/services {name, description?, durationMin, priceCOP, barberIds?}`: id del nombre (`corte`, `corte-2`); sin `barberIds`, lo hacen todos los activos.
- `PATCH …/services/:id`: nombre, descripción, duración, precio, activo y barberos. No toca citas ya agendadas.
- `PATCH …/barbers/:id {serviceIds}`: los servicios de un barbero, desde su página. Un barbero nuevo hace todos los servicios activos.

**Catálogo, agente y web**

- El catálogo trae `serviceIds` por barbero y solo servicios activos; la web de reservas solo ofrece al barbero lo que hace (y si cambia de barbero, vuelve a pedir el servicio).
- El agente recibe "hace: corte, barba" por barbero y la regla de no ofrecer otros.
- **Panel:** sección **Servicios** (en el celular, dentro de "Más") con tarjetas y una hoja para crear o editar (duraciones rápidas, precio con vista en pesos, quién lo hace, se ofrece sí/no). En la página del barbero, pestaña Datos, "Servicios que hace". "Nueva cita" solo muestra los servicios del barbero elegido.

**Pruebas:** `tests/services.test.ts` (9): NOT_OFFERED en horas y en reserva, catálogo y agente por barbero, servicio inactivo, precio guardado en la cita, API (404 a otro dueño, crear con id libre, validaciones, editar y desactivar sin perder citas, staff 403, servicios desde el barbero). Helper `seedService` en `tests/setup/shop.ts`. Suite completa en verde; web con `tsc`, `vite build` y capturas.

**Combos** (`db/10-service-components.sql`): un servicio puede decir qué incluye ("Corte + barba" → Corte y Barba; un solo nivel, un combo no incluye otro combo). No cambia ninguna regla de reserva: sirve para avisar. Si en la página del barbero apagas "Barba" y él hace "Corte + barba", el panel pregunta "¿Se lo quitas también?". En la hoja del servicio se marca "¿Es un combo?" y, si le quitas un barbero a una parte, te recuerda el combo que sigue haciendo. Prueba nueva en `tests/services.test.ts` (combos válidos y prohibidos).

**Neon `develop`:** migraciones 09 (9 asignaciones, ninguna cita sin precio) y 10 (Corte + barba = Corte + Barba) aplicadas.

---

## SaaS · Fase 5b: datos y marca de la barbería (rama `feat/saas-shop-profile`)

Antes el nombre, la dirección y el horario de la barbería vivían en el código de la web (`config.ts`) y en variables del bot (`BARBERSHOP_*`). Ahora cada barbería los edita en **Ajustes**.

**Base de datos** (`db/11-shop-profile.sql`): columnas nuevas en `shops` (dirección, enlace de Maps, teléfono, WhatsApp, Instagram, TikTok, "sobre nosotros", horario en palabras y tema), cada una con su CHECK. `shops` sigue sin RLS (son datos públicos); `app_user` solo puede hacer UPDATE de esas columnas, nunca del slug ni del contador.

**API**

- `GET /shop?shop=<slug>`: perfil público. El horario (`hoursText`) es el que escribió el dueño o, si está vacío, se arma con los barberos activos: por día, del primero que abre al último que cierra ("Martes a sábado de 9:00 a 19:00; domingo de 8:00 a 12:00").
- `GET /sessions/:token` trae ahora `shop`: la web sabe de qué barbería es el enlace y pide **su** catálogo y **sus** horas (`/catalog?shop=…`, `/slots?shop=…`). Antes siempre pedía los de la barbería por defecto: con dos barberías, un enlace de Norte habría mostrado los barberos de Filo.
- Panel: `GET/PATCH …/profile` (cambiar solo `owner`). Validación en el contrato: teléfonos de 10 dígitos, redes sin @ (se quita sola), Maps con https, texto vacío = borrar el dato.

**Bot de WhatsApp**: lee el perfil de la barbería por defecto en cada mensaje (`shop` puede ser una función: `ShopSource`), así "Ver ubicación", el saludo y la confirmación usan lo de Ajustes sin reiniciar. Las variables `BARBERSHOP_*` quedan de respaldo si falta algún dato o no hay base de datos.

**Web**

- Panel: sección **Ajustes** (en el celular, dentro de "Más"): tu barbería, ubicación, contacto y redes, horario en palabras, **colores de tu web** (los cinco temas con vista previa real) y un resumen "Así te ven".
- Reserva del cliente: la barra de arriba muestra el nombre de la barbería del enlace, se aplica su tema (salvo `?theme=` para vistas previas) y la pantalla final muestra la dirección con "Cómo llegar".

**Pruebas:** `tests/profile.test.ts` (6): perfil público y horario armado, horario que sigue a los barberos, la sesión trae su barbería, el dueño edita (redes, borrar con vacío, nombre en `/auth/me`), validaciones, staff 403 y otro dueño 404. Suite completa en verde; web `tsc`, `vite build` y capturas.

**Neon `develop`:** migración 11 aplicada.

---

## Panel: avisos al guardar (rama `feat/panel-feedback`)

Antes cada pantalla mostraba (o no) su propio "guardado" en línea, y los errores del servidor salían en rojo dentro del formulario. Ahora todo el panel avisa igual.

- **Avisos flotantes** (`web/src/toast.tsx`): verde para "guardado", amarillo para "guardado pero ojo" (ej. "Horario guardado, con 2 citas por fuera del horario"), rojo para errores con el motivo que da la API. Abajo a la derecha en computador, arriba en el celular (abajo están las pestañas). Se cierran solos (4 s; los errores 7 s), con una barra que muestra cuánto falta; con el mouse encima se pausan. `role="status"` / `role="alert"` para lectores de pantalla.
- **Conectados una sola vez** (`web/src/feedback.ts`): cada acción del panel declara en su `meta` qué avisar y la caché de TanStack Query (`MutationCache`) lo muestra. Ninguna pantalla tiene que acordarse de avisar.
- **Botones con estado de carga**: spinner y texto ("Guardando…", "Agendando…", "Entrando…") mientras la API responde; no se puede tocar dos veces.
- Los errores de validación del formulario (antes de ir al servidor) siguen en línea, junto al campo. Los del servidor van en el aviso.
- Mensaje claro si la respuesta de la API no tiene la forma esperada (web y API de versiones distintas) en vez de "revisa tu internet".

---

## Fase 5c: fotos y logo (rama `feat/saas-photos`)

El dueño sube la foto de cada barbero, la imagen de cada servicio y el logo de la barbería desde el panel.

- **Dónde viven** (`src/api/storage.ts`): en producción, **Neon Object Storage** (habla S3; bucket `media` de lectura pública en `develop`). En desarrollo, sin llaves, en la carpeta `uploads/` (ignorada por git) que la API sirve en `/uploads`. En las pruebas, en memoria.
- **Sin el SDK de AWS**: la firma S3 (Signature V4) está en `src/api/s3sign.ts`, ~60 líneas, probada contra el ejemplo oficial de AWS. Nada nuevo que instalar.
- **La web achica antes de subir** (`web/src/panel/image.ts`): fotos a JPEG de 800 px (~80 KB), logo a PNG de 512 px (conserva la transparencia). La API acepta hasta 1 MB y revisa los **bytes** del archivo (JPEG/PNG/WebP), no lo que dice el navegador.
- **Rutas** (solo el dueño): `PUT|DELETE …/barbers/:id/photo`, `…/services/:id/image`, `…/profile/logo`. Cada foto nueva tiene otra URL (`<shop>/barbers/luis-<aleatorio>.jpg`) y la vieja se borra: nada de cachés mostrando la anterior.
- **Panel**: tarjeta "Foto" en Datos del barbero, imagen en la ficha del servicio, logo en Ajustes. Se ve la foto al instante con "Subiendo…" encima, y el aviso verde o rojo al terminar. Las fotos salen en la lista de barberos, la agenda, Inicio y el logo junto al nombre de la barbería (panel y web de reservas).
- **Tarjeta de WhatsApp**: usa la foto subida del barbero (`barberPhotoUrl` en la cita). Si no hay, o es de la demo, sigue la de `assets/card/barbers/` por nombre.
- Migración `db/12-media.sql`: `shops.logo_url` y largo máximo de las URLs.

**Neon `develop`:** migración 12 aplicada. Falta crear las llaves de storage y ponerlas en `.env` / Render (ver `.env.example`).

---

## Fase 6a: WhatsApp por barbería (rama `feat/saas-whatsapp-shops`)

Antes, todo mensaje de WhatsApp se atendía como si fuera de la barbería por defecto. Ahora cada barbería tiene su número y su bot.

- **Tabla `shop_whatsapp`** (`db/13-shop-whatsapp.sql`): barbería, Phone number ID (único: un número no puede estar en dos barberías), número visible, nombre verificado y el **token cifrado**. Sin RLS a propósito (el webhook busca el número antes de saber la barbería) y sin permisos para `app_user`.
- **Token cifrado** (`src/api/secrets.ts`): AES-256-GCM con la llave `WHATSAPP_TOKEN_KEY`. Si alguien altera lo guardado, no se puede leer. El token nunca vuelve al navegador.
- **Panel → Ajustes → WhatsApp**: el dueño pega Phone number ID y token; la API le pregunta a Meta si sirven antes de guardar ("Verificando con Meta…") y muestra el número y el nombre verificado. Cambiar o desconectar con confirmación.
- **Un bot por número** (`src/whatsapp/setup.ts`): cada mensaje trae `metadata.phone_number_id`; con eso se busca la barbería y se usa su bot (sus barberos, sus datos, su memoria de conversaciones, su agente con su `shopId`). Número desconocido → se ignora (log).
- **Confirmación de reservas web**: sale del número de la barbería del enlace. Si esa barbería no tiene WhatsApp, no se envía (log).
- **La demo sigue igual**: el número de las variables (`WHATSAPP_PHONE_NUMBER_ID` + `WHATSAPP_TOKEN`) atiende a la barbería por defecto.
- **Simulador**: `/dev/whatsapp?shop=norte` le escribe al "número" de otra barbería.
- Pruebas: `tests/whatsapp.shops.test.ts` (12).

**Neon `develop`:** migración 13 aplicada.

---

## Webhook: avisos de Meta que no se entendían (rama `fix/webhook-statuses`)

En Render, después de cada respuesta del bot salían líneas `[webhook] cuerpo no reconocido: ignorado`: los avisos de estado ("enviado", "entregado") de Meta traen ahora contactos sin `wa_id` (solo `user_id`), y el esquema los rechazaba enteros.

- `src/whatsapp/inbound.ts`: cada cambio del aviso se valida por separado (uno raro no tumba a los demás); `wa_id` y `from` son opcionales; un mensaje sin `from` se ignora con un log.
- `src/whatsapp/webhook.ts`: cuando algo no se entiende, el log dice **qué campo** falló (nunca los valores, que pueden traer teléfonos).
- 3 pruebas nuevas en `tests/whatsapp.webhook.test.ts`.

---

## Fase 7a: alta guiada de una barbería nueva (rama `feat/saas-onboarding`)

Antes, al registrarse quedaba una barbería vacía (sin barberos, servicios ni horario) y había que ir pantalla por pantalla. Ahora el registro lleva a un asistente de bienvenida.

- **`/panel/:slug/bienvenida`** (`web/src/panel/SetupPage.tsx`): 4 pasos cortos — tu barbería (dirección, WhatsApp, colores), tu equipo (arranca con el nombre del dueño), servicios (5 plantillas comunes con duración y precio editables, más "otro servicio") y horario (días + apertura/cierre). Resumen al final y pantalla de "¡lista!" con los siguientes pasos (conectar WhatsApp, ver la agenda). "Lo configuro después" lo salta.
- **Un solo envío, todo o nada** (`src/api/setup.service.ts`, `POST …/setup`): barberos (ids únicos aunque se repita el nombre), servicios, todos los barberos hacen todos los servicios y el mismo horario, en una transacción. Si algo falla, no queda nada a medias. Dos envíos → 409.
- **`shops.setup_done_at`** (`db/14-shop-setup.sql`): vacío = recién creada. `/auth/me` trae `setupDone` y el panel lleva al asistente mientras falte. Las barberías que ya existían se marcan listas.
- Validación con el mismo esquema (`SetupBody`) en la web y la API: el error aparece en el paso que toca.
- `ThemePicker` sale de Ajustes a su propio componente (lo usan Ajustes y el asistente).
- Pruebas: `tests/setup.test.ts` (5).

**Neon `develop`:** migración 14 aplicada.

---

## Panel: revisión de funcionalidad (rama `fix/panel-polish`)

Se revisó que todo lo que aparece en el panel haga algo (todos los botones tienen acción). Ajustes:

- **Inicio**: los 4 indicadores llevan a la agenda (los del día al día de hoy; "No vinieron esta semana" a la vista de semana). Las barras de "Citas de la semana" se ven tocables (cambian al pasar el mouse y el subtítulo lo dice).
- **"Nueva cita"** abre en el próximo día con horario (antes abría hoy aunque nadie trabajara, ej. un domingo).
- **Menú "Más" (celular)**: se quitó el texto "La lista de clientes llega en una próxima versión" (no tenía función).

---

## Seguridad · SEC-01: rutas públicas de citas (rama `fix/security-public-routes`)

Auditoría de seguridad (dic 2026). Hallazgo **crítico**: `POST /appointments`, `GET /appointments?clientPhone=`, `POST /appointments/:id/cancel` y `GET /barbers` eran públicas y sin sesión. Cualquiera podía cancelar la cita `A001` (los ids son consecutivos), listar nombre y celular de los clientes de un número, o crear citas sin el enlace de sesión. La web no las usaba (solo `/sessions/*`, `/catalog`, `/shop` y `/slots`); el agente y el MCP llaman a `booking.service` directo.

- **Se quitaron** las 4 rutas de `src/api/routes.ts`. Quedan públicas solo las de lectura que la web necesita (`/health`, `/catalog`, `/shop`, `/slots`) y las de sesión (el token secreto es la autorización). Crear y cancelar citas: enlace de sesión o panel con login.
- **Pruebas**: `tests/api.test.ts` ahora tiene pruebas negativas (anónimo → 404, la cita sigue `booked`, no se filtra ningún dato). Las pruebas que usaban esas rutas pasaron a llamar al servicio o a `/slots` y `/catalog`.
- README: tabla de endpoints actualizada.
- Pendiente de esta auditoría: SEC-02 y 03 (límite de peticiones y bloqueo de login), 04 (rol de la base), 05 (cabeceras), 06 (costo de Gemini por WhatsApp), 07 (backups y auditoría), 08 (retención de celulares), 09 y 10 (dependencias y endurecimientos). Ver `PLAN-SAAS.md`, sección 5.
- La demo en `main` tiene el mismo código: este arreglo debe llegar también ahí (cherry-pick o al pasar `develop` a `main`).

---

## Incidente: el SaaS llegó a `main` y rompió la demo (20 dic 2026)

El PR de SEC-01 se abrió con base `main` en vez de `develop` (los links `pull/new/...` y `compare/...` de GitHub usan `main` por defecto) y se mergeó. Como la rama salía de `develop`, **todo el SaaS entró a `main`**. La API de la demo (`filo-barber-api-f5ml`, autodeploy desde `main`) desplegó ese código sobre Neon `production`, que no tiene las tablas nuevas (migraciones 04 a 14): `/catalog` y `/shop` respondían 500. Además `web/vercel.json` apuntó la web de la demo a la API del SaaS.

- **Arreglo:** PR #52 (`fix/demo-restaurar-main`): revierte el merge #50 en `main` y aplica SEC-01 a la demo. Verificado con GET: `/catalog` 200, `/appointments` y `/barbers` 404, la web y el simulador 200.
- **Cómo evitarlo:** al abrir un PR del SaaS, elegir base `develop` en el desplegable. Un PR a `main` solo para la demo o cuando el SaaS esté listo para reemplazarla.
- **Cuando se pase `develop` a `main`:** Git recuerda que el merge #50 ya se revirtió y **no volverá a traer esos cambios** al mergear `develop`. Antes hay que "revertir el revert" en `main` (`git revert <commit del revert 4c080a7>`) y recién ahí mergear `develop`. Además hay que aplicar las migraciones 04 a 14 a Neon `production` (con copia de seguridad) antes del deploy.
## Seguridad · SEC-02: límite de peticiones (rama `fix/security-rate-limit`)

Hallazgo **alto** de la auditoría: no había límite de peticiones por IP. Cada `register`, `login` y `reset` gasta ~32 MB y ~100 ms de CPU en scrypt, y el plan gratis de Render tiene 512 MB: unas decenas de peticiones simultáneas podían tumbar la API. `/auth/register` y `/auth/password/forgot` no tenían ningún freno, y `login_failures` crecía con correos inventados.

- **`src/api/rate-limit.ts`** (nuevo, sin dependencias): ventana deslizante en memoria con dos capas. Por IP: login 10 cada 15 min, register 5 por hora, forgot 5 por hora, reset 10 por hora, `/slots` 120 por minuto y `/sessions/*` 60 por minuto. Global: un techo de 60 por minuto para login + register + reset juntos (grupo `auth-cpu`), que sirve aunque el atacante rote IPs. Responde 429 `RATE_LIMITED` con `Retry-After`. `/health`, el panel y el webhook no se limitan.
- **`app.ts`**: `trust proxy` (variable `TRUST_PROXY`, por defecto 1) para que `req.ip` salga del `X-Forwarded-For` contando desde la derecha; se apaga `x-powered-by`. Con `NODE_ENV=test` el límite va apagado salvo que la prueba pase su propia configuración.
- **`passwords.ts`**: máximo 2 scrypt a la vez; el resto espera en fila. Con 2 son 64 MB como mucho.
- **`auth.service.ts`**: al fallar un login se borran (como máximo una vez por minuto) los fallos viejos de todos los correos, no solo del que falló.
- **Pruebas** (`tests/ratelimit.test.ts`, 9): 429 con `Retry-After`, otra IP no se bloquea, `register` bloqueado no crea cuenta, techo global rotando IPs, IP inventada a la izquierda del `X-Forwarded-For` no sirve, nunca más de 2 scrypt a la vez, limpieza de `login_failures`.
- **Límites que quedan**: los contadores viven en memoria (se reinician con Render y no se comparten entre instancias). Si alguien le pega directo a Render con un `X-Forwarded-For` falso puede esquivar el límite por IP, pero no el techo global. Detrás de Vercel + Render el número correcto de proxies puede ser 2: verificarlo tras el deploy (ver `docs/DESPLIEGUE.md`).
- Sigue pendiente SEC-03: el bloqueo por correo (5 fallos) todavía permite bloquear a un dueño desde fuera.

---

### SEC-02: la IP que cuenta el límite (arreglo, 22 dic 2026)

Probado en producción tras el deploy de SEC-02: el límite de login por IP (10 cada 15 min) no cortaba en el intento 11, ni por Vercel ni directo a Render, y con `TRUST_PROXY=2` tampoco. Un log temporal (PR #55, con hashes de 6 caracteres) mostró que `req.ip` era un salto intermedio que cambiaba en cada petición, mientras que la **primera** entrada del `X-Forwarded-For` (la IP real) era siempre la misma. Arreglo: `TRUST_PROXY=4` en Render. Repetida la prueba en Chrome: 10 respuestas 401 y 429 desde la 11. Esta rama quita el log temporal (revert de `7362a30`) y documenta el valor en `docs/DESPLIEGUE.md` §8. Pendiente: confirmar desde el celular con datos móviles que otra red no recibe 429.

Se vio también un 500 aislado con 70 logins en paralelo directo a Render (sin explicar; revisar memoria y conexiones si se repite).

## Seguridad · SEC-03a: bloqueo de login por correo + IP (rama `fix/sec03a-login-lockout`)

**Qué.** El login se bloqueaba por correo: 5 fallos en 15 min cerraban ese correo para todos. Cualquiera podía dejar fuera al dueño repitiéndolo, sin necesidad de acertar nada.

**Cambio** (`src/api/auth.service.ts`, `login()`):
- **Pareja correo + IP:** 5 fallos del mismo correo desde la misma IP bloquean a esa IP para ese correo. Quien se equivoca se bloquea a sí mismo; el dueño entra desde su red.
- **Techo por correo:** 30 fallos del mismo correo desde cualquier IP en 15 min cierran el login de ese correo (rotar IP no sirve). Es alto a propósito.
- **Salida:** restablecer la contraseña por correo limpia los fallos de todas las IP.
- La IP sale de `req.ip` (con `TRUST_PROXY=4` es la real, ver SEC-02). Se guarda solo una huella de 16 caracteres.
- **Sin migración:** `login_failures.email` es texto y ahora guarda `correo` + `\u0001` + huella de IP. `login()` rechaza correos que traigan ese separador para que nadie fabrique filas contra otro correo.

**Pruebas** (`tests/auth.test.ts`): un extraño no bloquea al dueño; rotar IP topa en el techo; restablecer es la salida; el separador no infla fallos ajenos. Suite: 29 suites, 393 pruebas.

**Límite que queda (honesto):** quien coordine 30 intentos desde varias IP todavía puede cerrar el login de un correo 15 min, y el dueño sale con "olvidé mi contraseña". Lo cierra SEC-03b (verificación en dos pasos): con ella el bloqueo deja de ser la única defensa y se puede relajar. No cambié la duración de las sesiones (30 días) ni agregué "cerrar sesión en todos los dispositivos": sigue pendiente.

## Seguridad · SEC-03b (parte API): verificación en dos pasos (rama `fix/sec03b-mfa-api`)

**Qué.** El dueño puede exigir, además de la contraseña, el código de 6 dígitos de una app autenticadora. Es opcional. Falta la pantalla del panel (otro PR).

**Cómo funciona.**
- `POST /auth/mfa/setup` (sesión + contraseña) → secreto y enlace `otpauth://`. `POST /auth/mfa/enable` con el primer código lo activa, devuelve 10 códigos de recuperación (una sola vez) y cierra las demás sesiones.
- Con MFA activo, `POST /auth/login` no pone cookie: responde `{ mfaRequired, challenge }`. `POST /auth/mfa/verify` con el reto (5 min, un solo uso) y un código abre la sesión.
- `POST /auth/mfa/disable` pide contraseña y código. `GET /auth/mfa` da el estado.

**Decisiones.**
- TOTP propio con `node:crypto` (`src/api/totp.ts`), probado con los valores del RFC 6238: sin dependencias nuevas.
- Secreto cifrado con AES-256-GCM y llave **`MFA_KEY`**, distinta de la de WhatsApp. Sin la llave no se puede activar (503) y el login sin MFA no cambia.
- Activar pide contraseña: con solo una sesión robada no se le puede poner MFA al dueño y dejarlo fuera.
- Restablecer la contraseña **no** apaga el MFA.
- El bloqueo por intentos se movió a `src/api/attempts.ts` y lo usan el login, el segundo paso y "escribe tu contraseña".
- Migración `db/15-mfa.sql` (aditiva): `owner_mfa`, `mfa_recovery_codes` y `mfa_challenges` (esta tercera no estaba en el plan: hace falta para que el reto sirva una sola vez).

**Antes de mergear** (si no, el login del SaaS falla): aplicar la migración 15 en la base que usa `filo-barber-saas-api` y crear `MFA_KEY` en Render.

**Si un dueño pierde el celular y los códigos:** no hay salida automática. Un administrador, tras comprobar quién es, borra su fila de `owner_mfa`, `mfa_recovery_codes` y `mfa_challenges`.

## Seguridad · SEC-03b (parte panel): pantalla de verificación en dos pasos (rama `feat/sec03b-mfa-panel`)

**Qué.** La web usa la API de SEC-03b (sin cambiarla):
- **Entrar:** si el login responde `{ mfaRequired, challenge }`, aparece "Verificación" y se pide el código de la app o uno de recuperación. Si el reto venció (5 min o ya usado), vuelve a correo y contraseña con el correo puesto.
- **Ajustes → Verificación en dos pasos:** estado, activar (contraseña → QR + clave en texto → primer código → 10 códigos de recuperación con botón de copiar) y desactivar (contraseña + código).

**Decisiones.**
- **Solo `401 UNAUTHENTICATED` manda al login.** Antes `isUnauthenticated` miraba solo el 401; ahora `MFA_INVALID_CODE` y `MFA_CHALLENGE_EXPIRED` (también 401) se muestran en su formulario y la sesión sigue.
- **429:** `TOO_MANY_ATTEMPTS` y `RATE_LIMITED` se tratan igual. `ApiError` ahora trae `retryAfterSec` (cabecera `Retry-After`) y el botón queda desactivado con la cuenta regresiva.
- **Código repetido:** un código de la app sirve una vez. Si se usó para entrar, desactivar con el mismo falla y el mensaje dice "espera al siguiente código".
- **409** (`MFA_ALREADY_ENABLED` / `MFA_NOT_ENABLED`): se cierra la hoja, se vuelve a pedir `GET /auth/mfa` y se avisa.
- **Códigos de recuperación:** clic fuera, Escape o la X no cierran; solo piden confirmar. Solo "Sí, ya los guardé" cierra.
- **Secretos:** el secreto, el reto y los códigos viven solo en el estado de React y en mutaciones con `gcTime: 0` y `reset()` al cerrar. Nada en localStorage, sessionStorage, URL, logs ni toasts. El QR se dibuja en el navegador con `qrcode` (`toDataURL`), sin servicio externo.
- **Lógica sin React en `web/src/panel/mfa.ts`** (sin `import.meta` ni nada de Vite) y probada con el Jest de la raíz: `tests/web-mfa.test.ts` (24 pruebas).
- **Mocks** (`web/src/mocks/mfa.ts`): solo `/auth/me`, login y MFA, con datos claramente falsos (`@ejemplo.test`, `SIMULADO…`, `FAKE-CODE-…`). Comprobado que no entran al build de producción.

**Prueba contra la API real (una vez).** El cliente real de la web (`panelApi`, `ApiError`, esquemas) contra `src/api/server.ts` con un Postgres temporal (no se tocó la base local de Docker) y una `MFA_KEY` de prueba que solo vivió en ese proceso: 18/18 (contraseña mala, código malo sin cerrar sesión, 409, reto de un solo uso, mismo código del login al desactivar, 429 con `Retry-After: 900`).

**Dependencias nuevas (web):** `qrcode` y `@types/qrcode`.

## Seguridad · SEC-06: topes de Gemini y de enlaces en WhatsApp (rama `fix/sec06-topes-whatsapp`)

**Problema.** Con un número real no había tope diario de Gemini (solo en la demo), los enlaces de reserva no tenían límite y los 30 mensajes por conversación se reiniciaban tras 30 minutos, al cambiar el nombre del perfil o al reiniciar el servidor.

**Topes** (variables de entorno; vacías = valor por defecto):

| Qué | Por defecto | Variable |
|---|---|---|
| Mensajes al agente por celular y barbería | 30 al día | `AGENT_DAILY_PER_PHONE` |
| Mensajes al agente por barbería | 200 al día | `AGENT_DAILY_PER_SHOP` |
| Mensajes al agente en todo el SaaS | 1000 al día | `AGENT_DAILY_GLOBAL` |
| Enlaces de reserva por celular y barbería | 3 por hora, 10 al día | `LINKS_HOURLY_PER_PHONE`, `LINKS_DAILY_PER_PHONE` |

**Cómo.** `src/api/usage.ts` cuenta en la tabla `usage_counters` (`db/16-usage-limits.sql`), así un reinicio no borra los contadores. Un rechazo no gasta cupo de la barbería ni del SaaS. No guarda celulares, solo una huella. Sobre el tope del agente no se llama a Gemini (se ofrece el enlace o el menú); si no se puede contar, tampoco. La demo pública conserva sus propios límites.

**Antes de mergear a `develop`:** aplicar la migración 16 en Neon `develop`.

**Límites conocidos.** Las ventanas son fijas, así que en el cambio de hora pueden salir hasta 6 enlaces seguidos. Los mensajes del menú (sin IA) no tienen tope.

## Seguridad · SEC-05: cabeceras de seguridad (rama `fix/sec05-cabeceras`)

**Problema.** Ni la web ni la API mandaban cabeceras de protección: otra página podía meter el panel en un `iframe` (clickjacking) y, si alguien lograba inyectar un script, el navegador lo ejecutaba.

**Web** (`web/vercel.json`, todo menos `/api/*`):
- `Content-Security-Policy`: scripts solo del propio sitio; estilos y fuentes además de Google Fonts; imágenes además de `data:` (QR), `blob:` (vista previa) y Neon Object Storage (`*.aws.neon.tech`); nadie puede incrustar la página.
- `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`.

**API** (`src/api/security-headers.ts`): `default-src 'none'`, sin incrustar, `nosniff`, `no-referrer`, HSTS, y `no-store` en `/auth` y `/panel`. La página del simulador conserva su script.

**Cómo se probó.** Web compilada servida en local con las cabeceras de `vercel.json`: registro, Ajustes, QR, subida de imagen y página de reserva sin violaciones; un script externo y uno en línea quedaron bloqueados.

**Ojo al cambiar la web:** un recurso nuevo de otro dominio (mapa, analítica, otro almacenamiento o `MEDIA_PUBLIC_URL`) hay que añadirlo a la política o no cargará.

## Seguridad · SEC-09: dependencias (rama `fix/sec09-dependencias`)

**Hallazgo.** `npm audit` en la API: 1 crítica y 18 moderadas. La crítica (`cross-spawn`, vía `@modelcontextprotocol/sdk`) llegaba a producción; sus avisos son sobre ejecutar comandos en Windows. La web: 0.

**Arreglo.** `npm audit fix` sin saltos de versión (`cross-spawn` 7.0.6 → 7.1.2). Las 18 moderadas son de Jest (solo pruebas) y se dejan: arreglarlas con `--force` cambia la versión de Jest.

**Para que no vuelva a pasar.**
- El CI falla con fallos altos o críticos en dependencias de producción (API y web) y ahora también compila la web.
- `.github/dependabot.yml` propone actualizaciones semanales contra `develop`. **GitHub lo lee desde `main`:** no funciona hasta que llegue ahí.

**Pendiente.** Las imágenes de Docker van fijadas solo por versión mayor (`node:22-alpine`, `postgres:18-alpine`), no por huella.

## Seguridad · SEC-08: retención de datos personales (rama `fix/sec08-retencion`)

**Problema.** Los celulares de mensajes y enlaces se guardaban para siempre; la política prometía borrar datos a pedido sin herramienta para hacerlo, y no estaba publicada en el SaaS.

**Plazos** (aprobados; validar con quien sepa de la Ley 1581):

| Dato | Se borra |
|---|---|
| `whatsapp_inbound` (celular, sin texto) | a los 8 días (Meta reintenta hasta 7) |
| Enlaces de reserva | 30 días después de vencer |
| Sesiones de dueño y enlaces de contraseña | 7 días después de vencer |
| Citas | se conservan |

La API limpia al arrancar y cada 6 horas (`src/api/retention.ts`). En un plan que se duerme, corre cuando despierta.

**Si un cliente pide borrar sus datos:**

```powershell
npm.cmd run datos:borrar -- --celular 3XXXXXXXXX
```

Eso solo muestra qué se haría; con `--confirmar` al final lo hace y **no se puede deshacer**. Borra enlaces y registros de mensajes y anonimiza las citas en todas las barberías. Usa la base de `DATABASE_URL`: para Neon hay que ponerla en la terminal, nunca en un chat. Responder en máximo 15 días hábiles.

**Política.** `web/public/privacidad.html` (copiada de `main`, con los plazos) y sus estilos en `privacidad.css`, porque la CSP bloquea los estilos en línea.

**No cubre:** datos de cuentas de dueños activas, ni lo que guarden Meta, Google o los registros del servidor.

## Seguridad · SEC-07 (parte 1): copias de seguridad (rama `feat/sec07-respaldos`)

**Problema.** Neon (plan gratis) solo permite volver 6 horas atrás y no había ninguna copia propia ni pasos de recuperación.

**Qué hay ahora** (pasos en `docs/RESPALDOS.md`):
- `npm run db:respaldo`: `pg_dump` desde el contenedor local, cifrado con AES-256-GCM, fuera del proyecto. La copia sin cifrar no toca el disco.
- `npm run db:probar-copia`: restaura en local y compara las filas.
- `npm run db:restaurar`: recupera en una base vacía; si tiene tablas, se niega.

**Probado** con la base de pruebas local: copia, restauración con las 20 tablas coincidiendo, clave equivocada rechazada. **Probado también con una copia real de Neon `develop`** (21 tablas, todas las filas).

**Pendiente de SEC-07:** registro de acciones y proveedor de correo.

## Seguridad · SEC-07 (parte 2): registro de acciones (rama `feat/sec07-auditoria`)

**Problema.** No había forma de saber quién apagó el segundo paso, cambió el número de WhatsApp o modificó la barbería.

**Qué hay ahora:**
- Tabla `audit_log` (`db/17-audit-log.sql`): cuenta, barbería, acción, sobre qué, IP y hora. Sin contraseñas, códigos, tokens ni datos de clientes. El rol `app_user` no la puede leer.
- Se anota: alta, inicio de sesión, segundo paso (activar y desactivar), restablecer contraseña, cambios del panel y borrado de datos de un cliente.
- Solo lo que salió bien. Si anotar falla, la acción no se rompe.
- Se borra a los 12 meses; está en la política de privacidad.
- Ver: `npm.cmd run auditoria:ver -- --barberia <slug>`.

**Antes de mergear:** aplicar la migración 17 en Neon `develop`.

## Seguridad · SEC-04: la API sin el usuario dueño (rama `feat/sec04-rol-api`)

**Problema.** La API entraba como `neondb_owner`: dueño de las tablas, con `BYPASSRLS` y permiso para crear roles.

**Qué hay ahora** (pasos en `docs/USUARIO-API.md`):
- `db/18-api-user.sql`: usuario `api_user`, solo lectura y escritura de filas, miembro de `app_user`.
- Las tareas que miran todas las barberías (alta, limpieza, borrado de un cliente, enlaces) tienen la política `api_all`; sin ella no darían error, simplemente no encontrarían filas.
- Las pruebas corren con la API como `api_user`; `resetDb` usa aparte al dueño.
- La restauración de copias crea también el rol `api_user`.

**Activado en el SaaS (25 dic 2026):** migración 18 en Neon `develop`, contraseña generada desde la consola de Neon y `DATABASE_URL` de Render con `api_user` (conexión con pooler). Comprobado: inicio de sesión, cita creada y cancelada desde la agenda, y el asistente de WhatsApp. Falta en `production`, cuando se promueva a la demo.

**Visto de paso:** una respuesta de Gemini tardó 119 s en WhatsApp (no fue la base). Si se repite, poner un tiempo límite y ofrecer el enlace sin esperar.

## 2026-12-26 · SEC-10: endurecimientos (rama `feat/sec10-endurecimiento`)

**Qué se arregló:**
- Los registros del agente copiaban los argumentos y la respuesta de cada herramienta (al reservar por chat, nombre y celular). Ahora solo dicen la herramienta, el resultado y el tiempo.
- Gemini no tenía tiempo límite (se vieron 119 s y 52 s para un mensaje). Cada llamada se corta a los 25 s y el cliente recibe la disculpa de siempre.
- Un corte de la base en una conexión en reposo podía tumbar la API. Ahora se anota y sigue. Conectar tiene 10 s y cada consulta 15 s; una conexión trabada se descarta.
- La clave de verificación del webhook se compara en tiempo constante.

**Queda:** `sslmode=verify-full` en Render (sin código) y cerrar sesiones del panel sin actividad (necesita migración). Los registros viejos de Render conservan lo que ya anotaron hasta que venzan.

**Probado en el SaaS (26 dic):** Gemini respondió 503 en un intento y superó los 25 s en otro. El modelo de respaldo solo entraba con errores; ahora también entra cuando hay demora (rama `fix/gemini-respaldo-demora`), y en Render se define `GEMINI_FALLBACK_MODEL=gemini-3.5-flash-lite`. Peor caso: unos 50 s.

**Comprobado (26 dic):** reserva y cancelación por chat con el modelo de respaldo; los registros solo muestran herramienta y resultado.

**Arreglado:** el webhook descartaba avisos con contacto sin nombre de perfil (`profile.name: invalid_type`); un mensaje que llegara así se habría perdido. Ahora el nombre es opcional (rama `fix/webhook-contacto-sin-nombre`).

**`verify-full` (26 dic):** `DATABASE_URL` del SaaS en Render quedó con `sslmode=verify-full`; arranca sin el aviso de `pg` y lee la base. Falta en la demo, cuando se promueva. De SEC-10 queda cerrar sesiones sin actividad.

## 2026-12-26 · SEC-10: sesiones sin uso (rama `feat/sec10-sesiones-inactivas`)

La sesión del panel duraba 30 días aunque no se usara. Ahora también se cierra tras 7 días sin uso (`SESSION_IDLE_DAYS`); el último uso se anota como mucho una vez por hora.

**Migración `db/19-session-idle.sql`** (solo agrega `owner_sessions.last_seen_at`). Hay que aplicarla **antes** de desplegar el código. Las sesiones abiertas no se cierran al aplicarla. En un Postgres local ya creado se aplica a mano.

**SEC-10 cerrado en el SaaS (26 dic):** migración 19 aplicada en Neon `develop`, PR #74 desplegado y entrada al panel comprobada. Falta todo SEC-10 en la demo, cuando se promueva (aplicar antes la migración 19).

## 2026-12-26 · Requisitos de fidelización (rama `docs/requisitos-fidelizacion`)

`docs/REQUISITOS.md`: ficha del cliente, promociones configurables por barbería, sellos, calificación y factura. `CLAUDE.md`: reglas para seguir desde otra herramienta.

## 2026-12-26 · Plan de R1: ficha e historial del cliente (rama `docs/plan-r1`)

`docs/PLAN-R1.md`: ocho partes con su PR, pruebas, migraciones (`db/20-clients.sql`, `db/21-walk-in.sql`) y agente. Decisiones: dueño y empleado editan fichas, cumpleaños sin año, y la autorización de datos se anota con fecha, canal y versión de la política. Las fichas creadas desde citas anteriores quedan sin autorización hasta la siguiente reserva. **Pendiente:** que un especialista en Ley 1581 lo valide antes de tener clientes reales.

## 2026-12-26 · R1, parte 1: política de privacidad y aviso en la web (rama `feat/r1-privacidad-web`)

Hecha por Antigravity y revisada por Claude.
- `web/public/privacidad.html`: ficha del cliente (nombre, celular, cumpleaños con día y mes), historial, cómo se autoriza (al confirmar en la web o en WhatsApp, o diciéndolo en el local) y que el borrado elimina la ficha. Fecha: 26 de diciembre de 2026, que será `PRIVACY_VERSION` en la parte 3.
- `ReviewStep.tsx`: "Al confirmar aceptas la política de privacidad" debajo del botón, con enlace en otra pestaña.
- Comprobado: `tests/retention.test.ts`, `typecheck` y `build` de `web/`; paso 4 en móvil y escritorio con los cinco temas.
- Para el especialista: la política no dice que las fichas se arman también con citas anteriores.

## 2026-12-26 · R1, parte 2: aviso en WhatsApp (rama `feat/r1-privacidad-whatsapp`)

Hecha por Codex y revisada por Claude.
- Quien reserva por chat ve la política antes de confirmar. El agente pasa la herramienta al asistente para distinguir la reserva de la cancelación. El enlace usa el dominio de reservas.
- `tests/whatsapp.assistant.test.ts` cubre reserva, cancelación, ausencia de enlace y resumen largo. Pasaron las 489 pruebas, la comprobación de tipos y la compilación.
- En el simulador con Gemini simulado y Postgres temporal se verificaron los dos mensajes y los estados de la cita. La parte 3 registrará la autorización.

## 2026-12-27 · R1, parte 3: fichas, autorización y borrado (rama `feat/r1-clientes-base`)

Hecha por Codex y revisada por Claude.
- `db/20-clients.sql` agrega la ficha por barbería y celular. El trigger enlaza las citas nuevas, conserva el nombre real y evita duplicados aunque dos reservas lleguen juntas. La clave compuesta impide enlazar una ficha de otra barbería.
- Web y WhatsApp fijan el canal en el servidor. Solo se registra la primera autorización y se revierte si falla la transacción. El esquema de MCP y del modelo descarta el canal.
- `datos:borrar` informa cuántas fichas se eliminarían. Al confirmar, desenlaza y anonimiza las citas y borra las fichas en la misma transacción.
- La base local habitual estaba vacía. En una copia local con 42 citas ficticias de dos barberías, la migración creó 10 fichas y enlazó 36 citas. Las 6 anonimizadas quedaron sin enlace. Ninguna ficha recibió autorización retroactiva.
- Corrección tras la revisión. La limpieza de la demo elimina las fichas 399… que quedan sin citas. La prueba en Postgres comprueba que sobreviven la ficha con una cita reciente y la ficha ajena a la demo sin citas.
- `src/api/privacy.ts` reúne la versión de la política y los canales de autorización sin importar otros módulos. Así `db.ts` ya no depende de `retention.ts`.
- Pasaron TypeScript, la compilación y Jest (509/509 pruebas, 39 archivos). Sin cambios en Neon. Pendientes la validación legal y el despliegue coordinado de la migración y el código de borrado.

## 2026-12-27 · R1, parte 4: API de clientes (rama `feat/r1-clientes-api`)

Hecha por Codex y revisada por Claude.
- `panel.routes.ts` y `clients.service.ts` permiten buscar, consultar, crear y corregir fichas a dueños y empleados. La búsqueda usa POST para mantener nombres y celulares fuera de la URL. Las consultas pasan por `withShop`.
- `contract.ts` valida el día y el mes, incluida la fecha del 29 de febrero. Crear exige autorización. Al corregir, registrar el cumpleaños requiere autorización previa o concedida en ese momento. Se conserva la primera y el celular queda fijo.
- La restricción única de la parte 3 resuelve las altas simultáneas. La API responde 409 a la duplicada. Las acciones `client.create` y `client.update` llevan el id de la ficha en `target`.
- Pasaron los tipos y las compilaciones de raíz y web, y Jest (518/518 pruebas, 40 archivos) en `r1_clientes_api_codex_test`. En la primera ejecución, una prueba de confirmación de WhatsApp superó los cinco segundos. Pasó al repetir la suite completa con el mismo límite. Vite avisó que el archivo JavaScript principal minificado pesa 624,93 kB. Sin nuevas migraciones ni cambios en Neon.

## 2026-12-27 · R1, parte 5. Clientes e historial en el panel (rama `feat/r1-clientes-panel`)

Hecha por Codex y revisada por Claude.
- Se agregó Clientes al menú lateral y a «Más» en el celular. La lista y la ficha comparten el formato del celular con la agenda. La ficha y el detalle de cita usan los mismos botones para llamar y abrir WhatsApp.
- La búsqueda espera 300 ms y conserva los resultados anteriores de la misma barbería. Se probaron en la API los formatos `300 123 4567` y `300-123`.
- Pasaron `npx tsc --noEmit`, `npm test` (518/518 pruebas en 40 archivos con `r1_clientes_panel_codex_test`) y `npm run build`. En `web/` pasaron `npm run typecheck` y `npm run build`. Vite avisó que el JavaScript principal minificado pesa 633,71 kB.
- En Edge se verificaron la lista, la ficha y la navegación móvil con datos ficticios locales. A 390 × 844 y 1280 × 800 no hubo desplazamiento horizontal. Se simularon demoras y errores de la API. Sin cambios en Neon.

## 2026-12-27 · R1, parte 6. Crear y corregir fichas en el panel (rama `feat/r1-clientes-editar`)

Hecha por Codex y revisada por Claude.
- `ClientSheet.tsx` usa los componentes del panel y valida con `NewClientBody` y `UpdateClientBody`. El alta acepta espacios y guiones en el celular. La edición conserva el número y la primera autorización. Guardar actualiza la ficha y las búsquedas.
- Se corrigieron el mensaje de id inválido y el conteo de las 20 fichas recientes. Se agregaron las cuatro rutas de clientes a MSW y se ajustaron los correos ficticios a `@example.invalid`.
- Pasaron `npx tsc --noEmit`, `npm test` (518/518 pruebas en 40 archivos, Postgres local `r1editarcodex6_test`) y `npm run build`. En `web/` pasaron `npm run typecheck` y `npm run build`. Vite avisó que el JavaScript principal minificado pesa 639,16 kB.
- En Edge se probaron altas, correcciones, validaciones y los dos ajustes de la parte 5 con la API local a 390 × 844 y 1280 × 800. Se verificaron los campos enviados por PATCH y el flujo con MSW. Sin cambios en la API del servidor, migraciones ni acceso a Neon.
- Ajuste móvil de la ficha. «Editar» mide 44 px de alto, el celular de solo lectura se ve atenuado y los iconos de Llamar y WhatsApp conservan 16 × 16 px en la ficha y en la agenda. Pasaron el chequeo de tipos y la compilación web.

## 2026-12-27 · R1, parte 7. Reconocer al cliente al agendar (rama `feat/r1-reconocer-cliente`)

Hecha por Codex y revisada por Claude.

- El panel busca por celular, propone el nombre y muestra la última visita. Si falla la consulta se puede seguir agendando. La hoja de cita enlaza al historial sin quitar espacio a los botones de contacto. Se acortaron las opciones vacías de cumpleaños.
- Solo `PanelBookingBody` admite `consent: true`. La ruta lo convierte en `consentSource: "panel"`. Las pruebas cubren el contrato, la versión, la omisión del campo, el rechazo de `false`, una autorización web previa y un cruce de horario. MSW solo simula la creación de reservas por sesión pública.
- Pasaron `npx tsc --noEmit` y `npm run build` en la raíz. En `npm test` pasó todo salvo una prueba del límite de intentos de inicio de sesión que superó los 5 segundos. Al repetir con `npm test -- --testTimeout=30000` en Postgres local `r1reconocercodex7b_test` pasaron 522/522 pruebas en 40 archivos. En `web/` pasaron `npm run typecheck` y `npm run build`. Vite avisó del tamaño del JavaScript principal minificado (640,92 kB).
- En Edge a 360 × 780, 390 × 844 y 1280 × 800 se comprobaron el cambio de celular, el nombre manual y el sugerido, clientes conocidos con y sin autorización, el historial y los selectores de cumpleaños. Con la API local se guardaron nueve citas ficticias. Las tres con casilla marcaron fuente `panel` y versión `2026-12-26`. Las tres sin marcar y las tres con error 503 simulado en la búsqueda quedaron sin autorización. Sin migraciones ni acceso a Neon.

## 2026-12-27 · R1, parte 8. Cliente de paso (rama `feat/r1-cliente-de-paso`)

Hecha por Codex y revisada por Claude. Migración 21 aplicada en Neon `develop` el 28 dic 2026 con respaldo previo (`develop-respaldo-antes-21`); conteos sin cambios.

- `db/21-walk-in.sql` solo quita `NOT NULL` de `appointments.client_phone`. En una copia local con 01–20, la 21 conservó todas las columnas de las 4 citas y 2 fichas. Una cita adicional con celular nulo quedó sin ficha. El resultado fue de 5 citas y 2 fichas.
- El contrato del panel admite `walkIn: true` con nombre opcional de 2 a 60 caracteres y rechaza celular o autorización en ese modo. `ReservarCitaArgs` sigue igual. Se comprobaron los cruces, la agenda, la cancelación, «No vino», el registro de creación, las demás entradas y el borrado por celular. MSW sigue sin simular la creación de citas del panel.
- Pasaron `npx tsc --noEmit`, `npm run build` y `npm test -- --testTimeout=30000` (528 pruebas en 40 archivos con `r1p8codex_test`). En `web/` pasaron `npm run typecheck` y `npm run build`. Vite avisó del tamaño del JavaScript principal minificado (643,52 kB).
- En Chromium con la API local se revisaron ambas modalidades, el detalle, el día, la semana y las ausencias del barbero. Los avisos solo ofrecen llamar cuando hay celular. Las 12 capturas de 360 × 780 y 1280 × 800 están en `.playwright-mcp/r1p8/`. El documento tuvo 0 px de desbordamiento horizontal en todas.
- Se cerraron los servidores y se eliminaron las bases temporales. Neon queda pendiente de Claude con permiso del dueño.

## 2026-12-28 · Agenda diaria. Citas cortas (rama `fix/agenda-citas-cortas`)

Hecha por Codex y revisada por Claude.

- `DayView.tsx` mantiene la escala de 1,2 px por minuto. Cada tarjeta deja 1 px libre arriba y abajo. Se quitó la altura mínima que hacía que una cita de 20 minutos tapara la siguiente.
- La tarjeta muestra dos líneas si caben, una línea centrada si el turno es corto y solo la hora de inicio en turnos de 10 minutos. Conserva el título y abre el detalle. «No vino» aparece junto a la hora en la línea compacta y las canceladas siguen tachadas.
- En `web/` pasaron `npm run typecheck` y `npm run build`. Vite avisó del tamaño del JavaScript principal minificado (643,76 kB).
- En Chromium con API local y datos ficticios se probaron ocho citas consecutivas del mismo barbero, incluidas las de 9:00, 9:20 y 9:40, una de paso, una cancelada y una marcada «No vino». A 360 × 780 y 1280 × 800 se midieron 2 px de separación y 0 px de desbordamiento horizontal del documento. Las citas de 9:20 y 12:00 abrieron el detalle correcto. Capturas en `.playwright-mcp/agenda-cortas/`.
- Pendiente menor (revisión de Claude): una cita de 10 minutos mide unos 10 px y en el celular cuesta tocarla. Hoy ningún servicio dura 10 minutos.

## 2026-12-28 · Plan R2. Promociones (rama `docs/plan-r2`)

Hecho por Claude y aprobado por el dueño.

- Después de probar R1 en `develop` se borró la rama de respaldo de Neon `develop-respaldo-antes-21`. Quedan solo `develop` y `production`.
- [`PLAN-R2.md`](./PLAN-R2.md): promociones que arma el dueño combinando condición, premio, servicios, barberos y vigencia. Una visita cuenta cuando se cobra la cita. Los sellos se calculan con los cobros. El panel sugiere y la persona decide.
- Se comparó con una lista de ideas de otras barberías. Se agregaron a R2 el filtro por barbero, el precio final fijo, la anticipación, los sellos por servicio, los resultados por promoción y el precio con descuento en la web para las promociones de calendario. Tiqueteras, códigos y referidos, citas con varios servicios y membresías quedan como requisitos aparte.
- Decisiones D1 a D7 aprobadas tal como se propusieron.

## 2026-12-28 · R2, parte 1. Política de privacidad: promociones (rama `feat/r2-privacidad`)

Hecha por Antigravity y revisada por Claude (528/528 pruebas también en una base aparte).

- `web/public/privacidad.html`: fecha actualizada a `28 de diciembre de 2026`; se agregaron lo que se paga en cada visita (precio, descuento y promoción usada), la finalidad de beneficios y promociones según visitas y cumpleaños, el ajuste al párrafo sobre publicidad y mensajes promocionales, la nota en autorización sobre beneficios que dependen de la persona, el plazo de conservación de pagos y promociones usadas («mientras la barbería use el servicio») y la pérdida del avance en promociones al borrar la ficha. Sin cambios en los plazos de 8 y 30 días, proveedores, contacto ni `privacidad.css`, y sin estilos en línea.
- `src/api/privacy.ts`: `PRIVACY_VERSION = "2026-12-28"`.
- Comprobado: `npx tsc --noEmit`, `npm run build` (`dist\server.js` 222,6 kB, `dist\mcp.js` 22,0 kB) y `npm test -- --testTimeout=30000` (40/40 suites, 528/528 pruebas en la base local `r2privacidad_test`). En Chrome headless se revisó `/privacidad.html` a 360 × 780 y 1280 × 800 sin desbordamiento horizontal y el paso 4 de la reserva (`mafia`, 360 × 780), confirmando que el enlace abre la versión del 28 de diciembre de 2026 (HTTP 200). Capturas en `.playwright-mcp/r2p1/`. Saltos de línea CRLF y `git diff --check` sin avisos.
- Pendiente para el especialista en Ley 1581: si las autorizaciones dadas con la versión anterior cubren la finalidad nueva o hay que pedirlas otra vez. No se cambiaron los avisos de la web ni de WhatsApp (ya enlazan a la página).

## 2026-12-28 · R2, parte 2. Cobrar una cita (rama `feat/r2-cobrar`)

Hecha por Codex y revisada por Claude (536/536 pruebas también en una base aparte).

- La migración 22 crea `appointment_charges` con una fila por cita y aislamiento por barbería. Las acciones de cobrar, anular, cancelar y marcar «No vino» bloquean la misma cita. El registro de acciones guarda el id de la cita.
- Dueño y empleado cobran el precio reservado desde que empieza el turno. Solo el dueño puede anular. La agenda y la ficha identifican los cobros, las visitas cuentan citas cobradas y el Inicio separa los ingresos esperados de los cobros del día en Bogotá.
- Pasaron TypeScript y las compilaciones de la raíz y de `web/`, además de 536 pruebas en 40 suites de Jest con Postgres local. Vite avisó del tamaño del archivo principal. Se comprobaron las simulaciones de MSW y 9 vistas por tamaño con la API local. Las 18 capturas están en `.playwright-mcp/r2p2/`, sin desbordamiento horizontal.
- En una copia local con datos ficticios, aplicar solo `db/22-charges.sql` conservó las 4 citas y 2 fichas completas y dejó 0 cobros. Claude la aplicó en Neon `develop` con permiso del dueño, después de crear la rama de respaldo `develop-respaldo-antes-22`, y la registró en `schema_migrations` en la misma transacción. Las 10 citas y 3 fichas conservaron el mismo hash; la tabla tiene RLS, sus 2 políticas y 0 cobros. `production` no se tocó.

## 2026-12-28 · R2, parte 3. API de promociones (rama `feat/r2-promociones-api`)

Hecha por Codex y revisada por Claude.

- La migración 23 añade el interruptor apagado por defecto, la tabla de promociones con RLS y la referencia desde los cobros. Retira el permiso de borrado que la migración 18 concede por defecto a `api_user`.
- El dueño crea, reemplaza, pausa, apaga y reactiva promociones. El empleado puede consultar la lista. Las acciones quedan en el registro y `/auth/me` incluye el ajuste por barbería. El contrato genera el resumen con los nombres actuales del catálogo.
- Pasaron TypeScript y las compilaciones de la raíz y de `web/`, y 557 pruebas en 42 suites con Postgres local. Se aisló el barbero de prueba para que cambiar su nombre no afecte a la agenda. MSW respondió a las cinco rutas. Vite avisó del tamaño del archivo principal.
- Aplicar solo la migración 23 en una copia local conservó las 4 citas, 2 fichas y 3 cobros. Claude la aplicó en Neon `develop` con permiso del dueño, después de crear la rama de respaldo `develop-respaldo-antes-23`, y la registró en `schema_migrations` en la misma transacción. Las 10 citas, 3 fichas y 0 cobros conservaron el mismo hash; la tabla tiene RLS, 2 políticas, 16 `CHECK` y ningún permiso de borrado, y el interruptor quedó apagado. `production` no se tocó.
- Para que el dueño pueda probar el cobro un lunes sin barberos en turno, Claude agregó en Neon `develop` la cita de paso A011 «Prueba de cobro» (Carlos, corte, 28 dic de 5:50 a 6:20 p. m.).

## 2026-12-28 · Agenda. Estado de las citas y del cobro (rama `fix/agenda-estado-cobro`)

Hecha por Codex y revisada por Claude.

- El día, la semana, el detalle y la ficha usan `estadoVisual`. Las cobradas se muestran en verde con la marca de cobro. Las reservadas que terminan sin cobro llevan borde dorado discontinuo. La leyenda comparte los estilos del día. Cada tarjeta identifica el estado en el título y el nombre accesible.
- La línea roja y las etiquetas siguen un reloj común. En las columnas estrechas de la semana, la etiqueta pasa debajo de la hora. El día conserva los tamaños y el relleno de las tarjetas cortas. La regla vive en `visualStatus.ts`, sin React, y `status.tsx` solo dibuja la etiqueta. Así la prueba de la raíz la importa como a `metrics.ts`. Un primer intento activó TSX en el `tsconfig.json` raíz y en Jest; pasó en local porque `web/node_modules` existe, pero el typecheck de GitHub Actions falló sin React. Claude lo corrigió separando la lógica y revirtiendo esa configuración.
- Pasaron `npx tsc --noEmit`, `npm test -- --testTimeout=30000` (561 pruebas en 43 suites con Postgres local) y `npm run build`. En `web/` pasaron `npm run typecheck` y `npm run build`. Vite avisó del tamaño del archivo principal.
- Se probaron los cinco estados con MSW a 360 × 780 y 1280 × 800. La hoja abierta pasó de «Reservada» a «Por cobrar» al finalizar la cita. Las tarjetas de 20 y 10 minutos midieron 22 y 10 px. La de 10 minutos conserva solo bordes laterales. Las 12 capturas de `.playwright-mcp/agenda-estados/` tienen 0 px de desbordamiento horizontal.

## 2026-12-28 · R2, parte 4. Promociones en el panel (rama `feat/r2-promociones-panel`)

Hecha por Codex y revisada por Claude.

- El dueño enciende las promociones en Ajustes y las administra desde el menú lateral o Más. El empleado puede consultar las activas, pausadas y apagadas. La hoja permite empezar con Sellos, Cumpleaños o en blanco y verificar la frase antes de guardar.
- La lógica del formulario se prueba sin React. Se reutilizaron el contrato, la frase de la API y los días de Barberos. Se completaron los catálogos simulados que usa la hoja. La API y el contrato quedaron intactos.
- Pasaron los chequeos de tipos y las compilaciones de raíz y web, 570 pruebas en 44 suites con PostgreSQL local y `git diff --check`. Vite avisó del tamaño del archivo principal. El compilador de la raíz sigue sin cargar React ni TSX.
- En la API local se comprobaron ambos roles, los cambios de estado, la creación y edición, los errores, la selección inactiva y el interruptor sin recargar. Las 38 capturas de `.playwright-mcp/r2p4/` tienen 0 px de desbordamiento horizontal a 360 × 780 y 1280 × 800. Se usaron las fuentes de reserva del tema con las solicitudes externas bloqueadas.
- Ajustes de la revisión: la tarjeta de promociones pasa debajo de WhatsApp y "Apagar" usa el estilo de peligro.

## 2026-12-28 · R2, parte 5. Motor de promociones (rama `feat/r2-motor`)

Hecha por Codex y revisada por Claude. Es la primera parte encargada por Orca.

- `promotionsFor` (`src/api/promotions.engine.ts`) decide qué promociones le tocan a una cita y explica por qué, sin consultar la base. `GET …/appointments/:id/promotions` reúne los datos y lo llama. Dueño y empleado pueden consultarlo. Responde vacío con el interruptor apagado o si la cita ya se cobró, se canceló o fue «No vino».
- Reglas que el dueño confirmó durante la parte:
  - Gana la de mayor descuento y, si empatan, la creada primero.
  - El 29 de febrero se celebra el 28 en los años comunes.
  - Las fechas son de Bogotá y se toman del inicio de la cita.
  - Por defecto, el premio de sellos llega en la visita siguiente a la N, la visita del canje no suma sello y cada sello vence por separado.
  - Un cliente de paso puede usar una promoción de calendario aunque tenga tope por cliente.
- El dueño pidió que cada barbería elija sus reglas. El motor ya acepta cinco opciones con valor por defecto. Guardarlas y mostrarlas en el panel queda para la parte 10 del plan, aprobada el mismo día.
- Pasaron `npx tsc --noEmit`, `npm run build` y 594 pruebas en 45 suites, tanto en la base de Codex como en la de Claude (`revision_motor_test`). El compilador de la raíz no carga React ni TSX. En `web/` pasaron `npm run typecheck` y `npm run build`. CRLF y `git diff --check` limpios. Sin pantallas ni capturas: esta parte no cambia la interfaz.

### Revisión de seguridad (parte 5)

- **Sin hallazgos altos ni medios.** La ruta usa `withShop` y RLS, y filtra cada consulta por `shop_id` con parámetros. Una cita de otra barbería da 404 aunque tenga el mismo código. Sin autorización, no se lee el historial de visitas del cliente.
- **Bajo.** El motivo de la promoción de cumpleaños muestra la fecha («Celebra su cumpleaños el 31 de diciembre») a quien cobra, incluido el empleado. El empleado ya ve esa fecha en la ficha. Se deja así.
- **Bajo.** Por defecto, quien reserva como cliente de paso no tiene tope por cliente en promociones de calendario, porque no hay ficha donde contar. Alguien podría aprovecharlo reservando varias veces sin dar su teléfono. El tope total sigue aplicando, y la parte 10 permitirá cambiar la opción a «No puede».

## 2026-12-29 · R2, parte 10. Reglas que elige el dueño en cada promoción (rama `feat/r2-reglas-promocion`)

Hecha por Codex y revisada por Claude.

- `db/24-promotion-options.sql`, aditiva: cinco columnas en `promotions` con el comportamiento anterior como valor por defecto, más `CHECK` de valores y de coherencia. Las promociones existentes no cambian.
- El dueño puede elegir, por promoción:
  - cuándo llega el premio de sellos;
  - si la visita del canje suma sello;
  - si los sellos vencen por separado o todos juntos;
  - si una promoción de calendario con tope por cliente aplica a clientes de paso;
  - cómo se redondea un descuento en porcentaje.
- El contrato valida cada opción con su condición y su premio, y la base repite esas reglas. El motor ya no tiene valores opcionales: los lee de la base. La frase de resumen solo menciona lo que cambia.
- En la hoja, «Más reglas» aparece cerrado y solo con las opciones que aplican. Si una opción deja de aplicar, vuelve a su valor por defecto. La lista muestra «Con ficha» cuando una promoción de calendario excluye clientes de paso.
- Pasaron `npx tsc --noEmit`, `npm run build` y 601 pruebas en 45 suites, en la base de Codex y en la de Claude (`revision_reglas_test`). El compilador de la raíz no carga React ni TSX. En `web/` pasaron `npm run typecheck` y `npm run build`. CRLF y `git diff --check` limpios. Claude revisó las capturas a 360 y 1280 px con el bloque abierto y cerrado.
- Codex probó la migración en Postgres local con datos: las promociones conservaron sus datos y recibieron los valores por defecto, y `app_user` y `api_user` tienen permiso sobre las columnas nuevas.
- Con permiso del dueño, Claude aplicó la 24 en Neon `develop` en una transacción junto con su registro en `schema_migrations`, después de crear el respaldo `develop-respaldo-antes-24`. Verificado: cinco columnas `NOT NULL` con su valor por defecto y permisos de lectura, inserción y actualización para `app_user` y `api_user`. `develop` aún no tenía promociones. `production` no se tocó.

### Revisión de seguridad (parte 10)

- **Sin hallazgos altos, medios ni bajos.** No hay rutas nuevas: se guardan por las mismas rutas del dueño, con `withShop`, RLS y parámetros. Las opciones se validan en el contrato y en la base, así que una combinación incoherente no se guarda aunque llegue directo a la API.
- El hallazgo bajo de la parte 5 sobre clientes de paso queda mitigado: el dueño puede elegir que no apliquen. El valor por defecto sigue siendo «Sí», como pidió el dueño.

## 2026-12-29 · R2, parte 6. Cobrar con descuento (rama `feat/r2-cobrar-descuento`)

Hecha por Codex y revisada por Claude. Sin migración.

- `POST …/charge` acepta `{ promotionId }` opcional. Sin cuerpo cobra el precio completo, como antes.
- Con promoción, todo pasa en la misma transacción:
  - se bloquea la cita y luego la promoción (`FOR UPDATE`);
  - se vuelve a calcular el motor con la misma función que usa la consulta;
  - si la promoción ya no aplica, responde 409 `PROMOTION_UNAVAILABLE`;
  - si aplica, guarda el descuento, el total y la frase de ese momento.
- La cita cobrada muestra el precio anterior y la frase guardada, aunque después se edite la promoción.
- Dueño y empleado pueden cobrar con descuento. Solo se aplica una promoción (D4).
- En el detalle viene elegida la de mayor descuento, con su motivo. Se puede elegir otra o «Sin descuento», y el botón muestra el total final. Ante el 409 se avisa y se vuelve a consultar. Si la consulta falla, se puede cobrar sin descuento.
- **Corrección en la revisión.** El motor y la consulta solo contaban los cobros anteriores a la hora de inicio de la cita. Con dos citas seguidas del mismo cliente (corte 10:00, barba 10:30) cobradas al final, la barba volvía a ofrecer el premio de sellos o «Primera visita» ya canjeados en el corte. Ahora se cuentan todos los cobros del cliente menos el de la propia cita. Esto corrige también la parte 5.
- Pasaron `npx tsc --noEmit`, `npm run build` y 609 pruebas en 46 suites, en la base de Codex y en la de Claude (`revision_descuento_test`). El compilador de la raíz no carga React ni TSX. En `web/` pasaron `npm run typecheck` y `npm run build`. CRLF y `git diff --check` limpios. Claude revisó las capturas a 360 y 1280 px: sugerencia, «Sin descuento», aviso de promoción no disponible y cita cobrada.

### Revisión de seguridad (parte 6)

- **Sin hallazgos altos.** El servidor nunca confía en el descuento que manda el panel: solo recibe el id de la promoción y calcula el importe. Una promoción de otra barbería se busca con `shop_id` y da 409 sin guardar nada. El cuerpo es estricto: un campo de más da 400.
- **Medio, corregido en la revisión.** Doble canje de sellos o «Primera visita» en citas seguidas del mismo cliente (ver arriba). Una prueba cubre cada caso.
- **Bajo.** El registro de acciones guarda el cobro con el id de la cita, pero no qué promoción se aplicó. El dato sí queda en el cobro, junto a quién cobró. Se deja así.

## 2026-12-29 · R2, parte 7. Avance del cliente en su ficha (rama `feat/r2-avance-ficha`)

Hecha por Codex y revisada por Claude. Sin migración.

- `ClientDetail` suma `promotions`: por cada promoción activa de sellos, cuántos lleva, cuántos necesita, si ya puede canjear y cuándo vence el sello más antiguo o la tarjeta. Por cada promoción de cumpleaños, la fecha y la ventana, si está en curso o empieza en los próximos 30 días.
- El motor tiene una función pura nueva, `clientProgress`. Comparte con el cobro el conteo de sellos, la ventana de cumpleaños y la consulta de visitas, así que la ficha y el cobro siempre dan el mismo número.
- Sin autorización o con el interruptor apagado, la lista viene vacía y no se leen los cobros. Las visitas y el historial de R1 no cambian.
- La ficha tiene una sección «Promociones» con una línea por promoción. En «Nueva cita», al reconocer un cliente autorizado, aparece el dato más útil: premio listo, cumpleaños en curso o sellos.
- `promotionRewardSummary` sale de `promotionSummary` para dar el premio en corto. La frase completa no cambia.
- Las simulaciones tienen tres fichas: sellos a medias con cumpleaños próximo, premio listo y sin autorización. La ruta simulada de horarios ahora responde también al panel. Se comprobó que la web de reservas sigue recibiendo los suyos.
- **Corrección en la revisión.** La ficha decía «La tarjeta vence el 1 de diciembre» el 29 de diciembre, y parecía vencida. Ahora las fechas de otro año llevan el año.
- Pasaron `npx tsc --noEmit`, `npm run build` y 622 pruebas en 48 suites, en la base de Codex y en la de Claude (`revision_avance_test`). El compilador de la raíz no carga React ni TSX. En `web/` pasaron `npm run typecheck` y `npm run build`. CRLF y `git diff --check` limpios. Claude revisó las capturas a 360 y 1280 px.

### Revisión de seguridad (parte 7)

- **Sin hallazgos altos ni medios.** La consulta va con `withShop` y RLS. Pedir la ficha desde otra barbería da 404 (hay prueba).
- **Bajo, aceptado.** El empleado ve el avance igual que el dueño. Ya veía el cumpleaños y las visitas, y lo necesita para atender.
- Una prueba confirma que sin autorización o con el interruptor apagado no se consulta el historial de cobros.

## 2026-12-29 · R2, parte 8. Resultados por promoción (rama `feat/r2-resultados`)

Hecha por Codex y revisada por Claude. Sin migración.

- `GET …/promotions/results?from&to`, solo dueño: por promoción, usos, total descontado, total cobrado y clientes nuevos. Los dos días van incluidos, en hora de Bogotá, con un máximo de 92 días.
- Las cifras salen de lo guardado en cada cobro, así que editar la promoción no las cambia. Anular un cobro borra su fila, así que deja de contar.
- Un cliente es nuevo si ese cobro con la promoción es el primero de su ficha en la barbería, con o sin descuento. Si dos cobros tienen la misma hora, desempata el id de la cita. Los clientes de paso cuentan en usos y montos, pero no como nuevos.
- En la lista de promociones, el dueño elige «Este mes», «Mes pasado» o «Últimos 90 días» y ve una línea por promoción, o «Sin usos en este periodo». El empleado no ve la línea ni puede consultar la ruta. Cobrar y anular actualizan las cifras.
- Pasaron `npx tsc --noEmit`, `npm run build` y 626 pruebas en 49 suites, en la base de Codex y en la de Claude (`revision_resultados_test`). En la base de Codex, la primera vuelta tuvo el tiempo de espera conocido de `whatsapp.shops.test.ts`. El compilador de la raíz no carga React ni TSX. En `web/` pasaron `npm run typecheck` y `npm run build`. CRLF y `git diff --check` limpios. Claude revisó las capturas a 360 y 1280 px.

### Revisión de seguridad (parte 8)

- **Sin hallazgos altos ni medios.** La ruta usa `ownerOnly` (el empleado recibe 403, con prueba). La consulta va con `withShop`, RLS y `shop_id`. Otra barbería recibe una lista vacía (con prueba). Las fechas se validan con Zod antes de llegar a la consulta, y van como parámetros, no pegadas al SQL.
- **Bajo, aceptado.** La consulta de clientes nuevos busca cobros anteriores por cliente. Con el índice `(shop_id, charged_at)` y un máximo de 92 días alcanza para el volumen de una barbería; si crece mucho, se puede agregar un índice por cliente.

## 2026-12-29 · R2, parte 9. Precio con descuento en la web de reservas (rama `feat/r2-precio-web`)

Hecha por Codex y revisada por Claude. Requiere la migración 25.

- La migración 25 agrega a `appointments` la oferta mostrada al reservar: promoción, frase y descuento. Los tres van juntos o ninguno, y el descuento queda entre 1 y el precio. Aplicada y registrada en Neon `develop` el 29 dic 2026, con respaldo previo (`develop-respaldo-antes-25`); las 11 citas siguen con los campos vacíos.
- `GET /slots` de la web suma `offers`: por cada hora libre, la mejor promoción de calendario («siempre» o «anticipación»). Las personales nunca salen, y con el interruptor apagado no sale ninguna. El agente, el MCP y el panel siguen recibiendo solo las horas.
- Al reservar con el enlace de WhatsApp, el servidor vuelve a calcular la oferta en la misma transacción, con la ficha enlazada por el teléfono, así que revisa el tope por cliente. El cuerpo rechaza precio, promoción o descuento. La confirmación muestra lo guardado, no lo que mostraba la hora.
- En la web, las horas con descuento llevan una etiqueta y la hora elegida muestra el precio final con el anterior tachado, también en el resumen y en la confirmación. Los iconos de la confirmación pasaron de emojis a Lucide. El mensaje de WhatsApp no cambia.
- Al cobrar, la oferta guardada se respeta aunque la promoción se edite, se pause, se agote o se apague el interruptor (decisiones del 29 dic 2026). Si hoy aplica un descuento mayor, se sugiere ese, sin sumar. `charge.usedOfferedPromotion` dice si se cobró con la promoción ofrecida, y el detalle avisa cuando no.
- Las promociones simuladas arrancan encendidas para ver las ofertas en la simulación.
- Pasaron `npx tsc --noEmit`, `npm run build` y 637 pruebas en 51 suites, en la base de Codex y en la de Claude (`revision_precio_test`). El compilador de la raíz no carga React ni TSX. En `web/` pasaron `npm run typecheck` y `npm run build`. CRLF y `git diff --check` limpios. Claude revisó las capturas a 360 y 1280 px en varios temas.
- **Mejora pendiente.** El panel toma la frase del aviso de `web/src/wizard/offer.ts`. Conviene moverla a un lugar compartido.

### Revisión de seguridad (parte 9)

- **Sin hallazgos altos ni medios.** El navegador no decide el precio: el cuerpo de la reserva rechaza precio, promoción y descuento, y el servidor calcula la oferta. Las consultas van con `withShop` y `shop_id`, y la promoción guardada tiene llave foránea con la barbería. Hay prueba de que otra barbería no recibe ofertas.
- **Bajo, aceptado.** La web pública muestra el nombre y el monto de las promociones de calendario. Es lo buscado: el cliente las ve antes de reservar. Las personales nunca salen.

## 2026-12-29 · R3, parte 1. Descuento puntual en la API (rama `feat/r3-descuento-api`)

Hecha por Codex y revisada por Claude. Requiere la migración 26.

- La migración 26 agrega a `appointment_charges` el motivo del descuento puntual (`manual_reason`, de 3 a 120 caracteres). La base impide que un cobro tenga motivo y promoción a la vez, o motivo sin descuento. Aplicada y registrada en Neon `develop` el 29 dic 2026, con respaldo previo (`develop-respaldo-antes-26`); los 2 cobros siguen iguales, con el motivo vacío.
- `POST …/charge` acepta `manualDiscount: { kind: "percent" | "amount", value, reason }`. Solo el dueño (D1): el rol sale de la sesión y un empleado recibe 403 sin que se toque la cita. Con las promociones apagadas, 409 `DISCOUNTS_OFF`. Con promoción y descuento puntual juntos, 400.
- El servidor calcula el monto con el precio guardado en la cita, con el porcentaje redondeado hacia abajo al peso. Si queda por debajo de un peso (incluido un servicio gratis) o supera el precio, 422 `INVALID_DISCOUNT` (acordado con Codex durante la parte).
- El motivo se cuenta igual que en Postgres (un emoji es un carácter) y no admite el carácter nulo.
- El total del cobro se calcula siempre como precio menos descuento, igual que exige la base.
- `PanelAppointment.charge.manualReason` devuelve el motivo. `GET …/promotions/results` suma `manual: { uses, discountCOP, totalCOP }` en la misma consulta, sin clientes nuevos.
- Un cobro con descuento puntual suma sello y no reinicia la tarjeta: el motor ya lo trataba así.
- Las simulaciones siguen las mismas reglas, tienen un rol simulado y la cita A011, cobrada con 15 % y el motivo «Cliente frecuente».
- Pasaron `npx tsc --noEmit`, `npm run build` y 646 pruebas en 51 suites, en la base de Codex y en la de Claude (`revision_puntual_test`). El compilador de la raíz no carga React ni TSX. En `web/` pasaron `npm run typecheck` y `npm run build`. CRLF y `git diff --check` limpios. Sin capturas: esta parte no cambia pantallas.

### Revisión de seguridad (parte 1 de R3)

- **Sin hallazgos altos ni medios.** El servidor no confía en el monto: recibe tipo, valor y motivo, y calcula. El rol viene de `shop_members`, no del cuerpo. Las consultas van con `withShop` y `shop_id`, y otra barbería recibe 404 (con prueba).
- **Bajo, aceptado.** El interruptor se lee sin bloqueo dentro del cobro. Si el dueño lo apaga en el mismo instante en que cobra, ese cobro podría salir con descuento puntual. Es casi imposible y lo da el propio dueño.
- **Bajo, para la parte 2.** El motivo es texto libre. El panel debe recordar no escribir datos personales del cliente (D4).

## 2026-12-29 · R3, parte 2. Descuento puntual en el panel (rama `feat/r3-descuento-panel`)

Hecha por Codex y revisada por Claude. Sin migración.

- Al cobrar, el dueño ve «Descuento puntual» entre las promociones sugeridas y «Sin descuento». Aparece aunque no haya sugerencias o falle la consulta. No aparece para el empleado ni con las promociones apagadas.
- Al elegirlo, se escoge % o $, se escribe el valor y el motivo, con el recordatorio «No escribas datos personales del cliente.». El botón muestra el total («Cobrar $21.250») calculado con la misma función del servidor (`manualDiscountCOP`). Si el valor o el motivo no sirven, el botón queda apagado y se explica por qué.
- El panel envía solo tipo, valor y motivo recortado, con `promotionId: null`. El total lo calcula el servidor.
- Si la API responde `FORBIDDEN`, `DISCOUNTS_OFF` o `INVALID_DISCOUNT`, el mensaje sale debajo del formulario. Con `DISCOUNTS_OFF` se recarga la sesión y la opción desaparece.
- La cita cobrada dice «Antes $25.000 · Descuento puntual: Cliente frecuente». Antes, sin promoción, la línea quedaba cortada en «Antes $25.000 · ».
- En Promociones, el dueño ve «Descuentos puntuales: N usos · $X descontados · $Y cobrados» si hubo alguno en el periodo, aunque no haya creado promociones.
- Pasaron `npx tsc --noEmit`, `npm run build` y 660 pruebas en 51 suites, en la base de Codex y en la de Claude (`revision_panel_test`). El compilador de la raíz no carga React ni TSX. En `web/` pasaron `npm run typecheck` y `npm run build`. CRLF y `git diff --check` limpios.
- 60 capturas en `.playwright-mcp/r3p2/` (360 y 1280 px; Oro y cuatro paletas aplicadas solo en el navegador de prueba). Claude revisó porcentaje, pesos, error de motivo, cita A011, resultados y empleado, en móvil y escritorio. Sin desbordes.
- Se anotó R8 en `docs/REQUISITOS.md`: centro de notificaciones del panel, para que el equipo sepa cuándo el dueño activa o cambia una promoción. Depende de R7.

### Revisión de seguridad (parte 2 de R3)

- **Sin hallazgos altos ni medios.** Ocultar la opción al empleado es solo comodidad: la API ya rechaza con 403 a quien no es dueño. El navegador no envía el total.
- **Bajo, resuelto.** El recordatorio de no escribir datos personales en el motivo está en el campo (D4).
- **Nota, sin riesgo.** Un error de cobro sale dos veces: en el aviso general del panel y debajo del formulario. Se deja así; el de abajo queda visible mientras se corrige.

## 2026-12-29 · R4, parte 1. Tarjeta del cliente por WhatsApp (rama `feat/r4-tarjeta-whatsapp`)

Hecha por Codex y revisada por Claude. Sin migración.

- El cliente escribe «sellos», «mis sellos», «mi tarjeta», «puntos» o «cuántos llevo» y el bot le responde su avance: «🎟️ *Tu tarjeta en Filo Barber Club* · Llevas *4 de 6* sellos. Te faltan 2 para 50 % en cualquier servicio. El próximo sello vence el 24 de noviembre.». También cubre la tarjeta completa, «Tu próxima visita completa la tarjeta» (premio al completar), varias promociones de sellos y el cumpleaños dentro de su ventana.
- Sin nada que mostrar, un solo texto: «Todavía no tienes sellos en {barbería}…», sin decir si falta la ficha, la autorización o si las promociones están apagadas (D5).
- La detección pide una palabra clave y solo palabras de relleno («mis», «ver», «por favor»…), hasta cinco. En la revisión se cambió una excepción por frase exacta («sello de la cita») por esta regla general. No se activa con una confirmación ✅/❌ pendiente.
- El saludo suma «Escribe *sellos* para ver tu tarjeta.» si hay una promoción de sellos activa; los tres botones no cambian (D7).
- La confirmación de la reserva suma «🎟️ Llevas 4 de 6 sellos.» o «🎟️ En esta visita puedes usar tu premio.». Antes de decir lo segundo comprueba que el premio aplica a esa cita (servicio, fecha, topes). Si la consulta falla o tarda más de 750 ms, la confirmación y el saludo salen sin esa línea.
- `ClientPromotion` de sellos suma `rewardSummary` y `rewardOn`. La ficha del panel y «Nueva cita» dicen «Su próxima visita completa la tarjeta» con premio al completar: queda resuelto ese pendiente técnico.
- La demo no cambia: sin `clientCard`, el bot responde como antes.
- Pasaron `npx tsc --noEmit`, `npm run build` y 692 pruebas en 52 suites en la base de Claude (`revision_tarjeta_test`), después del ajuste; antes, 685 en la de Codex y en la de Claude. El compilador de la raíz no carga React ni TSX. En `web/` pasaron `npm run typecheck` y `npm run build`. CRLF y `git diff --check` limpios.
- Capturas del simulador local (sin Meta) en `.playwright-mcp/r4p1/`, a 360 y 1280 px: «sellos» sin avance y con 4 de 6, el saludo, la reserva con la línea de sellos y la ficha con 5 de 6.

### Revisión de seguridad (parte 1 de R4)

- **Sin hallazgos altos ni medios.** La tarjeta se busca con el celular exacto del remitente, que WhatsApp ya verifica, y dentro de su barbería (`withShop` y `shop_id`). La respuesta va solo a ese número. Los registros no guardan el avance ni el nombre. Sin ficha autorizada no se muestra nada, y el texto no revela por qué.
- **Bajo, aceptado.** «sellos» no tiene tope por celular: cada mensaje hace dos consultas pequeñas. Solo responde al propio remitente y WhatsApp ya limita el envío. Si se ve abuso, se suma al tope de SEC-06.
- **Nota.** El saludo hace una consulta más (si hay sellos activos), con límite de 750 ms; si falla, saluda igual.

## 2026-12-29 · R4, parte 2. Tarjeta de sellos en imagen (rama `feat/r4-tarjeta-imagen`)

Hecha por Codex y revisada por Claude. Sin migración.

- Si el cliente tiene sellos, «sellos» responde con una imagen de 1080 × 1350 y, al pie, el mismo texto de la parte 1. La imagen lleva el logo de la barbería (o su inicial), «Tu tarjeta de sellos», solo el primer nombre del perfil de WhatsApp, «4 de 6», los círculos marcados, el premio y el vencimiento.
- Con varias promociones de sellos, la imagen dibuja la primera y el pie las nombra todas. Con el premio listo dice «Premio en tu próxima visita»; con premio al completar, «Tu próxima visita completa la tarjeta…».
- Hasta 6 sellos van en una fila; más, en dos o más filas, y el tamaño se ajusta hasta 50. Un nombre de barbería largo ocupa hasta dos líneas.
- Usa el mismo motor que la tarjeta «Cita agendada» (A6). `card.ts` comparte la carga de imágenes (`loadCardImage`) entre la foto del barbero y el logo.
- Sin sellos, sin las piezas de imagen (la demo), si el pie pasa de 1024 caracteres o si falla dibujar, subir o enviar la imagen, el bot responde en texto como en la parte 1.
- Pasaron `npx tsc --noEmit`, `npm run build` y 713 pruebas en 52 suites en la base de Claude (`revision_imagen_test`). El compilador de la raíz no carga React ni TSX. En `web/` pasaron el chequeo de tipos y `npm run build`. CRLF y `git diff --check` limpios.
- Imágenes revisadas en `.playwright-mcp/r4p2/`: 1, 4 y 6 de 6, 5 de 6 al completar, 12 de 12 y un nombre de barbería largo, todas de menos de 90 kB. También el simulador local a 360 y 1280 px.

### Revisión de seguridad (parte 2 de R4)

- **Sin hallazgos altos ni medios.** La imagen va solo al remitente y muestra lo mismo que el texto de la parte 1, con el primer nombre que el propio cliente puso en WhatsApp, nunca el apellido ni el celular. Si algo falla, el registro guarda el celular enmascarado, sin el nombre ni el avance (hay prueba).
- El logo solo se descarga desde el almacenamiento propio o por https, con un límite de 4 s, tamaño máximo y solo JPEG o PNG. Si falla, se usa la inicial. La dirección del logo no se puede escribir a mano desde el perfil, solo sale de la subida de imágenes.
- **Bajo, aceptado.** Dibujar la imagen cuesta más que el texto y «sellos» sigue sin tope por celular (ver parte 1). Si el logo tarda, la respuesta puede demorar hasta 4 s. Si se ve abuso, se suma al tope de SEC-06.

## 2026-12-29 · R7, parte 1. Permisos e invitaciones en la API (rama `feat/r7-equipo-api`)

Hecha por Codex y revisada por Claude. Requiere la migración 27.

- **Migración 27** (`db/27-team.sql`): `shop_members` suma `permissions` y `discount_cap_pct`. Un `CHECK` impide que el dueño tenga lista o tope. Los `staff` que ya existían reciben los permisos iniciales del administrador y tope de 20 %. Tabla nueva `member_invitations` con RLS por barbería, política para `api_user` y sin `DELETE`: una invitación se revoca, no se borra.
- **Catálogo** en `src/api/permissions.ts`: 14 permisos con etiqueta, valor inicial y si ya se aplican. Lo usan la API, el contrato y las simulaciones.
- **Cada ruta del panel pide su permiso** (`requirePermission`). El rol y los permisos se leen de la base en cada pedido: un cambio vale desde el siguiente clic. Siguen solo para el dueño: el equipo, WhatsApp, «Usar promociones», la configuración inicial, el descuento puntual, anular cobros y las ausencias del día (estas tres hasta la parte 4).
- **Celular del cliente:** sin «Ver el celular del cliente», la API lo devuelve vacío en la agenda, las fichas, la búsqueda, las citas y los choques al cambiar un horario o crear una ausencia. Este último caso no estaba en el encargo y lo encontró Codex.
- **Equipo** (solo el dueño): ver miembros e invitaciones, invitar, revocar, cambiar permisos o tope y quitar acceso. Quitar el acceso cierra las sesiones de esa persona si no pertenece a otra barbería.
- **Invitación:** enlace de un solo uso que vence en 48 horas, guardado solo como hash y atado al correo. Sin cuenta, se crea con ese correo; con cuenta, hay que entrar con ese correo. Sigue el mismo camino del login, incluido el MFA. Máximo 20 pendientes por barbería. Volver a invitar el mismo correo revoca el enlace anterior.
- Codex resolvió dos casos simultáneos: aceptar mientras el dueño vuelve a invitar, y el límite de 20 con dos pedidos a la vez.
- Contrato y simulaciones: barbería simulada «norte» donde la sesión es de administrador, equipo de ejemplo e invitaciones vigente y vencida.
- **Para la parte 2:** los botones de contacto del panel deben aceptar un celular vacío. La interfaz sigue usando versiones temporales del contrato que exigen celular (anotado en PLAN-R7).
- Pasaron `npx tsc --noEmit`, `npm run build` y 723 pruebas en 53 suites en la base de Claude (`revision_equipo_test`), incluido el paso de la 26 a la 27 con un administrador previo. El compilador de la raíz no carga React ni TSX. En `web/` pasaron el chequeo de tipos y `npm run build`. CRLF y `git diff --check` limpios. Sin pantallas nuevas en esta parte.

### Revisión de seguridad (parte 1 de R7)

- **Sin hallazgos altos ni medios.**
- Los permisos se comprueban en el servidor en cada pedido, nunca desde el cuerpo ni una cookie. Hay pruebas por ruta con el dueño, un administrador con solo ese permiso, uno con todos menos ese y alguien de otra barbería.
- Ni con todos los permisos un administrador llega al equipo, WhatsApp, «Usar promociones», la configuración, anular cobros o descuentos puntuales (hay prueba). Nadie puede cambiar o quitar al dueño, ni cambiarse a sí mismo.
- El enlace solo sale una vez, en la respuesta al crearlo, con `Cache-Control: no-store`. El registro de acciones guarda ids, nunca correos ni enlaces. Si se reenvía el enlace a otra persona, no le sirve.
- Las rutas públicas de invitación tienen tope por IP (10 por hora) y el mismo mensaje para enlace vencido, usado, revocado o inexistente.
- **Bajo, aceptado.** Los errores inesperados de las rutas del equipo se registran sin detalle, para no dejar correos o enlaces en los registros. Eso hace más difícil diagnosticar una falla. Mejora futura: registrar solo el código del error.
- **Bajo, aceptado.** La base no valida que las claves de `permissions` existan; lo valida la API con el catálogo. Una clave desconocida guardada a mano no da ningún permiso.

## 2026-12-29 · R7, parte 2. Pantalla Equipo y panel según permisos (rama `feat/r7-equipo-panel`)

Hecha por Codex y revisada por Claude. Sin migración.

- **Un solo lugar para los permisos:** `web/src/panel/permissions.ts` con `can(shop, permiso)`. Reemplaza cada `shop.role === "owner"` del panel. Prueba en `tests/panel-permissions.test.ts`.
- **El panel muestra solo lo que cada persona puede hacer:** cobrar, cancelar, «No vino», crear citas, clientes, barberos, servicios, perfil e imágenes, y promociones (editar y ver resultados por separado). Sin «Ver resultados de promociones» la pantalla ni siquiera los pide a la API. Si alguien entra a una sección sin permiso por la dirección, vuelve a Inicio.
- Siguen solo para el dueño: Equipo, WhatsApp, «Usar promociones», la configuración inicial, el descuento puntual y anular cobros (estos dos hasta la parte 4). En el menú, «Empleado» pasa a «Administrador».
- **Celular oculto:** cuando el dueño apaga «Ver el celular del cliente», no aparecen los botones de llamar ni de WhatsApp, ni queda un hueco. Se quitaron del contrato las versiones temporales que exigían el celular (`ClientSummary` y `ClientDetail`). En `clients.service.ts` solo cambiaron los tipos.
- **Equipo** (`/panel/$slug/equipo`, también desde Ajustes): personas con su rol, un resumen de permisos y la marca de verificación en dos pasos; invitaciones pendientes con «Revocar»; «Agregar persona» con interruptores agrupados en los valores iniciales; enlace creado con «Copiar» y «Enviar por WhatsApp»; «Cambiar permisos» y «Quitar acceso» con confirmación. Los permisos de la parte 4 y el tope no se muestran todavía, pero se envían con su valor inicial y se conservan al editar.
- **Aceptar la invitación** (`/invitacion/$token`): crear cuenta, entrar si ya existe o cambiar de cuenta si la sesión es de otro correo, todo sin salir de la página, para que el enlace no pase por otra dirección. Incluye el paso de MFA y lleva al panel de la barbería nueva. Enlace vencido: «Este enlace ya no sirve. Pídele uno nuevo al dueño.».
- Simulaciones: cuenta `sin-celular@example.invalid` en Norte para revisar el panel sin celulares, e invitación con MFA.
- Pasaron `npx tsc --noEmit`, `npm run build` y 737 pruebas en 54 suites en la base de Claude (`revision_panel_test`). El compilador de la raíz no carga React ni TSX. En `web/` pasaron el chequeo de tipos y `npm run build`. CRLF y `git diff --check` limpios. Claude revisó las capturas de Equipo, vacío, agregar, enlace, invitación válida, menú, cita y ficha del administrador a 360 y 1280 px; Codex tomó 44 en `.playwright-mcp/r7p2/` (oro y clásico).
- Vite avisa que el archivo principal de la web pesa 701 kB (más de 500 kB). No es un error; se anota en la deuda.

### Revisión de seguridad (parte 2 de R7)

- **Sin hallazgos altos ni medios.** La pantalla solo esconde; quien decide sigue siendo la API (parte 1).
- El enlace de la invitación no se guarda en `localStorage` ni en la caché con su valor; la vista previa y la aceptación usan `gcTime: 0`. Las peticiones a `/auth/` salen con `referrerPolicy: "no-referrer"` y «Enviar por WhatsApp» abre con `noopener,noreferrer`.
- Si la persona entra con otra cuenta, la página pide cerrar sesión antes de aceptar; la API también lo rechaza.
- **Bajo, aceptado.** El enlace queda en el historial del navegador de quien lo abre, como cualquier enlace de invitación. Lo limitan su uso único, las 48 horas y que solo sirve para el correo invitado.

## 2026-12-30 · R7, parte 3. Rol Barbero y aviso de «No vino» (rama `feat/r7-barbero`)

Hecha por Codex y revisada por Claude. Migración 28, ya aplicada en Neon `develop` (respaldo previo: `develop-respaldo-antes-28`).

- **Migración 28** (`db/28-barber-role.sql`). `shop_members` y `member_invitations` aceptan el rol `barber`, unido a una ficha de barbero de la misma barbería. Un barbero siempre tiene ficha, nunca tiene permisos ni tope, y cada ficha tiene como máximo una cuenta. Tabla nueva `no_show_reports`, con aislamiento por barbería, permiso para `api_user`, sin permiso de borrar y con un solo aviso abierto por cita.
- **Catálogo de roles** (`ROLES` en `src/api/permissions.ts`). El nombre, la frase, si se puede invitar, si tiene interruptores y si necesita ficha salen de un solo lugar. Equipo, el menú y la invitación leen de ahí.
- **El barbero queda cerrado por defecto.** El control de entrada de todas las rutas del panel rechaza al barbero, y sus dos rutas usan otro control que solo deja pasar al barbero. Una prueba recorre todas las rutas del panel para comprobarlo.
- **Mis citas** (`/panel/$slug/mis-citas`, sin menú). Hoy y los 7 días siguientes, con el selector de día que ahora comparte con la Agenda (`DaySelector`). Muestra hora, nombre del cliente y servicio, sin celular, sin precio y sin datos de la ficha del cliente. Las citas atendidas salen atenuadas y las canceladas no salen. La API rechaza fechas fuera de ese rango.
- **Aviso de «No vino».** Solo para citas de hoy, desde 15 minutos después de la hora, si no se cobró ni se canceló. Queda en la auditoría como `no_show.report`. La Agenda marca la cita con «Andrés avisa que no vino» y la ficha de la cita ofrece «Confirmar No vino» o «Sí llegó», con el permiso de «No vino». Inicio muestra «N avisos de No vino por revisar». Cobrar, cancelar o confirmar cierra el aviso en la misma operación.
- **Equipo.** El rol se elige con tarjetas (componente nuevo `RadioCards` en `ui.tsx`). Con Barbero aparece «Ficha del barbero», solo con fichas activas y libres. El barbero sale como «Barbero · Ficha de Andrés», solo con «Quitar acceso». Su ficha no se cambia: se quita el acceso y se invita de nuevo. Si se intenta editar sus permisos, la API responde 400.
- Durante el trabajo, Codex agregó un ajuste a la fuerza de los colores del tema clásico en `router.tsx`. El dueño decidió quitarlo, porque los colores van solo en `themes.css` y el contraste del clásico es deuda aparte. Ya no está.
- Pasaron `npx tsc --noEmit`, `npm run build` y **744 pruebas en 54 suites en una sola corrida** en la base de Claude (`revision_barbero_test`). El compilador de la raíz no carga React ni TSX. En `web/` pasaron el chequeo de tipos y `npm run build`. CRLF y `git diff --check` limpios. Claude revisó las capturas de Mis citas, mañana, confirmación, Equipo, agregar persona, Agenda, ficha de la cita e Inicio a 360 y 1280 px. Codex tomó 36 en `.playwright-mcp/r7p3/`. Después de la revisión se corrigieron tres detalles: un punto doble, las fichas desactivadas (con prueba) y el orden de un `import`. Equipo pasó 18 de 18.

### Revisión de seguridad (parte 3 de R7)

- **Sin hallazgos altos ni medios.**
- El barbero solo ve sus citas, de hoy a 7 días, y solo puede avisar sobre las de hoy. La API comprueba que la cita sea de su ficha.
- La base garantiza que un barbero nunca tenga permisos ni tope, aunque la API fallara.
- Los nombres de quienes avisaron se leen de `owners`, una tabla global sin aislamiento por barbería. Solo se buscan las cuentas que salen en avisos que la Agenda ya filtró con aislamiento.
- **Corregido en la revisión (bajo).** La API aceptaba invitar a un barbero con la ficha desactivada.
- **Bajo, aceptado.** Un administrador sin el permiso de «No vino» ve en la Agenda la marca «Andrés avisa que no vino», aunque no puede resolverla. No muestra datos del cliente.

## 2026-12-30 · R7, parte 4. Topes y control del dueño (rama `feat/r7-topes`)

Hecha por Codex y revisada por Claude. Sin migración: el índice `appointment_charges (shop_id, charged_at)` ya cubre las consultas por fechas.

- **Los tres permisos que faltaban se encienden:** «Descuento puntual», «Anular un cobro» y «Marcar que un barbero faltó hoy». Aparecen como interruptores en Equipo.
- **Tope del descuento.** Con «Descuento puntual» encendido, Equipo muestra «Descuento máximo (%)», de 0 a 100, que empieza en 20. Al cobrar, la API compara el descuento con el tope de quien cobra. Los pesos se convierten a porcentaje del precio y la cuenta se hace con enteros; justo en el límite se permite. Si se pasa: 403 `DISCOUNT_CAP`, «Tu descuento máximo es 20 %. Pídele al dueño que lo autorice.». La hoja de cobro muestra «Tu máximo: 20 %» y desactiva Cobrar antes de enviar. El dueño no tiene tope.
- **Anular un cobro.** Con el permiso, el administrador solo anula cobros de hoy, en hora de Bogotá (403 `VOID_OLD` si no). El dueño puede siempre. El botón solo aparece cuando se puede.
- **Faltó hoy.** Botón en la ficha del barbero, con confirmación. Crea la ausencia de hoy completo (`barber_time_off`, motivo «Faltó hoy») y muestra las citas de hoy para avisarles. «Quitar» borra solo esa ausencia exacta. Las rutas son `POST` y `DELETE …/barbers/:id/day-off`. Con solo este permiso no se toca otro día ni el horario fijo.
- **Descuentos por persona.** En los resultados de promociones, el dueño ve una línea por persona debajo de los descuentos puntuales («Ana: 4 descuentos · $18.000»). La API solo arma ese detalle para el dueño.
- **Corregido en la revisión.** Codex había cambiado `withShop` (la pieza que activa el aislamiento por barbería) para leer el tope antes de activar ese aislamiento. Se deshizo a pedido del dueño: `src/api/db.ts` quedó igual que en `develop`. El cobro usa el tope y los permisos que la sesión ya vuelve a leer de la base en cada petición, y rechaza si falta el permiso o el tope.
- Pasaron `npx tsc --noEmit`, `npm run build` y **752 pruebas en 54 suites en una sola corrida** en la base de Claude (`revision_topes_test`). El compilador de la raíz no carga React ni TSX. En `web/` pasaron el chequeo de tipos y `npm run build`. CRLF y `git diff --check` limpios. Claude revisó las capturas de tope, tope superado, anular hoy y ayer, Faltó hoy (confirmación y citas afectadas), Equipo y resultados a 360 y 1280 px. Codex tomó 40 en `.playwright-mcp/r7p4/`.

### Revisión de seguridad (parte 4 de R7)

- **Sin hallazgos altos ni medios** después de la corrección de `withShop`.
- **Corregido en la revisión (medio).** La lectura del tope antes de activar el aislamiento no filtraba datos (consulta con parámetros, por barbería y cuenta), pero cambiaba la pieza central de seguridad sin necesidad. Además, si el tope salía vacío, podía confundirse con «sin límite». Ahora un tope vacío se rechaza.
- El tope y el día del cobro se comprueban en la API; la pantalla solo avisa antes.
- La ausencia de «Faltó hoy» bloquea la ficha del barbero mientras se crea, para que dos clics no la dupliquen, y solo puede borrar la ausencia exacta de hoy.
- Los nombres por persona se leen de `owners` (global), solo para las cuentas que aparecen en cobros ya filtrados por barbería, y solo para el dueño.

## 2026-12-30 · R8, parte 1. Avisos del panel en la API (rama `feat/r8-avisos-api`)

Hecha por Codex y revisada por Claude. Migración 29, ya en Neon `develop` (respaldo `develop-respaldo-antes-29`).

- **Dos tablas nuevas:** `notifications` (el aviso: tipo, texto de hasta 300 caracteres, quién actuó y a qué cita, promoción o barbero se refiere) y `notification_recipients` (quién lo recibe y cuándo lo leyó). Las dos tienen `shop_id` y RLS. Nadie puede borrar ni editar un aviso; solo se puede poner la fecha de lectura.
- **Diez eventos avisan:** activar, pausar, apagar o editar una promoción; encender o apagar «Usar promociones»; el «No vino» del barbero; un descuento puntual, una anulación y «Faltó hoy» hechos por un administrador.
- **Quién recibe qué**, como dice el plan: los administradores reciben los cambios de promociones (y el dueño también, si los hizo un administrador); «No vino» llega al dueño y a quien tiene ese permiso; descuentos, anulaciones y «Faltó hoy» llegan al dueño. Nunca a quien actuó ni a un barbero.
- **El aviso va en la misma transacción que la acción.** Si la acción falla, no queda aviso. Un estado repetido o editar una promoción apagada no avisan.
- **Dos rutas nuevas:** `GET …/notifications` (los de los últimos 30 días, hasta 100, con el total de no leídos) y `POST …/notifications/read` (por ids o todos). El barbero recibe 403.
- Contrato, cliente web y simulaciones (`web/src/mocks/notifications.ts`) actualizados. La campana es la parte 2.
- **Cambio autorizado en `db.ts`:** solo se agregaron las dos tablas al `TRUNCATE` de `resetDb`, que usan las pruebas. `withShop` no cambió.
- Pasaron `npx tsc --noEmit`, `npm run build` y **764 pruebas en 55 suites en una sola corrida** en la base de Claude (`revision_avisos_test`), con 12 nuevas de avisos. El compilador de la raíz no carga React ni TSX. En `web/` pasaron el chequeo de tipos y `npm run build`. CRLF y `git diff --check` limpios.

### Revisión de seguridad (parte 1 de R8)

- **Sin hallazgos altos ni medios.**
- Quién recibe se calcula antes de activar el aislamiento, porque `app_user` no puede leer `shop_members`. La consulta va con parámetros y filtrada por `shop_id`, como en Equipo.
- Listar y marcar como leído filtran por barbería y por la cuenta de la sesión: nadie ve ni toca avisos de otra persona.
- La base solo deja editar `read_at`; verificado en Neon que `api_user` y `app_user` no pueden borrar ni cambiar otras columnas.
- Los textos no llevan nombre ni celular del cliente. **Observación (baja):** el motivo del descuento puntual lo escribe el administrador y va tal cual en el aviso del dueño; si escribe ahí el nombre del cliente, el dueño lo verá. El dueño ya puede ver a ese cliente, así que no se cambia.

## 2026-12-30 · R8, parte 2. Campana y lista de avisos en el panel (rama `feat/r8-avisos-panel`)

Hecha por Codex y revisada por Claude. Sin migración.

- **Campana** (`Bell` de Lucide) con el número de no leídos, que muestra «9+» desde 10. En el celular va en la barra de arriba; en el computador, en el menú lateral junto a la marca, porque el escritorio no tiene barra de arriba. Se actualiza cada 60 s y al volver a la pestaña.
- **Lista** en la hoja lateral de siempre (`Sheet`): los no leídos resaltados con un punto, un icono por tipo, la hora en Bogotá («Hoy, 9:30 a. m.», «Ayer…», «29 dic…») y «Marcar todo como leído». Tiene estado vacío («No tienes avisos nuevos.»), de carga y de error con «Reintentar».
- **Tocar un aviso** lo marca como leído y lleva a la cita (la Agenda abre ese día con la cita abierta, `?cita=`), a la promoción (`?promo=`, que se abre solo a quien puede editarla) o a la ficha del barbero.
- **La API agrega `appointmentDate`**, el día de la cita en Bogotá, leído con un `LEFT JOIN` dentro del mismo `withShop`. Si la cita ya no existe, no viene.
- **El barbero** no ve la campana y su sesión no pide avisos.
- **Corregido en la revisión:** el número de la campana usaba el color de fondo (`text-bg`) sobre el acento. Ahora usa `text-on-accent`, que se lee bien en todos los temas.
- Pasaron `npx tsc --noEmit`, `npm run build` y **769 pruebas en 56 suites en una sola corrida** en la base de Claude (`revision_campana_test`), con 5 nuevas. El compilador de la raíz no carga React ni TSX. En `web/` pasaron el chequeo de tipos y `npm run build`. CRLF y `git diff --check` limpios. Claude revisó las capturas de campana, lista, lista vacía, cita abierta desde el aviso y «Mis citas» del barbero, a 360 y 1280 px en oro y clásico.

### Revisión de seguridad (parte 2 de R8)

- **Sin hallazgos altos ni medios.**
- La fecha de la cita se lee dentro del aislamiento por barbería; el contador de no leídos sigue filtrando por la cuenta de la sesión.
- Los enlaces `?cita=` y `?promo=` no abren nada que la persona no pudiera abrir antes: la cita debe estar en la agenda que la API ya le entrega, y la promoción solo se abre a quien tiene `promotions.manage`.

## 2026-12-30 · Textos de la tarjeta de sellos (rama `fix/textos-sellos`)

Hecha por Codex y revisada por Claude, a pedido del dueño: en una promoción de sellos no se entendía por qué el formulario preguntaba dos veces por servicios.

- Solo en promociones de sellos, el orden ahora es «**Qué servicios dan sello**» (antes «Qué servicios suman sello») y debajo «**En qué servicios se usa el premio**» (antes «Sobre qué servicios»). Primero ganar, después usar.
- Las demás promociones siguen con «Sobre qué servicios».
- El caso de «Elegir» sin servicios marcados ya se rechazaba antes de enviar, con el aviso junto al campo. Su texto pasa a «Elige al menos un servicio que dé sello.» (`src/api/contract.ts`), para que diga lo mismo que el título.
- Cambian `web/src/panel/PromotionSheet.tsx` y ese texto de `src/api/contract.ts`. Pasaron los tipos de la raíz y de `web/` y la compilación de `web/`; CRLF y `git diff --check` limpios. Claude revisó las capturas a 360 y 1280 px.





- "Mis reservas" (ver y cancelar citas desde la web) junto con cancelar/mover desde WhatsApp.
- `.gitattributes` con `* text=auto eol=lf` para acabar con el ruido de CRLF (commit propio).
- ~~`BarberId` y `ServiceId` son `z.enum([...])` fijos en `schemas.ts`~~ → resuelto en `feat/saas-shops` (slug por barbería).
- `DATABASE_URL` de **la demo** con `sslmode=require` (el SaaS ya usa `verify-full`): `pg` avisa que en su próxima versión cambia de significado. Pasar a `sslmode=verify-full`.
- La cuadrícula del paso 3 va cada 30 min: si las 10:00 están ocupadas pero las 10:10 libres, las 10:10 no se ofrecen. Mejora posible: mostrar la primera hora libre dentro de cada bloque de 30 min.
- Si la reserva se crea pero falla el `UPDATE` de la sesión, quedaría una cita sin sesión marcada (caso muy raro; documentado, no resuelto).
- Pruebas lentas con la computadora cargada: según la corrida fallan por tiempo `whatsapp.simulator`, `setup`, `schedules` o `services` (casi siempre en `resetDb()`); solas pasan. En R7, parte 3, pasaron las 744 juntas con la máquina tranquila.
- Tema `clasico`: el botón "Cambiar" sobre la foto del barbero (paso 4) tiene poco contraste, texto blanco sobre fondo claro translúcido.
- ~~Promoción de sellos con premio «al completar»: con 5 de 6 sellos, la ficha solo dice «lleva 5 de 6»~~ → resuelto en R4, parte 1.
- `tests/whatsapp.shops.test.ts` falla por tiempo cuando la suite corre con la máquina cargada (por ejemplo, justo después de compilar la web). Sola o con la suite completa sin carga, pasa. Revisar sus tiempos de espera.
- Diseño (comparado con Stitch en R7, parte 3; opcional): la línea de avisos de Inicio como tarjeta con icono; la barra de arriba de «Mis citas» más alta (Stitch usa 56 px en móvil); borde rojo punteado para la cita con aviso pendiente.
- `npm audit` con las dependencias de desarrollo: 19 avisos, uno alto en `js-yaml`. Las de producción quedaron sin avisos altos con `ws` 8.23.4.
- ~~Simulaciones: la ficha del barbero dice «0 citas próximas» aunque «Faltó hoy» muestra citas de hoy. Solo pasa en los datos de prueba.~~ → resuelto en `fix/mocks-citas-proximas`.
- Equipo: «Marcar que un barbero faltó hoy» sale bajo «Configuración»; quedaría mejor en «Agenda y caja».
- El archivo principal de la web pesa 701 kB y Vite avisa al compilar. Mejora posible: cargar el panel aparte de la web de reservas (`import()` por ruta).
- ~~Avisos (R8): los de más de 30 días ya no se muestran, pero quedan guardados. Falta una limpieza periódica.~~ → resuelto en `feat/limpiar-avisos` (se borran a los 90 días, migración 30).

## 2026-12-31 · Borrar los avisos viejos a los 90 días (rama `feat/limpiar-avisos`)

Hecha por Codex y revisada por Claude. Cierra la decisión D7 de R8: la lista muestra 30 días, pero los avisos se guardaban para siempre.

- **Qué hace:** la limpieza que ya corre al arrancar y cada 6 horas (`src/api/retention.ts`) ahora también borra los avisos de más de **90 días**, con sus destinatarios, y cuenta cuántos borró en el registro.
- **Política de privacidad:** `web/public/privacidad.html` suma «Avisos del panel para dueños y empleados: 90 días.». La prueba que compara la política con el código también revisa esa línea. No se cambió `PRIVACY_VERSION`: es un dato interno de dueños y empleados, no de clientes. Queda anotado para la revisión de la Ley 1581.
- **Qué falló y cómo se resolvió:** el borrado directo falló en tres pruebas con «permission denied». Era lo esperado: en R8 se quitó a `api_user` y `app_user` el permiso de borrar avisos, para que nadie borre el rastro. En lugar de devolver ese permiso, la **migración 30** (`db/30-notifications-cleanup.sql`) crea `public.delete_old_notifications(before)`:
  - `SECURITY DEFINER` con `search_path` fijo (`pg_catalog, pg_temp`) y la tabla con su esquema.
  - **Nunca borra avisos de menos de 90 días**, aunque le pasen una fecha futura (`LEAST(before, now() - interval '90 days')`).
  - Sin permiso para `PUBLIC`; solo `api_user` la puede ejecutar. `app_user` (el rol dentro de `withShop`) no.
- Pasaron `npx tsc --noEmit`, `npm run build` y **772 pruebas en 56 suites en una sola corrida** en la base de Claude (`revision_limpieza_test`), con 3 nuevas: borra a los 91 días y conserva los de 89 y 90 junto con sus destinatarios; una fecha futura no borra nada reciente; `app_user` no ejecuta la función y `api_user` no puede borrar directo. El compilador de la raíz no carga React ni TSX. CRLF y `git diff --check` limpios.
- **Migración 30 aplicada en Neon `develop`** el 31 dic 2026, con permiso del dueño, después de crear el respaldo `develop-respaldo-antes-30` y anotada en `schema_migrations`. Allá también se comprobó: la función es del dueño de la tabla (`neondb_owner`), `SECURITY DEFINER` con `search_path` fijo; solo `api_user` la ejecuta, y ni `api_user` ni `app_user` pueden borrar avisos ni destinatarios directo.

### Revisión de seguridad (limpieza de avisos)

- **Sin hallazgos altos ni medios.**
- Claude comprobó en su base: `api_user` y `app_user` siguen sin poder borrar en `notifications` y `notification_recipients`; solo `api_user` ejecuta la función; la función es `SECURITY DEFINER`, con `search_path` fijo y sin permiso para `PUBLIC`.
- **Bajo (aceptado):** la función borra avisos de todas las barberías a la vez. Es lo que debe hacer una limpieza por plazo, y el plazo mínimo está dentro de la función, así que quien la llame no puede adelantarlo.

## 2026-12-31 · R9, parte 1: lista de avisos y tarjetas flotantes (rama `feat/r9-avisos`)

Hecha por Codex y revisada por Claude. Primera parte del rediseño del panel con los diseños nuevos de Stitch ([`PLAN-R9.md`](./PLAN-R9.md)). Solo web: sin cambios en la API ni migración.

- **Cada aviso es una tarjeta** con un título corto según su tipo («Cobro anulado», «Descuento puntual», «Cliente no vino», «Ausencia registrada», «Promoción activada»…) y debajo el texto de siempre. Los títulos salen de `noticeTitle()` en `web/src/panel/notifications.ts`, con un `Record` que obliga a cubrir los diez tipos.
- Los no leídos llevan fondo elevado, borde de color a la izquierda y punto; los leídos van planos y en gris. La anulación de un cobro lleva el icono en rojo.
- **Encabezado** con «N nuevos» y la fila «Más recientes arriba» junto a «Marcar todo como leído».
- **Lista vacía** con icono: `Empty` de `ui.tsx` gana una propiedad `icon` opcional, sin crear otro componente.
- **Contador rojo (D5):** token nuevo `--on-danger` en los cinco temas (`themes.css` e `index.css`). Contraste del número: mafia 5,98:1, oro 7,05:1, menta 6,42:1, eléctrico 6,29:1, clásico 4,71:1.
- **Tarjetas flotantes de avisos nuevos** (las pidió el dueño al aprobar la parte):
  - Salen cuando la consulta de cada 60 s, o la de volver a la pestaña, trae un aviso sin leer que la pestaña no había visto. La primera carga no muestra nada.
  - La regla vive en `newNotices()`, una función pura con pruebas. Los avisos vistos se guardan en memoria por cuenta y barbería; al cambiar de barbería se empieza de cero. Nada va a `localStorage`.
  - Como mucho 3 a la vez; con más, las 2 más nuevas y «Y N avisos más», que abre la lista. Se cierran solas a los 8 s y se pausan con el mouse o el foco.
  - Abajo a la izquierda en computador (junto al menú lateral) y encima de las pestañas en celular. No salen con la lista abierta, ni al barbero.
  - Reutilizan `web/src/toast.tsx`: un segundo grupo en el mismo `Toaster`, con icono, color y acción opcionales. Con «reducir movimiento» no hay animación.
- **Simulaciones:** cuentas `dueno`, `vacia`, `muchos` (9+), `nuevo` y `varios` @example.invalid; las dos últimas reciben avisos en la segunda consulta.
- Pasaron `npx tsc --noEmit`, `npm run build` y **775 pruebas en 56 suites en una sola corrida** en la base de Claude (`revision_r9p1_test`), con 3 nuevas. El compilador de la raíz no carga React ni TSX. En `web/` pasaron el chequeo de tipos y `npm run build` (sigue el aviso de 500 kB). CRLF y `git diff --check` limpios. Claude revisó las capturas de lista, lista vacía, campana con 3 y 9+, y tarjetas flotantes, a 360 y 1280 px en oro y clásico.

### Revisión (parte 1 de R9)

- **Sin hallazgos de seguridad.** No hay cambios en la API; las tarjetas muestran el mismo texto que la lista, sin datos del cliente, y llevan a destinos que ya respetan los permisos.
- **Bajo (aceptado):** al pasar de una sección del panel a otra, las tarjetas flotantes que estaban a la vista se cierran, porque el marco del panel se vuelve a montar. Los avisos siguen en la campana.
- **Bajo (aceptado):** en tablets (de 640 a 1023 px) los mensajes de siempre, como «Horario guardado», pasan a salir arriba, como en el celular, para no chocar con las tarjetas de avisos encima de las pestañas.

## 2026-12-31 · Tarjetas de avisos a la derecha y más compactas (rama `fix/avisos-derecha`)

Hecha por Codex y revisada por Claude. Lo pidió el dueño: las tarjetas de avisos nuevos salían abajo a la izquierda y tapaban otras partes del panel. Solo web: sin cambios en la API ni migración.

- **Una sola columna de mensajes** en `Toaster` (`web/src/toast.tsx`). En computador va abajo a la derecha, con 360 px de ancho, y los avisos quedan encima de los mensajes de siempre («Horario guardado»). En celular y tablet va arriba, debajo de la barra superior. Se quitó el segundo grupo junto al menú y la regla que repartía la altura entre los dos.
- **Como mucho 2 tarjetas por tanda.** Con un aviso nuevo sale una tarjeta; con varios, la del más nuevo y «Y N avisos más», que abre la lista (`NoticeSheet.tsx`). Una tanda nueva reemplaza a la anterior en vez de sumarse.
- Se cierran solas a los **6 s** (antes 8 s). El texto ocupa una línea en celular y dos en computador.
- Pasaron `npx tsc --noEmit`, `npm run build` y **775 pruebas en 56 suites en una sola corrida** en la base de Claude (`revision_avisos_der_test`). El compilador de la raíz no carga React ni TSX. En `web/` pasaron el chequeo de tipos y `npm run build` (sigue el aviso de 500 kB). CRLF y `git diff --check` limpios. Claude revisó las 12 capturas de `.playwright-mcp/avisos-derecha/` a 360 y 1280 px en oro y clásico: un aviso, varios, y un aviso junto a un mensaje normal.

### Revisión (tarjetas a la derecha)

- **Sin hallazgos de seguridad.** Solo cambia dónde y cuántas tarjetas se muestran; el contenido y los destinos son los mismos.
- Sigue aceptado el detalle de la parte 1: al cambiar de sección del panel, las tarjetas a la vista se cierran. Los avisos siguen en la campana.

## 2026-12-31 · R9, parte 3: lista y plantillas de promociones (rama `feat/r9-promociones-lista`)

Hecha por Codex y revisada por Claude. Tercera parte del rediseño del panel ([`PLAN-R9.md`](./PLAN-R9.md), decisiones D1, D3, D4 y D6). Solo web: sin cambios en la API ni migración. La hoja para crear y editar promociones no cambia (es la parte 4).

- **Una sola lista, sin pestañas por estado (D3).** Primero las activas y las pausadas, y al final «Apagadas (N)», plegadas. Un enlace directo a una promoción apagada abre el grupo solo.
- **Cada tarjeta (D1, D4):** nombre, etiqueta de estado («Activa» en verde, «Pausada» y «Apagada» en gris), resumen y, en texto pequeño, «Según el cliente», «Con ficha» o «Para todos».
- **Interruptor** para activar o pausar. Las apagadas tienen «Reactivar». El menú «…» trae «Editar» y «Apagar», y apagar sigue pidiendo confirmación.
- **Al pausar, la tarjeta se queda en su puesto.** La API devuelve la lista ordenada por estado en cada consulta; la página recuerda el orden mientras estás en ella (`usePromotionRows` en `PromotionsPage.tsx`). Al apagar, la tarjeta se desvanece y pasa a Apagadas.
- **Animaciones cortas:** la etiqueta y el interruptor cambian en 150 ms, la tarjeta aparece y se desvanece, y el grupo de apagadas se abre y cierra con suavidad. Con «reducir movimiento» todo dura 1 ms.
- **Mensajes claros** al cambiar el estado: «Se pausó «X». Puedes reactivarla con el interruptor.», «Se apagó «X». Quedó al final, en Apagadas.» y «Se activó «X».».
- **Menú «…» nuevo en `ui.tsx`** (`Menu`): botón con `aria-haspopup`, flechas, Escape, clic afuera y foco de vuelta al botón. Lo reutiliza Equipo en la parte 2.
- **Resumen del periodo** con selector y total («42 usos · $630.000 descontados»), sumado en la web con `periodTotal()`, una función pura con pruebas. «Descuentos puntuales» va en su propia tarjeta, con una línea por persona.
- **6 plantillas (D6):** Sellos, Cumpleaños, Primera visita (15 %), Te extrañamos (45 días, 20 %), Horas flojas (lunes a jueves, de 2:00 a 5:00 p. m., 20 %) y En blanco, con borde punteado. Todas usan condiciones que ya existían.
- **Sellos funciona igual que antes:** el premio sale en la visita siguiente a la sexta. Solo se corrigió su descripción, que ahora dice «Con 6 sellos, la siguiente visita sale al 50 %».
- **Sin promociones:** tarjeta «Aún no tienes promociones» con las 6 plantillas.
- **Simulaciones:** una promoción pausada y dos apagadas, y un historial para que el resumen muestre cifras.
- Pasaron `npx tsc --noEmit`, `npm run build` y **779 pruebas en 56 suites en una sola corrida** en la base de Claude (`revision_r9p3_test`), con 4 pruebas nuevas. El compilador de la raíz no carga React ni TSX. En `web/` pasaron el chequeo de tipos y `npm run build` (sigue el aviso de 500 kB). CRLF y `git diff --check` limpios.
- Claude revisó las 24 capturas de `.playwright-mcp/r9p3/` a 360 y 1280 px en oro y clásico: lista, menú, confirmación, apagadas, vista con menos permisos y lista vacía. También probó en el navegador que al pausar y reactivar ninguna tarjeta se mueve, y que al apagar la tarjeta se desvanece y pasa a «Apagadas».

### Revisión (parte 3 de R9)

- **Sin hallazgos de seguridad.** No hay cambios en la API. El interruptor, el menú y las plantillas solo salen con el permiso `promotions.manage`, y el resumen con `promotions.results`, igual que antes.
- **Bajo (para la parte 4):** el interruptor de cada tarjeta se anuncia solo como «Activa» o «Pausada», sin el nombre de la promoción. Con varias tarjetas, un lector de pantalla oye varios interruptores iguales. Se corrige junto con la parte 4, poniendo el nombre en la etiqueta. *(Resuelto en la parte 2: el interruptor dice «Promoción nombre».)*
- **Pruebas inestables (ya conocidas):** en la primera corrida de Claude fallaron por tiempo una prueba de WhatsApp (`whatsapp.shops`) y una de horarios (`schedules`) mientras el navegador de prueba cargaba el equipo. Pasan solas (24/24), y el cambio no toca el servidor ni esas pruebas.

## 2026-12-31 · Campana de avisos junto al título, como en Stitch (rama `fix/campana-arriba`)

Hecha por Codex y revisada por Claude. El dueño notó que la campana no estaba donde la pone Stitch. Solo web: sin cambios en la API ni migración.

- **Primero se probó una barra fija arriba del contenido** en computador, como la pantalla «Avisos (Escritorio)» de Stitch. Al dueño no le gustó el fondo de esa barra. Stitch tiene dos diseños distintos (en «Equipo (Escritorio)» no hay barra), y el dueño eligió el de Equipo.
- **En computador la campana va en la fila del título** de cada página, a la derecha y antes de los botones (por ejemplo, «Agregar persona» o «Nueva cita»). Si la página no tiene botones, va sola. Mide 44 px, con fondo `surface` y borde suave, como en Stitch Equipo. Salió de la barra lateral: hay una sola campana por página.
- **Un contexto pequeño en `PanelFrame.tsx`** pasa el contador y la apertura del panel de avisos a `DesktopNoticeBell`. Lo usan `PageHeader` y los encabezados propios de Agenda y de las fichas del barbero y del cliente. Promociones apagadas ahora usa `PageHeader`. No se duplicó la consulta de avisos ni el panel.
- **En el celular** la campana sigue en la barra fija de arriba, con el estilo de Stitch «Equipo (Móvil)»: 36 px, fondo `surface-raised`, borde suave y contador de 20 px en la esquina.
- **«Mis citas», la vista del barbero, sigue sin campana.** El dueño lo confirmó: al barbero no le llegan avisos.
- **Agenda a 1280 px:** con la campana, «Nueva cita» se bajaba a una segunda línea. Claude lo vio en su revisión en el navegador. Ahora el grupo de la derecha va en una sola fila desde `xl`, y es el bloque del título y la fecha el que pasa a dos líneas.
- Pasaron `npx tsc --noEmit` y `npm run build` en la raíz (el compilador de la raíz no carga React ni TSX), y en `web/` el chequeo de tipos y `npm run build` (sigue el aviso de 500 kB). CRLF y `git diff --check` limpios. Las pruebas del servidor se corrieron con la primera versión de esta rama en `revision_campana_test`: 778 de 779 en una corrida; la de inicio de sesión (`auth`) falló por tiempo mientras Codex compilaba y pasó sola (22/22). La versión final solo cambia archivos de la web.
- Claude revisó las capturas de `.playwright-mcp/campana/` (Inicio, Equipo, Promociones y el panel de avisos a 360 y 1280 px en oro y clásico, y Agenda a 1280 y 1440 px) y probó en el navegador Agenda y las fichas del barbero y del cliente: una sola campana, junto al título.

### Revisión (campana junto al título)

- **Sin hallazgos de seguridad.** No hay cambios en la API ni en los permisos. La vista del barbero sale antes de crear el contexto, así que no puede mostrar la campana.
- **Pendiente conocido:** en Ajustes, con simulaciones, falla una consulta de WhatsApp que las simulaciones no cubren. Ya pasaba antes y no viene de este cambio.

## 2026-12-31 · Equipo rediseñado y botón flotante en el celular (R9, parte 2, rama `feat/r9-equipo`)

Hecha por Codex y revisada por Claude. Solo web: sin cambios en la API ni migración.

- **Lista de Equipo en una sola tarjeta:** una fila por persona. El dueño sin acciones; administradores con etiquetas por grupo de permisos («Agenda y caja», «Clientes», «Configuración (parcial)»), tope de descuento y verificación en dos pasos; barberos con su foto y «Ficha: nombre». Las acciones van en un menú «…» que dice a quién afecta («Acciones de Ana»).
- **Invitaciones pendientes en la misma lista:** «Pendiente · vence el 02/01/2027» y «Revocar», con etiqueta accesible «Revocar invitación de Luis».
- **Aviso «N barberos sin acceso · Invitar»:** cuenta las fichas activas sin cuenta ni invitación pendiente. «Invitar» abre «Agregar persona» con Barbero ya elegido. La regla vive en `web/src/panel/teamRules.ts` (`freeBarbers`), la usan el aviso y el selector de ficha, y tiene 5 pruebas en `tests/team-rules.test.ts`.
- **Agregar persona:** el rol va primero (Administrador / Barbero). El administrador ve «Permisos recomendados» con un resumen y «Personalizar» para abrir la lista. El barbero ve solo fichas libres y la nota de que solo verá su agenda.
- **Enlace creado:** tarjeta con el nombre, el rol y el vencimiento, y un recuadro que avisa que el enlace solo se muestra una vez.
- **«Marcar que un barbero faltó hoy»** se agrupa con «Agenda y caja» en la web.
- **Botón flotante (pedido por el dueño):** en el celular, el botón principal de Equipo, Agenda, Inicio, Clientes, Barberos, Servicios y Promociones es un botón redondo de 56 px abajo a la derecha, encima de las pestañas. El del título se oculta en el celular, así que hay un solo botón de agregar. En computador no cambia. Es un solo componente (`Fab` en `ui.tsx`), sale solo con el mismo permiso que el botón del título y deja espacio al final para que la última fila no quede tapada. Reemplaza el botón flotante que ya tenía Agenda.
- **Promociones:** el interruptor y los botones Reactivar, Apagar y Cancelar dicen el nombre de la promoción. Cierra el detalle menor de la parte 3.
- Pasaron `npx tsc --noEmit` y `npm run build` en la raíz (el compilador de la raíz no carga React ni TSX), y en `web/` el chequeo de tipos y `npm run build` (sigue el aviso de 500 kB). CRLF y `git diff --check` limpios. En la base de Claude (`revision_r9p2_test`) pasaron 783 de 784 pruebas en 57 suites; la de promociones falló por tiempo al prepararse y pasó sola junto con las de `teamRules` (46/46).
- Claude revisó en el navegador a 360 px: Equipo con el aviso, la hoja de agregar (tapa el botón flotante), la última fila sin quedar tapada al bajar del todo, y un solo botón de agregar en las siete páginas. A 1280 px: sin botón flotante, un botón en el título y la campana en cada página.

### Revisión (parte 2 de R9)

- **Sin hallazgos de seguridad.** No hay cambios en la API ni en los permisos. Equipo solo lo ve el dueño, y el botón flotante de cada página usa el mismo permiso que el botón del título.
- **Corregido en la revisión:** la regla de fichas libres estaba dentro de `TeamPage.tsx` y se había probado con un script suelto; pasó a `teamRules.ts` con pruebas que quedan en el repositorio. Al botón flotante le faltaba el contorno de foco con teclado; ahora usa el mismo de `Button`.
- **Contraste en clásico (no aplica):** Codex vio poco contraste al forzar «clásico» en toda la página, porque `.panel` fija los colores de oro. El panel siempre usa oro, y la vista previa de temas en Ajustes trae su propio color de texto, así que ningún usuario lo ve.
- **No se encontraron pantallas de Equipo en `design/stitch/`.** Se siguió el plan, que se escribió mirando Stitch en línea.

## 2026-12-31 · Promociones igual a Stitch: lista y plantillas (rama `fix/promociones-stitch`)

Hecha por Codex y revisada por Claude. El dueño notó que la pantalla de Promociones no se parecía al diseño de Stitch. La parte 3 de R9 tenía el contenido correcto, pero el plan no decía cómo acomodarlo y la revisión no lo comparó con Stitch. Solo web: sin cambios en la API ni migración.

- **Lista en una sola columna.** En computador, cada promoción es una fila con su icono en un cuadro, el nombre, la insignia y una frase corta. A la derecha van «N usos este mes», «$X descontados» y, en letra pequeña, «$Y cobrados · N clientes nuevos»: el dueño pidió conservar esas cifras, adaptadas al diseño. Luego el interruptor y el menú «…». En celular, el nombre y la frase van arriba con el menú, y abajo los usos con el interruptor.
- **Frase corta** (decisión del dueño): sale de `promotionPhrase` en `web/src/panel/promotionCard.ts`, con pruebas en `tests/promotion-card.test.ts`. La regla completa sigue en la vista previa de Editar. Del contrato solo se exportaron `promotionDays` y `promotionTime`.
- **Interruptor verde cuando está activo y gris cuando no, en todo el panel** (decisión del dueño). Mide 44 × 24 px, como en Stitch.
- **Menú «…» con borde** (36 px en celular, 40 en computador) y opciones con icono, en todo el panel.
- **Encabezado con subtítulo** (`PageHeader` tiene `description`), resumen del periodo en una fila delgada (`Select` tiene `hideLabel`) y descuentos puntuales con el total arriba a la derecha y una fila por persona.
- **Plantillas como tarjetas:** con la lista vacía hay un aviso con icono y 6 tarjetas, en 3 columnas en computador con «Usar plantilla →» y una por fila en celular. La hoja «Nueva promoción» usa las mismas tarjetas.
- Se conservan las animaciones de la parte 3 (la tarjeta no se mueve al pausar y se desvanece al apagar), los permisos, la campana y el botón flotante.
- Pasaron `npx tsc --noEmit` y `npm run build` en la raíz (sin React ni TSX de la web), y en `web/` el chequeo de tipos y `npm run build` (sigue el aviso de 500 kB). **787 pruebas en 58 suites en una sola corrida** en la base de Claude (`revision_promos_test`), y las de promociones otra vez tras los ajustes (48/48). CRLF y `git diff --check` limpios.
- Claude comparó las 25 capturas de `.playwright-mcp/promos-stitch/` con las pantallas de Stitch «Promociones Lista» y «Promociones Plantillas», en celular y computador, y revisó el interruptor nuevo en los permisos de Equipo.

### Revisión (Promociones como Stitch)

- **Sin hallazgos de seguridad.** No hay cambios en la API ni en los permisos: el interruptor, el menú y las plantillas siguen saliendo solo con `promotions.manage`, y las cifras con `promotions.results`.
- **Corregido en la revisión:** con la lista vacía, el botón «Nueva promoción» del título no salía en computador; ahora sale, como en Stitch. En celular, «4 clientes nuevos» se partía en dos renglones; ahora las cifras van pegadas a su palabra.
- **Diferencia aceptada:** las tarjetas mantienen el radio de 20 px de todo el panel; Stitch usa 12 px en esta pantalla.
- **Pendiente aparte (ya existía):** en la ficha de un barbero, la pestaña Horario se sale de la pantalla a unos 398 px de ancho. No viene de este cambio.
- **Lección para los planes:** desde ahora, cada plan de pantalla dice cómo se acomoda según Stitch (columnas, orden y posición de cada dato), y la revisión compara las capturas lado a lado con Stitch antes de aprobar.

## 2026-12-31 · R9 parte 4: crear promoción en 3 pasos (rama `feat/r9-crear-promocion`)

Hecha por Codex y revisada por Claude. Solo web, más un ajuste interno del cálculo del descuento; la API y la base no cambian.

- **Página en 3 pasos en lugar de la hoja larga.** `/panel/$slug/promociones/nueva?plantilla=…&paso=N` y `…/$id/editar?paso=N`. El paso va en la dirección, así el botón atrás del navegador vuelve al anterior. Al guardar se vuelve a la lista y atrás ya no regresa al asistente. Se borró `PromotionSheet.tsx`; los campos están en `PromotionFields.tsx` y la página en `PromotionEditor.tsx`.
- **Acomodo de Stitch.** Computador: «Volver a…», «Nueva promoción · Paso N de 3», título y tres rayas de avance; abajo «Cancelar»/«Atrás» y «Continuar»/«Guardar promoción». Celular: sin la barra ni las pestañas del panel (`PanelFrame` tiene `focus`), flecha con «Paso N de 3» arriba y un botón fijo abajo.
- **Paso 1:** nombre y 6 tarjetas de condición con la cantidad dentro de la elegida; reglas de sellos debajo de la cuadrícula en computador y justo debajo de «Al completar visitas» en celular. **Paso 2:** tipo de premio, valores rápidos con «Otro», redondeo con %, servicios y barberos, y «Así se verá» con el precio real tachado y el final en verde. **Paso 3:** fechas, días, horario y máximos, marcados como opcionales.
- **Opción elegida en dorado** (decisión del dueño), como el resto del panel.
- **Mismo cálculo que al cobrar.** `promotionDiscount` pasó del motor al contrato y lo usan el motor y la vista previa. Las reglas no cambiaron.
- **Revisión por paso.** `web/src/panel/promotionSteps.ts` dice a qué paso pertenece cada campo y elige el servicio de muestra; pruebas en `tests/promotion-steps.test.ts`. «Continuar» solo muestra los errores de ese paso; al guardar, si algo falla, lleva al paso del error.
- **Tocar un aviso de promoción ya no abre el editor** (decisión del dueño). Lleva a la lista, abre «Apagadas» si hace falta y resalta la promoción unos segundos, sin animación si el teléfono pide menos movimiento.
- **Comprobado:** tipos y compilación de raíz y `web/` (sigue el aviso de 500 kB), sin React en la raíz. **794 pruebas en 59 suites en una sola corrida** en la base de Claude (`revision_r9p4_test`). CRLF y `git diff --check` limpios.

### Revisión (crear promoción en 3 pasos)

- **Sin hallazgos de seguridad.** Las páginas nuevas exigen `promotions.manage` y promociones encendidas; si no, vuelven a la lista. Guardar sigue pasando por la misma API y el mismo contrato que validan en el servidor.
- **Claude comparó las capturas con las 6 pantallas de Stitch** en celular y computador, y probó en el navegador los errores por paso, el guardado, el botón atrás después de guardar y el aviso que resalta una promoción apagada.
- **Diferencias aceptadas:** dorado en la opción elegida y radios del panel. En celular se agregó «Otro» para el porcentaje, que Stitch no trae.
- **Nota:** en la corrida de Codex una prueba del simulador de WhatsApp falló una vez y pasó al repetir; en la de Claude pasó a la primera. Es de las que fallan a veces con carga y no tiene relación con este cambio.

## 2026-12-31 · El nombre de la promoción sigue a la condición (rama `fix/promocion-nombre-plantilla`)

Hecha por Codex y revisada por Claude. Solo web; la API y la base no cambian.

- **Qué pasaba.** Al crear desde la plantilla Sellos y elegir Cumpleaños en el paso 1, el nombre se quedaba en «Sellos». La promoción quedaba bien armada pero mal nombrada en la lista y en los avisos.
- **Qué cambia.** Al crear, si el nombre (sin espacios a los lados) es uno automático, cambiar de condición lo reemplaza por el de la nueva: Sellos, Cumpleaños, Primera visita, Te extrañamos, Reserva anticipada o Descuento. «Horas flojas» también cuenta como automático. Un nombre escrito por el dueño se respeta, uno vacío sigue vacío y al editar nunca se toca. Se sigue pudiendo cambiar de condición.
- **Dónde.** `changeCondition(form, kind, { rename })` en `web/src/panel/promotionForm.ts`; `PromotionFields.tsx` pide `rename` solo cuando no hay promoción original. 6 pruebas nuevas en `tests/promotion-form.test.ts`.
- **Comprobado:** tipos y compilación de raíz y `web/` (sigue el aviso de 500 kB), sin React en la raíz, CRLF y `git diff --check` limpios. 800 pruebas en 59 suites en la corrida de Codex. En la de Claude fallaron 6 de 4 suites que ya se sabe que fallan con carga, porque corría a la vez la suite de otra tarea; al repetirlas pasaron las 71.

### Revisión (nombre automático)

- **Sin hallazgos de seguridad.** Solo cambia el nombre que se propone en el formulario; el servidor sigue validando igual.
- **Claude probó en el navegador** el panel completo: Sellos → Cumpleaños → Siempre, un nombre propio, un nombre vacío y la edición de una promoción guardada.
- **Lección:** dos suites completas a la vez en la misma máquina vuelven a sacar las pruebas sensibles a la carga. Si una tarea corre en paralelo, se repiten solo las suites que fallan antes de concluir.

## 2026-12-31 · Avisos nuevos y anteriores (rama `feat/avisos-nuevos-anteriores`)

Hecha por Codex y revisada por Claude. Solo web; la API y la base no cambian. Opción A2, aprobada por el dueño.

- **Qué pasaba.** La campana mostraba todos los avisos de 30 días y solo se marcaban leídos al tocarlos uno por uno o con «Marcar todo como leído». Con muchos avisos no había forma de «limpiar» la lista.
- **Qué cambia.** Al abrir la campana se ven solo los avisos sin leer. Abajo, «Ver anteriores» muestra los ya leídos con el rótulo «Anteriores». Mientras la lista está abierta nada cambia de lugar: un aviso que llega en ese momento aparece la próxima vez. **Al cerrar la lista** (X, fondo, Escape o tocar un aviso que lleva a otra pantalla), los avisos nuevos que se vieron quedan leídos, en un solo envío, y el número rojo vuelve a cero. Sin avisos nuevos sale «No tienes avisos nuevos.» con «Ver anteriores» debajo.
- **Dónde.** `noticeSnapshot` e `idsToMarkOnClose` en `web/src/panel/notifications.ts` (lógica sin React, con pruebas). `NoticeSheet.tsx` toma la foto al abrir y marca al desmontarse, no solo en `onClose`, porque al navegar el panel se vuelve a montar. Tocar un aviso con destino desde la hoja ya no lo marca aparte: va en el mismo envío del cierre.
- **Comprobado:** tipos y compilación de raíz y `web/` (sigue el aviso de 500 kB), sin React en la raíz. **797 pruebas en 59 suites en una sola corrida** en la base de Claude (`revision_avisos_test`). CRLF y `git diff --check` limpios.

### Revisión (avisos nuevos y anteriores)

- **Sin hallazgos de seguridad.** Usa la misma ruta para marcar leídos, con los ids de los avisos del propio dueño; el servidor sigue filtrando por barbería y destinatario.
- **Claude revisó las capturas** a 360 y 1280 px y **probó en el navegador** tocar «Cliente no vino»: lleva a la Agenda, la campana queda en cero y al reabrir solo están los anteriores.
- **Ajuste pedido por el dueño:** sin avisos nuevos ya no sale «Más recientes arriba».
- **Primera tarea en paralelo.** Codex trabajó en una carpeta aparte (`orca/workspaces/…/avisos-nuevos-anteriores`), con su base y su puerto, mientras otra tarea usaba la carpeta principal. La documentación se escribió después del merge de la otra, para que los dos PR no chocaran.

## 2026-12-31 · Eliminar promociones sin uso y avisos con nombre (rama `feat/eliminar-promociones`)

Hecha por Codex y revisada por Claude. Con migración: `db/31-promotion-delete.sql`.

- **Qué pasaba.** Una promoción solo se podía apagar, así que las de prueba o las creadas por error se quedaban para siempre en «Apagadas». Además, los avisos de promociones no decían quién hizo el cambio («Se apagó la promoción X»), aunque la base ya guardaba al autor.
- **Qué cambia.** En el menú «…» aparece «Eliminar» (rojo, con papelera) **solo si la promoción nunca se usó**, esté activa, pausada o apagada. Pide confirmar: «¿Eliminar «X»? Se borra para siempre y no se puede deshacer.» Las usadas no lo ofrecen y, al apagarlas, se explica: «No se puede eliminar porque ya se usó; sus usos siguen en los resultados.» Los avisos ahora dicen quién: «Ana activó…», «Ana pausó…», «Ana apagó…», «Ana cambió las condiciones de…», «Ana encendió/apagó «Usar promociones»…» y el nuevo «Ana eliminó la promoción X.», que lleva a la lista sin resaltar nada.
- **«Ya se usó»** quiere decir que hay un cobro con esa promoción o una cita a la que se le ofreció, aunque la cita se haya cancelado.
- **Dónde.** Migración 31: `GRANT DELETE ON promotions` a `app_user` y `api_user`, `promotion.deleted` en la lista de tipos de aviso y dos índices parciales (`appointment_charges (shop_id, promotion_id)` y `appointments (shop_id, offered_promotion_id)`). `eliminarPromocion` en `promotions.service.ts`; ruta `DELETE …/promotions/:id` (204) en `panel.routes.ts`; campo `used` en el contrato; `useDeletePromotion` en `hooks.ts`; simulaciones actualizadas.
- **Comprobado:** tipos y compilación de raíz y `web/` (sigue el aviso de 500 kB), sin React en la raíz. **806 pruebas en 59 suites** en la base de Claude (`revision_eliminar_test`). CRLF y `git diff --check` limpios.

### Revisión (eliminar promociones)

- **Seguridad · informativo.** Hasta ahora la base de datos prohibía borrar promociones a los roles de la aplicación (`db/23` hacía `REVOKE DELETE`). La migración 31 lo permite. Lo que protege el historial ahora son tres cosas, todas con pruebas: la app revisa «ya se usó» con la fila bloqueada (`FOR UPDATE`); las llaves foráneas de cobros y citas hacen que la base rechace el borrado (error 23503, que la app responde como 409) aunque alguien cobre con la promoción en ese mismo instante; y RLS impide borrar las de otra barbería (404 por la API y 0 filas directo en la base). Solo borra quien tiene `promotions.manage`: el barbero y un administrador sin ese permiso reciben 403. **Para recordar:** si una tabla nueva guarda una promoción, debe llevar llave foránea a `promotions`, o se podría borrar una promoción que sí se usó.
- **Rendimiento · ajuste aplicado.** Calcular «ya se usó» para cada promoción buscaba en todas las citas y cobros de la barbería sin índice. Con miles de citas, abrir Promociones se habría puesto lento. El dueño aprobó agregar dos índices parciales en la misma migración.
- **Claude revisó las capturas** a 360 y 1280 px y **probó en el navegador**: borrar una pausada sin uso, que las usadas no ofrecen «Eliminar», los textos de los avisos con nombre y que el aviso de una promoción eliminada lleve a la lista.
- **Nota:** al inicio Codex lanzó por error `npx vitest` (el proyecto usa Jest). Lo interrumpió; quedó una copia en la caché temporal de npx, sin cambios en `package.json` ni en `package-lock.json`.

## 2026-12-31 · Horario del barbero sin desborde en celular (rama `fix/horario-barbero-movil`)

Hecha por Codex y revisada por Claude. Solo web: `web/src/panel/BarberTabs.tsx`. Sin migración.

- **Qué pasaba.** En la ficha de un barbero, la pestaña Horario se salía de la pantalla por debajo de unos 398 px: cada bloque tenía dos campos de hora de ancho fijo (136 px), el guion y la papelera, y la fila no se encogía. Se había anotado como pendiente en la revisión de la parte 2 de R9.
- **Causa de fondo.** La pestaña es una cuadrícula sin columnas definidas en celular. Una columna así no se encoge por debajo del ancho de su contenido, así que aunque los campos pudieran achicarse, la tarjeta no los dejaba.
- **Qué cambia.** La cuadrícula usa `grid-cols-1` en celular. Los campos de hora se encogen (`min-w-0 flex-1`) con 136 px como máximo; el guion y la papelera no se encogen (la papelera conserva 36 px de toque). En celular, los campos usan 4 px de relleno y letra de 12 px, y la separación baja a 4 px, para que «09:00 AM» quepa entero a 320 px. Desde 640 px todo queda como antes.
- **Comprobado:** tipos y compilación de raíz y `web/` (sigue el aviso de 500 kB). CRLF y `git diff --check` limpios. No se corrió la suite de Jest: el cambio es solo de estilos de la web.

### Revisión (Horario en celular)

- **Sin hallazgos de seguridad.** Solo cambian clases de estilo.
- **Claude revisó las capturas** a 320, 360 y 1280 px, en el tema oscuro y en `clasico`, y **probó en el navegador** a 320 px con tres bloques en un día: la página no se desplaza de lado y los campos miden 87 px. Ausencias y Datos tampoco desbordan. En computador se ve igual que antes.
- **Letra de 12 px en celular.** Se lee bien en las capturas. Si en un teléfono real se ve pequeña, la alternativa es dejar 14 px y pasar la papelera a otra línea en pantallas muy angostas.
- Codex llegó a su límite de uso a mitad de la tarea y Orca lo reanudó solo cuando se restableció, sin perder trabajo.

## 2027-01-01 · Partir la web en trozos (B1, rama `perf/partir-web`)

Hecha por Codex y revisada por Claude. Solo web. Sin migración ni cambios de la API.

- **Qué pasaba.** La compilación generaba un solo archivo JS de 750 kB (224 kB comprimido) y Vite avisaba que pasaba de 500 kB. Un cliente que abría la reserva desde el celular descargaba también todo el panel del dueño, porque `router.tsx` importaba todas las páginas de forma directa.
- **Qué cambia.**
  - Las 20 páginas del panel y la de invitación se cargan con `lazyRouteComponent` de TanStack Router: cada una baja cuando se abre (o antes, al pasar el dedo o el ratón por el enlace, con la precarga que ya existía). Las rutas, sus parámetros y los tipos no cambian.
  - La reserva (`Wizard`) se queda en el archivo principal para pintar sin esperar otra descarga.
  - Mientras baja una página, el router muestra `PanelLoading` (`defaultPendingComponent`), el mismo indicador que ya usaba el panel. Se movió de `PanelHome.tsx` a su propio archivo `panel/PanelLoading.tsx` para que la reserva no arrastre el panel solo por ese indicador.
  - Las plantillas de promociones pasaron a `panel/promotionTemplates.ts`; `promotionForm.ts` las vuelve a exportar. Siguen en un solo lugar. Así la ruta «nueva promoción» valida la plantilla sin cargar todo el formulario.
  - **Tras publicar una versión nueva**, una pestaña abierta puede pedir un trozo que ya no existe. `main.tsx` escucha `vite:preloadError` y recarga la página una sola vez, con una marca en `sessionStorage` compartida con la que usa TanStack, para no recargar dos veces ni entrar en un ciclo.
- **Medidas (archivo principal, normal / comprimido):** antes 750 / 224 kB; ahora **492 / 154 kB (31 % menos)** y sin el aviso de 500 kB, sin subir el límite. La reserva descarga solo ese archivo y el CSS. Al entrar al panel se suman `PanelHome` y `AuthPages` (35 / 11 kB); las demás páginas pesan entre 3 y 47 kB cada una (Ajustes es la mayor, 47 / 16 kB).
- **Comprobado:** tipos y compilación de raíz y `web/`, sin React en la raíz. Las 14 suites que usan archivos de `web/` (157 pruebas) en la base de Claude (`revision_partir_test`). CRLF y `git diff --check` limpios.

### Revisión (partir la web)

- **Sin hallazgos de seguridad.** No cambian permisos, la API ni la política de seguridad de Vercel: los trozos salen del mismo dominio, como pide `script-src 'self'`.
- **Claude midió con la versión compilada** que `/` solo descarga el archivo principal y el CSS, y **probó en el navegador** con datos simulados entrar por un enlace directo a «Nueva promoción» (vuelve ahí tras iniciar sesión, con sus parámetros) y recorrer Agenda, Clientes, Barberos, Servicios, Ajustes, Equipo e Inicio. Solo fallaron el favicon y la consulta de WhatsApp en Ajustes, que ya fallaba con datos simulados.
- **Codex probó la recarga tras publicar:** al renombrar el trozo de Equipo y navegar ahí, la página se recargó una sola vez.
- **Para vigilar:** el archivo principal quedó en 492 kB, cerca del límite de 500. Si una función nueva lo pasa, el siguiente paso es separar React y TanStack en un trozo aparte (`build.rolldownOptions.output.codeSplitting`), no subir el límite.

## A5 · Pruebas que no fallen por tiempo

1 ene 2027 · Rama `test/pruebas-estables`.

Con el equipo cargado, algunas pruebas agotaban los 5 segundos durante la preparación. Cada llamada a `resetDb()` abría un pool de administrador y ejecutaba varios `TRUNCATE`. PostgreSQL recreaba archivos incluso para tablas casi vacías.

En `src/api/db.ts`, cada archivo de pruebas reutiliza un pool de administrador de una conexión. El borrado con `DELETE` empieza por las tablas hijas y comparte cliente y transacción con la restauración de Filo. Si falla, se revierte todo. `closeDb()` cierra ambos pools aunque nunca se haya abierto el de administrador. Jest da 15 segundos de margen para equipos cargados. Se mantienen scrypt y los límites específicos existentes.

La prueba de `tests/reset-db.test.ts` crea una cita con cliente, una promoción, una cuenta y otra barbería con barbero. Comprueba que desaparecen y que vuelven el perfil, el contador, los precios, los barberos, las asignaciones, los componentes y los horarios de la demo.

**Mediciones locales en `codex_estables_test`.** Los tiempos de `npm test` incluyen el arranque y la preparación de la base.

| Medición | Antes | Después |
| --- | --- | --- |
| Media de 10 llamadas seguidas a `resetDb()`, incluida la primera | 208,8 ms | 73,8 ms |
| `npm test` completo | 407,77 s (806 pruebas) | 204,41 s, 156,50 s y 198,74 s (807 pruebas cada vez) |
| `npm test` con la compilación web en paralelo | Sin medir | 331,72 s (807 pruebas) |

Las cuatro corridas pasaron. También pasaron ambas compilaciones y TypeScript, sin archivos de React ni TSX de la web en la compilación raíz.

Las 18 tablas con `shop_id` ya estaban cubiertas. El borrado anterior conservaba la única secuencia, `audit_log_id_seq`, igual que ahora. La migración 04 reemplazó la secuencia de citas por `shops.appointment_seq`, que se vuelve a poner en cero.

**Revisión de Claude · 1 ene 2027.** Aprobada sin correcciones. En su propia base (`revision_estables_test`) pasaron 807 pruebas en 60 suites en 150 s, y otra vez las 807 con la web compilándose al mismo tiempo (158 s), el caso que antes hacía fallar. Tipos y compilación de la raíz, sin React en la raíz, CRLF y `git diff --check` limpios. Revisó que el orden de borrado respete las relaciones, que la transacción se deshaga si algo falla y que `closeDb()` siga sirviendo fuera de las pruebas. Sin migración y sin cambios en la app.

## D1 · Parte 1: API de Mis citas

**1 ene 2027 · Codex · `feat/d1-citas-api`.** La migración 32 agrega enlaces personales de 24 horas con RLS, plazo de cambio por barbería y dos tipos de aviso. La API permite consultar, cancelar y mover citas futuras propias sin cobro. El cambio bloquea la fila, reutiliza las reglas de reserva, conserva el código y recalcula la promoción. Un conflicto deja intacta la cita anterior. El perfil del panel guarda el plazo con `profile.manage`.

El dueño y los administradores con `appointments.create` o `appointments.cancel` reciben el aviso en Agenda. Por decisión del coordinador, el barbero sigue sin bandeja ni entregas. El registro guarda el código y el celular enmascarado, sin cuenta. El gancho `onClientChanged` se ejecuta tras responder. Los enlaces se depuran 30 días después de vencer, igual que las sesiones, y se eliminan al borrar los datos del cliente.

**Comprobado en `codex_d1_test`.** La migración conservó el aviso previo `promotion.deleted` y asignó 120 minutos a la barbería existente. Pasaron las 817 pruebas de 61 suites de la corrida completa. Después pasaron las 12 pruebas de D1, incluidas dos adicionales sobre cambios simultáneos y fallo del gancho sin nombre de cliente. Pasaron los tipos y las compilaciones de la raíz y la web. La lista de TypeScript de la raíz no incluyó React ni TSX de la web. Se probaron en memoria los tres escenarios MSW, el cambio de hora y la cancelación.

Quedan la revisión de Claude, la página y el control de Ajustes, y la integración con WhatsApp. La migración solo se probó en local.

**Revisión de Claude · 1 ene 2027 (parte 1).** Aprobada sin correcciones. En su propia base (`revision_d1_test`) pasaron 819 pruebas en 61 suites, con la versión final y las 12 de D1 (solo las citas propias; otra barbería y otro celular responden «no existe»; enlace vencido; cobrada intacta; mover conserva el código y recalcula la promoción; hora inválida o carrera perdida dejan la cita original; avisos sin autor y sin barbero; registro enmascarado; gancho; límite de intentos). Tipos y compilación de la raíz y de `web/`, sin React en la raíz, CRLF y `git diff --check` limpios. Claude revisó que la cita se bloquee antes de cambiarla, que un choque de horario deshaga toda la transacción y que el teléfono no salga en ninguna respuesta. Migración 32 aplicada en Neon `develop` el 1 ene 2027 con permiso del dueño y anotada en `schema_migrations` en la misma transacción: RLS activo con 2 políticas, `api_user` puede leer, crear y borrar pero no modificar, las 3 barberías quedaron con plazo de 120 minutos y los tipos de aviso conservan `promotion.deleted`. `production` no se tocó.

## D1 · Parte 2: página Mis citas

**1 ene 2027 · Codex · `feat/d1-citas-web`.** La ruta pública `/mis-citas` carga aparte. Muestra las citas pendientes, pide confirmación para cancelar y reutiliza el selector de hora y el historial de la reserva. La barbería se completa con el perfil público. Cada tarjeta usa `canChange` para ofrecer las acciones o remitir a WhatsApp con el código de la cita. El saludo evita indicar un plazo que la respuesta pública no incluye. Ajustes permite cambiarlo con el permiso existente y conserva valores personalizados.

**Comprobaciones.** Pasaron 162 pruebas de 15 suites que importan la web en `codex_d1p2_test`, los tipos y las compilaciones de la raíz y de la web. La raíz no incluyó React ni TSX de la web. El archivo principal pasó de 492,8 a 493,61 kB. Mis citas se carga aparte en 7,43 kB.

En Edge con MSW se comprobó la cancelación, el conflicto de las 11 y el cambio posterior, el botón atrás, el plazo vencido al confirmar, la lista vacía y los errores de enlace y conexión. Se revisaron el foco con teclado y el movimiento reducido. Se guardó el plazo simulado y ambos avisos abrieron su cita en Agenda. Capturas en `.playwright-mcp/d1p2/` a 360 × 800 y 1280 × 800 en Mafia y Clásico, con una vista adicional en Oro y el panel en su tema habitual. Quedan la revisión de Claude y el bot de la parte 3.

**Revisión de Claude · 1 ene 2027 (parte 2).** Aprobada sin correcciones. En su propia base (`revision_d1p2_test`) pasaron 824 pruebas en 62 suites. Tipos y compilación de la raíz y de `web/`, sin React en la raíz, CRLF y `git diff --check` limpios; archivo principal en 493,61 kB y Mis citas aparte en 7,43 kB. Claude recorrió en Edge una reserva completa hacia adelante y con atrás/adelante del navegador (barbero, servicio, hora, resumen y vuelta), porque el historial ahora es un gancho compartido, y confirmó que sigue igual. En Mis citas, «Cambiar hora» y atrás vuelven a la lista, y un segundo atrás sale de la página; los enlaces `vencido` y `vacio` muestran su pantalla. Revisó que las acciones dependan de `canChange` y que el servidor siga siendo quien decide; que un choque de horario devuelva al paso de la hora con aviso; que un enlace vencido al confirmar muestre la pantalla de vencido; y que el número de WhatsApp use el prefijo 57 como el resto del panel. Se revisaron las capturas en los tres temas.

Detalles menores que quedan anotados, sin bloquear: el saludo dice «si aún estás a tiempo» sin cifra porque la API pública no envía el plazo (si se quiere la cifra, es agregar el campo a la respuesta del enlace); con la lista vacía ese saludo sobra; y los textos simulados de los avisos son más cortos que los reales.

## D1 · Parte 3 · Mis citas por WhatsApp

**1 ene 2027 · Codex · `feat/d1-citas-bot`.** El tercer botón del saludo y los pedidos breves de consulta, cancelación o cambio envían un enlace personal de 24 horas. Comparte el tope de enlaces de reserva. Las frases largas y las respuestas a una confirmación pendiente siguen en el asistente. La ayuda se pide por escrito y sigue disponible en los mensajes antiguos. La confirmación de reserva indica qué escribir y el enlace de WhatsApp de la web prepara «mis citas».

El cambio de hora y la cancelación generan mensajes de texto desde el número de la barbería. Si falta la línea o falla el envío, el cambio se conserva. Las pruebas incluyen el enrutamiento por barbería, el tope, los números extranjeros y los errores de creación y envío.

**Comprobaciones.** Pasaron 846 pruebas en 62 suites en `codex_d1p3_test`, los tipos y las compilaciones de la raíz y de la web. Sin React en la raíz. En Edge con la API local, el simulador y Gemini apagado se comprobó el saludo, el pedido escrito, la apertura del enlace, el cambio de las 10 a. m. a las 6:30 p. m., la cancelación con el mismo enlace y ambos mensajes. Se cerró el servidor. Seis capturas en `.playwright-mcp/d1p3/` a 390 × 844 y 1280 × 900. En la tercera, la máscara del celular cubre parte del nombre de la barbería. Queda la revisión de Claude.

**Revisión de Claude · 1 ene 2027 (parte 3).** Aprobada sin correcciones. En su propia base (`revision_d1p3_test`) pasaron 846 pruebas en 62 suites. Tipos y compilación de la raíz y de `web/`, sin React en la raíz, CRLF y `git diff --check` limpios; archivo principal de la web en 493,56 kB. Claude revisó que las palabras clave se comparen sin mayúsculas, tildes ni signos («¿MÍS CITAS?!» funciona); que con un Sí/No pendiente y en frases largas («cancela la cita A003») el texto siga yendo al asistente; que el botón antiguo «Necesito ayuda» siga respondiendo; que el enlace de Mis citas comparta el tope con el de reservar y rechace números extranjeros; que el registro no lleve el token ni el celular completo; y que un fallo al avisar el cambio no deshaga la cita. Revisó las seis capturas del simulador: menú con «Mis citas», línea nueva en la confirmación, lista, mensaje de cambio con la hora anterior y mensaje de cancelación. El recuadro gris de la tercera es la máscara que tapa el celular en la captura, no parte de la página.

Queda anotado: si el cliente cambia la cita cerca del final de las 24 horas del enlace, WhatsApp puede rechazar el aviso por estar fuera de su ventana; el cambio se conserva y solo se registra. Para evitarlo haría falta una plantilla de Meta (fuera de este plan). Con esta parte, D1 queda completo.

## D1 · Bandeja de avisos para el barbero

**1 ene 2027 · Codex · `feat/avisos-barbero`.** Al cancelar o cambiar una cita desde Mis citas, el cliente avisa también al barbero de esa cita si tiene cuenta. El aviso incluye nombre, barbero y horario, sin teléfono. La API limita la consulta y la lectura por barbería y destinatario. Para el barbero también verifica la ficha actual y los dos tipos de aviso permitidos, incluso si antes tuvo otro rol. Las demás rutas mantienen sus permisos. Sin migración.

La campana, la bandeja y los avisos emergentes usan los componentes del panel. Mis citas lee `?dia=AAAA-MM-DD` y abre la fecha nueva tras un cambio o el día de la cancelación aunque quede vacío. Si falta la fecha, es inválida o está fuera de hoy y los siete días siguientes en Bogotá, muestra hoy.

**Comprobaciones.** Pasaron 849 pruebas en 62 suites en `codex_barbero_test`, los tipos y las compilaciones de raíz y web. Sin React en la raíz. Archivo principal de la web de 493,62 kB. En Edge con simulaciones se comprobaron el contador, la lectura al cerrar, el historial, la navegación desde ambos avisos y la lectura individual desde un aviso emergente. Hay 12 capturas en `.playwright-mcp/barbero/` a 360 × 800 y 1280 × 800. El panel fija Oro. Para revisar Clásico se cambió el tema solo en la vista previa del navegador. Queda la revisión de Claude.

**Revisión de Claude · 1 ene 2027 (bandeja del barbero).** Aprobada sin correcciones. En su propia base (`revision_barbero_test`) pasaron 849 pruebas en 62 suites. Tipos y compilación de la raíz y de `web/`, sin React en la raíz, CRLF y `git diff --check` limpios; archivo principal de la web en 493,62 kB. Claude revisó que el permiso nuevo (`requireShopMember`) se use solo en las dos rutas de avisos y que la prueba que recorre todas las rutas del panel siga exigiendo 403 en las demás; que `barberId` solo exista en la sesión cuando el rol es barbero, así que el dueño y los administradores no cambian; que el barbero vea y marque solo filas dirigidas a su cuenta, de su ficha actual y de los dos tipos de cambio del cliente (una fila vieja de otra ficha o de una promoción queda oculta aunque exista); que otra barbería siga respondiendo 404; que el aviso no lleve el teléfono; y que si el barbero no tiene cuenta el dueño reciba igual los dos avisos. Revisó las capturas a 360 y 1280: campana con contador junto a «Salir», bandeja abajo en celular y a la derecha en escritorio, y «Cita cambiada» abre Mis citas en «Mañana · sábado, 2 de enero» con la cita de Mateo.

Detalle menor anotado: los textos de los avisos simulados («de pasado mañana») no siguen el formato real, que usa la fecha («del 6 ene, 10:00 a. m.»). No afecta a producción.

## R5 · Parte 1 · Calificación después del cobro · 1 ene 2027

Codex implementó la migración 33, el interruptor apagado por defecto, los enlaces de siete días, el envío por WhatsApp después del cobro y las rutas públicas y del panel. El permiso `ratings.view` limita las estrellas de la agenda y la ficha, la lista, el resumen y los avisos de una o dos estrellas. Al retirar el permiso también se ocultan los avisos anteriores. El registro `rating.create` no identifica una cuenta y enmascara el celular.

Pasaron 857 pruebas en 63 suites con `codex_r5_test`, TypeScript y las compilaciones de raíz y web. La raíz no incluye React. El archivo principal web pesa 494,50 kB. Se probaron el envío simulado, el fallo de entrega, la concurrencia, la anulación antes y después de calificar, los permisos y la separación por barbería. No se enviaron mensajes reales ni se aplicó la migración en Neon. Quedan la revisión de Claude y las partes web y bot.

**Revisión de Claude · 1 ene 2027 (parte 1).** Aprobada sin correcciones. En su propia base (`revision_r5_test`) pasaron 857 pruebas en 63 suites. Tipos y compilación de la raíz y de `web/`, sin React en la raíz, CRLF y `git diff --check` limpios; archivo principal de la web en 494,50 kB. Claude revisó la migración 33: es aditiva, las dos tablas llevan `shop_id`, RLS y permiso para `api_user`, y nadie puede editar ni borrar una calificación. Revisó que el enlace se cree dentro de la transacción del cobro y después de la última validación que puede fallar, y que el mensaje salga solo tras confirmar, así que un cobro rechazado no deja enlaces ni manda nada; que un fallo del envío solo registre el celular enmascarado, sin el enlace ni el error de Meta; que calificar bloquee la cita y relea el enlace, de modo que dos envíos a la vez guardan una sola calificación; que el token decida la barbería y una pista `?shop=` de otra responda «no existe»; que un cobro anulado antes de calificar invalide el enlace; que las estrellas se quiten de la agenda, la ficha y los cobros para quien no tenga `ratings.view`, y que la prueba que recorre todas las rutas del panel siga dando 403 al barbero en las dos nuevas; y que el perfil público no exponga `askRating`. Migración 33 aplicada en Neon `develop` el 1 ene 2027.

Anotado para la parte 2: el aviso de calificación baja usa por ahora el ícono de campana; conviene una estrella. El archivo principal de la web queda a 5,5 kB del límite de 500 kB, así que la página `/calificar` debe cargarse aparte, como Mis citas.

## 1 ene 2027 · R5, parte 2 · Calificaciones en la web y el panel

El cliente califica desde el enlace con una a cinco estrellas y hasta 500 caracteres opcionales. Puede reintentar sin perder lo escrito. El dueño activa el envío en Ajustes. Con el permiso correspondiente se ven el promedio mensual de la barbería y de cada barbero, las tres últimas calificaciones y las estrellas del historial. El aviso de nota baja usa una estrella y abre la ficha cuando se puede identificar al cliente y consultar sus datos. En los demás casos abre Inicio.

Con simulaciones se comprobaron el teclado, el límite del comentario, el reintento, los enlaces usados, vencidos e inexistentes, el guardado de Ajustes, el permiso en Equipo y el recorrido del aviso a la ficha. Se revisaron 24 capturas en dos tamaños en `.playwright-mcp/r5/`. Pasaron 861 pruebas en 64 suites en la base local `codex_r5w_test`, los tipos y ambas compilaciones. Sin React en la raíz. Archivo principal de 494,88 kB y página aparte de 4,02 kB. Sin cambios de API ni migraciones. Pendiente de revisión de Claude.

**Revisión de Claude · 1 ene 2027 (parte 2).** Aprobada sin correcciones. En su propia base (`revision_r5w_test`) pasaron 861 pruebas en 64 suites. Tipos y compilación de la raíz y de `web/`, sin React en la raíz, CRLF y `git diff --check` limpios; archivo principal de la web en 494,88 kB y `/calificar` aparte en 4,02 kB. Claude revisó que las estrellas sean un grupo de opciones real (se eligen con teclado y el lector de pantalla dice «3 estrellas»), que el botón quede inactivo hasta elegir y que un error de envío conserve lo escrito; que la tarjeta de Inicio, el promedio del barbero y las estrellas de la ficha dependan de «Ver calificaciones» (y que el servidor las quite igual sin ese permiso); que el interruptor de Ajustes solo aparezca con permiso de perfil; y que el aviso de nota baja busque la ficha solo al tocarlo y con permiso de clientes. Solo usa tokens de tema. Revisó las 24 capturas: página pública en Mafia y Clásico (calificar, gracias, ya calificada, vencida) y, en Oro, Inicio, Ajustes, ficha y barbero en celular y computador.

Detalle menor anotado: la pantalla «Este enlace venció» no explica qué hacer; podría sumar una línea como «Los enlaces duran 7 días».

**Revisión de Claude · 1 ene 2027 (parte 3).** Aprobada sin correcciones. En su propia base (`revision_r5b_test`) pasaron 875 pruebas en 64 suites. Tipos y compilación de la raíz y de `web/`, sin React en la raíz, CRLF y `git diff --check` limpios; archivo principal de la web en 494,88 kB y `/calificar` en 4,12 kB. Claude revisó que el bot tome el enlace con un solo `UPDATE … WHERE sent_at IS NULL` sobre un `SELECT … FOR UPDATE SKIP LOCKED`, así que dos mensajes seguidos no mandan el botón dos veces; que solo cuente si sigue sin usar, vigente, con cobro (anular el cobro borra la fila del cobro y el enlace sin usar), sin calificación, del mismo celular, con celular válido y con «Pedir calificación» encendido; que si el envío falla se libere solo un enlace sin usar; que no se ofrezca con un ✅/❌ pendiente ni en la demo; que un error nunca impida la respuesta normal, y que el registro lleve solo el celular enmascarado (la prueba comprueba que no salen el token, la URL ni el error de Meta). El texto del botón quedó en una sola función para el cobro y el bot. Revisó las capturas del simulador (saludo y después «Calificar») y de la pantalla vencida con «Los enlaces duran 7 días.» en Mafia y Clásico.

Detalle menor anotado, sin acción: si el cliente escribe justo mientras sale el botón del cobro (antes de que se marque `sent_at`), podría recibirlo dos veces. La ventana es de milisegundos y el efecto es un mensaje repetido, no un dato expuesto.

## Agenda diaria · Citas cortas (D2) · 1 ene 2027

En `DayView`, el botón crece hasta 24 px sin mover ni estirar la tarjeta. Respeta la mitad de cada hueco y los límites del día. Dos citas cortas seguidas conservan su tamaño. El foco rodea el dibujo. Con MSW en Oro a 360 y 1280 px, tocar 6 px por encima y por debajo de una tarjeta de 10 px abrió su detalle sin desborde horizontal. Capturas en `.playwright-mcp/agenda-corta/`. Pasaron 882 pruebas en 65 suites con `corta_test`, los tipos y ambas compilaciones. Sin React en la raíz. Archivo principal de 494,88 kB. Pendiente de revisión de Claude.

**Revisión de Claude · 1 ene 2027 (D2).** Aprobada sin correcciones. En su propia base (`revision_corta_test`) pasaron 882 pruebas en 65 suites. Tipos y compilación de la raíz y de `web/`, sin React en la raíz, CRLF y `git diff --check` limpios; archivo principal en 494,88 kB. Claude revisó `touchArea`: la regla va por la altura visible (también los 20 min, que miden 22 px), cada lado crece como mucho hasta la mitad del hueco con la vecina y hasta el borde del día, lo que no cabe en un lado pasa al otro, dos cortas contiguas o una superposición dejan el área original, y las citas desordenadas o canceladas encimadas no rompen el cálculo. La tarjeta visible conserva su posición y tamaño; el botón transparente es el área de toque y el foco (`outline-text`) y el hover se aplican al dibujo. Revisó las capturas en Oro a 360 (también con foco) y 1280. Con esto se cierra el pendiente menor «una cita de 10 minutos mide unos 10 px y en el celular cuesta tocarla».

## Simulaciones · Citas próximas (A4) · 1 ene 2027

Cada barbero tiene una reserva sin celular en su próximo día laboral. Al cierre, la ficha y la lista siguen mostrando una cita por delante. La Agenda de hoy y «Faltó hoy» conservan las mismas citas.

**Revisión de Claude · 1 ene 2027 (A4).** Aprobada sin correcciones. Claude encontró que la diferencia no era solo de los datos: «citas próximas» cuenta las reservadas desde ahora y «Faltó hoy» lista las reservadas del día completo, también las que ya pasaron. El dueño decidió dejar la app así (a los clientes de la mañana también les afectó la falta) y arreglar solo las simulaciones. En su propia base (`revision_a4_test`) pasaron 882 pruebas en 65 suites; tipos, compilaciones, sin React en la raíz, CRLF y `git diff --check` limpios; archivo principal en 494,88 kB. Revisó que las tres reservas nuevas (`A020` a `A022`) caigan en el próximo día laboral de cada barbero, con un servicio que cada uno hace, sin celular ni cliente enlazado (no tocan fichas ni resultados), y que la escena de hoy (`A003` a `A009`) siga igual. Revisó las capturas a las 20:00: ficha de Andrés con «1 cita próxima», Barberos con «1 cita por delante» en los tres y la Agenda de hoy sin cambios.

## 2027-01-01 — Cita nueva en la campana del barbero

La web, WhatsApp, el MCP y el panel guardan `appointment.booked` en la misma transacción que la cita. Solo lo recibe el barbero asignado si tiene cuenta. Muestra cliente, servicio y hora, sin celular ni precio, y abre Mis citas en ese día. La migración 34 se probó en local y queda pendiente en Neon.

Posible mejora: avisar también al barbero cuando el equipo cancela o mueve una cita desde el panel.

**Revisión de Claude · 1 ene 2027 (aviso de cita nueva).** Aprobada sin correcciones. Sin hallazgos de seguridad: el aviso no lleva celular ni precio, solo lo recibe la cuenta del barbero asignado (no el dueño ni el equipo, ni otros barberos, ni otra barbería) y la bandeja del barbero sigue filtrando por su ficha actual. Revisó que el aviso se guarde en la misma transacción que la cita (si la cita se deshace, el aviso también), que la lista de destinatarios se lea antes de abrirla, que dentro de una transacción ajena el SAVEPOINT siga protegiendo la carrera por la misma hora, y que los nombres genéricos («Cliente WhatsApp», cliente sin cita) se muestren como «Un cliente». `knownName` y `FALLBACK_CLIENT_NAME` pasaron a `booking.service` sin crear importaciones circulares. Los barberos no crean citas desde el panel, así que no se avisan a sí mismos. En su propia base (`revision_aviso_test`) pasaron 890 pruebas en 65 suites; tipos, compilaciones, sin React en la raíz, CRLF (también `db/34`) y `git diff --check` limpios; archivo principal en 494,90 kB. Capturas en Oro: campana a 360 y 1280 px con «Cita nueva» e ícono de calendario, y Mis citas del 2 de enero con Nicolás a las 11:00 a. m.

## 2027-01-01 — Avisos de cancelación en la campana del barbero

Cuando el cliente cancela por WhatsApp, el agente o el MCP, reciben el mismo aviso que con el enlace web el dueño, el equipo con permiso para crear o cancelar citas y el barbero asignado si tiene cuenta. Si cancela el dueño o alguien del equipo desde el panel, solo la cuenta del barbero asignado recibe `appointment.cancelled`, con el nombre de quien canceló. El aviso se guarda junto con la cancelación en una sola transacción y omite el celular y el precio.

Con MSW y el tema Oro, a 360 y 1280 px, al tocar el aviso se abrió Mis citas del día correspondiente sin mostrar la cita cancelada. Capturas en `.playwright-mcp/aviso-cancelacion/`. La migración 35 se limita a las pruebas locales y queda pendiente en Neon.

**Revisión de Claude · 1 ene 2027 (avisos de cancelación).** Aprobada sin correcciones. Sin hallazgos de seguridad: ningún aviso lleva celular ni precio; el de WhatsApp, agente y MCP usa la misma audiencia que el enlace web (dueño, equipo con permiso de citas y barbero de la cita), y el del panel (`appointment.cancelled`) llega solo a la cuenta del barbero asignado, con quien canceló como actor. El cierre del reporte de «no vino» sigue guardando el identificador de quien canceló (`action.actor?.id`). Revisó que la audiencia se lea antes de abrir la transacción, que el aviso se guarde junto con la cancelación y que una cancelación rechazada (ya cancelada, cobrada o inexistente) no deje avisos. En su propia base (`revision_cancelacion_test`) pasaron 897 pruebas en 65 suites; tipos, compilaciones, sin React en la raíz, CRLF (también `db/35`) y `git diff --check` limpios; archivo principal en 494,92 kB. Capturas en Oro: campana a 360 y 1280 px con «Cita cancelada» arriba, y Mis citas del 2 de enero sin la cita cancelada.

## 2027-01-02 — Marcos de la foto del barbero y temas nuevos

La web de reservas deja el color naranja sobre azul que venía de un video de referencia y estrena el tema Vino como predeterminado, junto con cuatro temas nuevos (Bosque, Violeta, Rosa y Acero); Oro, Menta, Eléctrico y Clásico se quedan, nueve en total. Cada barbería elige en Ajustes el «Marco de la foto» del barbero entre siete: Original (arco), Tarjeta, Visor, Cápsula, Diagonal, Contorno y Boleto, cada uno con su animación de entrada y salida al cambiar de barbero (solo opacidad si el celular pide menos movimiento). Los números 1..N se cambiaron por miniaturas redondas con el nombre; con 5 barberos o más la fila se desliza de lado, centra al elegido y muestra «n de total». Migración 36: las barberías con «mafia» pasan a «vino» y se agrega `photo_frame` con «arco» por defecto, así nadie ve cambios en el marco. La tarjeta de WhatsApp usa los colores de Vino.

**Revisión de Claude · 2 ene 2027 (marcos y temas).** Aprobada con una corrección menor: `web/.env.example` aún sugería `VITE_THEME=mafia` (un valor desconocido cae en Vino, así que no rompía nada). Sin hallazgos de seguridad: el marco se valida con una lista cerrada en el contrato y en la base, `app_user` recibe UPDATE solo sobre la columna nueva y Ajustes desactiva el selector para quien no puede editar el perfil. Los parámetros `marco` y `barberos` de las simulaciones solo existen en MSW y sin ellos los datos son los de siempre. En Neon `develop` la regla de temas se llama `shops_theme_check`, igual que en la migración. En su propia base (`revision_marcos_test`) pasaron 898 pruebas en 65 suites; tipos, compilaciones, sin React en la raíz, CRLF y `git diff --check` limpios; archivo principal en 496,17 kB. Capturas de los siete marcos en distintos temas, la transición, 1, 3, 5 y 10 barberos y Ajustes, a 390 y 1280 px, en `.playwright-mcp/marcos/`.

## 2027-01-02 — Catálogo de servicios con imágenes (R9)

Las barberías ya no empiezan de cero al crear servicios. Hay un catálogo fijo de 13 servicios con nombres neutros (Corte, Barba, Corte y barba, Corte infantil, Cejas, Diseño o líneas, Afeitado clásico con toalla, Tinte o mechas, Limpieza facial, Alisado o keratina, Manicure, Manicure con esmalte y Pedicure), cada uno con descripción, duración sugerida y foto. Corte, barba y corte y barba usan las fotos que ya existían; Codex creó las otras diez en el mismo estilo (WebP de 1200 × 600 en `web/public/img/services/`). En la bienvenida aparece el catálogo completo con miniaturas: vienen marcados Corte, Barba y Corte y barba, y para marcar otro hay que escribir su precio. En el panel, «Nuevo servicio» pregunta primero «Del catálogo» o «Crear uno propio»; el catálogo oculta los servicios que la barbería ya tiene (compara el nombre sin tildes ni mayúsculas) y, al elegir uno, llena el formulario, que se puede cambiar antes de guardar. La API recibe una `catalogKey` opcional y es el servidor el que pone la foto; sin clave, el servicio queda sin foto y el panel y la web de reservas muestran unas tijeras. No hubo migración.

**Revisión de Claude · 2 ene 2027 (catálogo de servicios).** Aprobada sin correcciones. Sin hallazgos de seguridad: la clave del catálogo se valida contra una lista cerrada (una clave inventada da 400) y la ruta de la foto sale de esa clave en el servidor, así que el cliente no puede poner una dirección de imagen cualquiera al crear (la prueba manda `imageUrl` y se ignora). Crear sigue pidiendo `services.manage`; la prueba del empleado sin permiso ahora manda también la clave. En las simulaciones, el GET de servicios pasó tal cual de `promotions.ts` a `services.ts` y se agregaron el POST y el alta. Detalle menor que ya existía antes: un servicio propio con el precio vacío se guarda en $0 sin avisar, tanto en la bienvenida como en la hoja; los del catálogo sí piden precio. En su propia base (`revision_catalogo_test`) pasaron 900 pruebas en 65 suites; tipos, compilaciones, sin React en la raíz, CRLF y `git diff --check` limpios; archivo principal en 498,02 kB (el límite es 500). Capturas de la bienvenida, el catálogo, el formulario, la web de reservas en Oro y Vino y la hoja de contacto de las 13 fotos, a 390 y 1280 px, en `.playwright-mcp/catalogo/`.
