# Plan R1: ficha e historial del cliente

Estado: **aprobado** (26 dic 2026); falta la validación legal (ver *Autorización de datos*). Requisito: [`REQUISITOS.md`](./REQUISITOS.md), R1.

**Hecho cuando:** al buscar un cliente en el panel se ve cuándo vino, qué servicio se hizo y con qué barbero (se cumple al terminar la parte 5). Las partes 6 a 8 completan el resto de R1.

## Reparto

| # | Parte | Rama | Migración | Agente | Depende de |
|---|---|---|---|---|---|
| 1 | Política de privacidad y aviso en la web | `feat/r1-privacidad-web` | — | Antigravity | — |
| 2 | Aviso en WhatsApp | `feat/r1-privacidad-whatsapp` | — | Codex | 1 |
| 3 | Tabla de clientes, autorización y borrado | `feat/r1-clientes-base` | `db/20-clients.sql` | Codex | 1 y 2 |
| 4 | API: buscar, ver, crear y corregir | `feat/r1-clientes-api` | — | Codex | 3 |
| 5 | Panel: buscar y ver historial | `feat/r1-clientes-panel` | — | Codex | 4 |
| 6 | Panel: crear y corregir ficha | `feat/r1-clientes-editar` | — | Codex | 5 |
| 7 | Reconocer al cliente al agendar | `feat/r1-clientes-agenda` | — | Codex | 5 |
| 8 | Cliente de paso, sin datos | `feat/r1-cliente-de-paso` | `db/21-walk-in.sql` | Codex | 7 |

Claude revisa cada parte antes de pasar a la siguiente. Van en orden, una a la vez: comparten `contract.ts`, `db.ts` y las pantallas de citas.

## Cómo funciona

- **Una ficha por celular y barbería.** Tabla `clients`; la misma persona en dos barberías tiene dos fichas separadas.
- **La crea la base, no el código.** Un trigger al insertar la cita busca o crea la ficha y la enlaza (`appointments.client_id`), igual que hoy se asignan el número y el precio. Cubre web, WhatsApp, panel y MCP, y también las citas que entren entre la migración y el despliegue.
- **La cita conserva el nombre con que se reservó.** Si alguien agenda para otra persona con su celular, la ficha no cambia de nombre.
- **"Vino" = cita pasada que no está cancelada ni marcada "No vino".** Hoy no se registra que el servicio se hizo; esa marca la necesita R2 y se diseña allá.
- **Dueño y empleado** buscan, crean y corrigen fichas. El registro de acciones guarda quién lo hizo (`owner_id`).
- **Cumpleaños: solo día y mes**, sin año.

## Autorización de datos (Ley 1581)

> **Pendiente:** un especialista en Ley 1581 debe validar esta sección **antes de tener clientes reales**. Hasta entonces, solo datos de prueba.

**Qué se guarda en la ficha:** `consent_at` (cuándo), `consent_source` (`web`, `whatsapp` o `panel`) y `consent_version` (fecha de la política aceptada, la constante `PRIVACY_VERSION`). Los tres van juntos: todos vacíos o todos llenos.

**Cómo se registra en cada canal:**

| Canal | Cómo acepta el cliente | Quién lo anota |
|---|---|---|
| Web | Toca "¡Confirmar cita!" con el aviso y el enlace a la política al lado (parte 1) | `reservarConSesion` |
| WhatsApp (chat) | Toca "✅ Sí, confirmar" en un mensaje que incluye el aviso y el enlace (parte 2) | La herramienta de reserva del asistente |
| Panel | Quien atiende marca la casilla "El cliente está de acuerdo…" (partes 6 y 7) | La ruta del panel |
| MCP y scripts | No hay cliente que acepte | Nadie: queda vacío |

- Se anota **en la misma transacción que la cita**: `insertAppointment` recibe el canal y, después del INSERT, llena la autorización si la ficha no la tenía. Si la reserva falla, no queda anotada; si ya existía, no se sobrescribe (cuenta la primera).
- El canal lo pone el código de cada entrada, **nunca un dato que mande el navegador o el modelo de Gemini**.
- Reservar por la web o por WhatsApp sería aceptar por "conducta inequívoca" (Decreto 1377 de 2013). Que eso alcance es justo lo que debe confirmar el especialista.
- Retirar la autorización = pedir el borrado (`datos:borrar`), que elimina la ficha.

**Fichas creadas desde citas anteriores:** quedan **sin autorización registrada** (los tres campos vacíos).
- El panel las marca "Sin autorización" y muestra su historial, que son las mismas citas que la barbería ya ve en la agenda.
- No se les puede guardar cumpleaños hasta tener autorización (la base lo impide con un CHECK).
- Se completa sola en la siguiente reserva por web o WhatsApp, o cuando quien atiende marca la casilla en el panel.
- **Si el especialista no lo permite:** se quita de `db/20-clients.sql` el paso que crea fichas desde citas anteriores, antes de aplicarla en Neon `develop`. El historial empezaría desde la siguiente visita.

## Partes

### 1. Política de privacidad y aviso en la web
- `web/public/privacidad.html`: ficha, historial y cumpleaños opcional; para qué se usan, cuánto se guardan y que al pedir el borrado se elimina la ficha. Actualizar la fecha.
- `web/src/wizard/steps/ReviewStep.tsx`: una línea junto a "¡Confirmar cita!": "Al confirmar aceptas la política de privacidad", con enlace. Solo texto; no cambia la reserva.
- **Comprobar:** `tests/retention.test.ts` (revisa plazos y que no haya estilos en línea); `typecheck` y `build` de `web/`; vista en móvil y escritorio, en todos los temas.
- **Estado (26 dic 2026):** implementado en `feat/r1-privacidad-web` (sin commit ni push).
  - **Qué cambió:**
    - `web/public/privacidad.html`: se actualizó "Última actualización" a `26 de diciembre de 2026`; se agregó la ficha del cliente (nombre, celular y cumpleaños opcional, solo día y mes) y el historial de citas (barbero y servicio); para qué se usan (que la barbería reconozca al cliente y vea sus visitas); nueva sección sobre cómo se autoriza (al confirmar en web o WhatsApp, o diciéndolo en el local); plazo de conservación (mientras la barbería use el servicio), y que pedir el borrado elimina la ficha y sirve para retirar la autorización. Se mantuvieron sin cambios los plazos existentes y no se usó `<style>`, `<script>` ni `style=`.
    - `web/src/wizard/steps/ReviewStep.tsx`: se agregó debajo de "¡Confirmar cita!" la línea "Al confirmar aceptas la política de privacidad." con `text-xs text-muted` y enlace `/privacidad.html` en `font-semibold text-accent` abriendo en otra pestaña (`target="_blank" rel="noopener noreferrer"`), usando solo tokens y sin texto pequeño sobre el acento.
  - **Comprobado:** `npx jest tests/retention.test.ts` (7/7), `web/` `npm run typecheck` y `npm run build` (OK); vista del paso 4 en móvil (390×844) y escritorio (1280×800) con MSW para `mafia`, `oro`, `menta`, `electrico` y `clasico` (sin desbordes; contraste AA ≥ 5.16:1 para el enlace y ≥ 5.24:1 para `text-muted` sobre `--bg`), y vista de `/privacidad.html` en móvil y escritorio.
  - **Qué falta:** revisión, commit, push y PR hacia `develop` (con permiso del dueño); actualizar `docs/BITACORA.md`, `docs/ESTUDIO.md` y `PLAN-SAAS.md` cuando corresponda; validación legal de la sección *Autorización de datos* antes de clientes reales; partes 2 a 8 (en la parte 3, `PRIVACY_VERSION` debe coincidir con la fecha `26 de diciembre de 2026`). Nota aparte fuera de esta tarea: en el tema `clasico`, el botón "Cambiar" sobre la cabecera de la foto del barbero tiene bajo contraste (ya existía).

### 2. Aviso en WhatsApp
- `src/whatsapp/assistant.ts`: "Al confirmar aceptas la política de privacidad", con el enlace, en el mensaje que pide confirmar la reserva (✅/❌). Quien reserva por chat no pasa por la web.
- **Pruebas:** `tests/whatsapp.assistant.test.ts`: el aviso sale al reservar y no al cancelar.
- **Estado (26 dic 2026):** implementado en `feat/r1-privacidad-whatsapp` y revisado por Claude (PR #81).
  - **Qué cambió:** `ConfirmFn` recibe la herramienta. Solo al reservar con `privacyUrl` se muestra el aviso con el enlace a `/privacidad.html` del dominio de reservas. El límite de 1024 recorta solo el resumen y conserva el aviso y «¿Confirmas?».
  - **Comprobado:** `npx tsc --noEmit`, `npm run build` y `npm test` (489/489, Postgres temporal aislado con Docker Compose). En `/dev/whatsapp`, con Gemini simulado, se confirmó una reserva con aviso y se canceló la misma cita sin aviso.
  - **Qué falta:** revisión de Claude, registro de la autorización en la parte 3 y validación legal antes de usar datos reales.

### 3. Tabla de clientes, autorización y borrado
- `db/20-clients.sql`, aditiva:
  - `clients`: `shop_id`, `id` (UUID), `name`, `phone`, `birth_day` y `birth_month` (opcionales, van juntos), `consent_at`, `consent_source`, `consent_version`, `created_at`. Llave (`shop_id`, `id`); celular único por barbería. CHECK: los tres de autorización van juntos, y sin autorización no hay cumpleaños.
  - RLS con `shop_isolation` y `api_all`; permisos para `app_user` y `api_user`.
  - `appointments.client_id` opcional, con llave foránea (`shop_id`, `client_id`) e índice para el historial.
  - Trigger descrito arriba. Si la ficha se llama "Cliente WhatsApp" (nombre de relleno), toma el nombre real cuando llegue.
  - Fichas para las citas que ya existen, con el nombre más reciente y sin autorización. Se salta `3000000000`, el celular de las citas anonimizadas.
- Autorización (ver *Autorización de datos*): `insertAppointment` con el canal; lo pasan `reservarConSesion` (`web`) y la herramienta de reserva de WhatsApp (`whatsapp`). `PRIVACY_VERSION` en `src/api/privacy.ts`, igual a la fecha de `privacidad.html`.
- `src/api/retention.ts` y `scripts/borrar-datos.ts`: `eraseClient` también desenlaza las citas y borra la ficha. **Va en este mismo PR:** si no, un cliente que pide el borrado seguiría en la tabla nueva.
- `src/api/db.ts`: `resetDb` limpia `clients`.
- **Pruebas** (`tests/clients-db.test.ts`, `tests/retention.test.ts`, `tests/rls.test.ts`):
  - dos citas con el mismo celular dan una ficha, también si llegan a la vez;
  - el mismo celular en dos barberías da dos fichas, y ninguna ve la otra;
  - una cita no puede enlazarse a la ficha de otra barbería;
  - si la reserva falla, no queda ficha suelta;
  - las citas anteriores quedan enlazadas y sin autorización, y las anonimizadas no;
  - reservar por web y por WhatsApp anota la autorización con su canal y versión; por MCP no; una segunda reserva no la cambia;
  - la base rechaza cumpleaños sin autorización y autorización incompleta;
  - `PRIVACY_VERSION` coincide con la fecha de `privacidad.html`;
  - el simulacro de borrado no cambia nada; confirmar elimina la ficha.
- **Estado (27 dic 2026):** implementada en `feat/r1-clientes-base` y revisada por Claude.
  - **Qué cambió:** la migración 20 crea fichas por barbería y celular con RLS y enlaza las citas. Web y WhatsApp registran la primera autorización en la transacción de reserva con la versión `2026-12-26`. El borrado desenlaza y anonimiza las citas, elimina las fichas de todas las barberías e informa el total.
  - **Corrección tras la revisión:** `deleteOldDemoData` elimina las fichas de la demo (prefijo 399) que quedan sin citas en su barbería. `PRIVACY_VERSION` y `ConsentSource` pasan a `src/api/privacy.ts` para evitar la dependencia circular entre `db.ts` y `retention.ts`.
  - **Comprobado:** `npx tsc --noEmit`, `npm run build` y `npm test` (509/509 pruebas, 39 archivos en `r1_clientes_codex_test`). En una copia local con 42 citas ficticias de dos barberías, la migración creó 10 fichas y enlazó 36 citas. Las 6 anonimizadas quedaron sin enlace. Ninguna ficha recibió autorización retroactiva.
  - **Qué falta:** validación legal del tratamiento de las citas anteriores. Neon sigue sin cambios. Antes del despliegue, con permiso, hacer copia de Neon `develop`, aplicar y registrar la migración y verificar los conteos. La API de fichas corresponde a la parte 4.

### 4. API: buscar, ver, crear y corregir
- `src/api/clients.service.ts` (nuevo), `contract.ts`, `panel.routes.ts`. Todas con sesión y barbería propia (`requireOwner`, `requireShop`):

| Ruta (`/panel/api/shops/:slug`) | Qué hace |
|---|---|
| `POST /clients/search` | Por nombre (sin importar tildes) o celular; sin texto, los más recientes. Máximo 20, con última visita y barbero |
| `GET /clients/:id` | Ficha, próximas citas e historial (últimas 50) |
| `POST /clients` | Crear; exige `consent: true` (fuente `panel`). Si el celular ya existe, responde `CONFLICT` |
| `PATCH /clients/:id` | Corregir nombre y cumpleaños; `consent: true` registra la autorización si faltaba. Cumpleaños sin autorización: `INVALID_INPUT` |

- La búsqueda va por `POST` para que nombres y celulares no queden en las direcciones que guardan los registros del servidor.
- `PanelAppointment` suma `clientId` (puede ser `null`). La ficha dice si tiene autorización, cuándo y por qué canal.
- Crear y corregir quedan en el registro de acciones solo con el id de la ficha.
- El agente de WhatsApp y el MCP no reciben acceso a las fichas.
- **Pruebas** (`tests/clients.test.ts`, `tests/panel.test.ts`): sin sesión y con barbería ajena, rechazado; búsqueda con tildes y con `%` o `_`; historial con canceladas y "No vino"; fecha imposible (31 de febrero); celular repetido; respuestas contra el contrato; el registro no contiene nombre ni celular.
- **Estado (27 dic 2026):** implementada en `feat/r1-clientes-api` y revisada por Claude.
  - **Qué cambió:** dueño y empleado pueden buscar, consultar, crear y corregir fichas de su barbería. La búsqueda admite nombres sin tildes o fragmentos de celular. Ordena por la fecha de inicio de la cita más reciente o, si no hay citas, por la creación de la ficha. Devuelve hasta 20 resultados.
  - El detalle separa próximas citas activas e historial de las últimas 50 citas pasadas. Las visitas cuentan todas las citas pasadas con estado `booked`. Las citas del panel incluyen `clientId`. Al editar se conserva la primera autorización y el registro de acciones solo usa el id como destino.
  - **Comprobado:** tipos y compilación de raíz y web. Jest (518/518 pruebas, 40 archivos) en Postgres local aislado, incluida la concurrencia, los permisos por barbería y las respuestas contra el contrato.
  - **Qué falta:** revisión de Claude y las pantallas de consulta y edición (partes 5 y 6). Sigue pendiente la validación legal antes de usar datos reales.

### 5. Panel: buscar y ver historial
- `ClientsPage.tsx` (lista y buscador) y `ClientPage.tsx` (ficha e historial), en `web/src/panel/`; rutas `/panel/$slug/clientes` y `/panel/$slug/clientes/$clientId`.
- `PanelFrame.tsx`: sección "Clientes" en el menú lateral; en el celular, dentro de "Más".
- Cada visita muestra fecha, servicio, barbero, precio y estado. Componentes de `ui.tsx` y `status.tsx`.
- Las fichas sin autorización llevan la marca "Sin autorización" (`Badge`).
- **Comprobar:** `typecheck` y `build`; con la API local, en móvil y escritorio: cargando, sin resultados, cliente sin visitas y error. El panel siempre usa el tema `oro`.
- **Estado (27 dic 2026):** implementada en `feat/r1-clientes-panel` y revisada por Claude.
  - La lista busca por nombre o celular y muestra la última visita y el total. La API admite celulares con espacios o guiones. La ficha muestra contacto, cumpleaños, autorización, próximas citas e historial de solo lectura. Los cambios en la agenda actualizan la lista y la ficha.
  - Pasaron los tipos y la compilación de la raíz y de `web/`, y las 518 pruebas en Postgres local aislado.
  - En Edge, con la API local y datos ficticios, se revisaron ambas pantallas a 390 × 844 y 1280 × 800. Se probaron búsquedas con tildes y celular con espacios, resultados vacíos, barbería sin fichas, historial, fichas sin visitas o sin autorización, ficha inexistente y nombres largos. Se simuló una carga lenta y errores de la API. En móvil se volvió a Clientes desde «Más». El desbordamiento horizontal fue de 0 px en ambos tamaños.
  - Falta crear y corregir fichas desde el panel (parte 6). Sigue pendiente la validación legal antes de usar datos reales.
  - **Para la parte 6 (revisión de Claude):** un id mal formado en la dirección muestra «Revisa los datos del formulario.» en vez de «No encontramos esa ficha». Sin buscar, con más de 20 fichas la lista dice «20 resultados»; debe aclarar que son las 20 más recientes.

### 6. Panel: crear y corregir ficha
- `ClientSheet.tsx`: nombre, celular y cumpleaños opcional (día y mes). Casilla "El cliente está de acuerdo en que guardemos sus datos": obligatoria al crear; al corregir una ficha sin autorización, aparece y se necesita para guardar el cumpleaños.
- El celular no se edita en R1: es lo que identifica la ficha. Cambiar de número o unir fichas queda para después.
- **Comprobar:** igual que la parte 5, más celular repetido, cumpleaños vacío, quitar un cumpleaños y autorizar una ficha anterior.
- **Estado (27 dic 2026):** implementada en `feat/r1-clientes-editar` por Codex y revisada por Claude.
  - «Nuevo cliente» abre la hoja y lleva a la ficha creada. «Editar» conserva el celular, permite cambiar el nombre o quitar el cumpleaños y envía solo los cambios. La casilla enlaza a la política de privacidad. Se pide autorización al crear y al añadir un cumpleaños si falta.
  - Se corrigieron los dos puntos de la parte 5. Un id mal formado muestra «No encontramos esa ficha» y el listado sin búsqueda aclara el límite de 20 fichas.
  - Pasaron los tipos y las compilaciones de raíz y web y las 518 pruebas de Jest. En Edge con la API local, a 390 × 844 y 1280 × 800, se comprobó la lista con 25 fichas iniciales, el id inválido, altas con y sin cumpleaños, casilla sin marcar, celular repetido, 31 y 29 de febrero, cambio de nombre, autorización de una ficha anterior y eliminación del cumpleaños. Sin desbordamiento horizontal.
  - Con `VITE_USE_MOCKS=true` se probaron búsqueda, detalle, alta, conflicto 409 y edición. Los cambios simulados duran hasta recargar la página.
  - En móvil, «Editar» queda junto a «Volver» y los contactos se reparten otra fila por igual. En Edge se verificaron el nombre largo, la edición y el detalle de cita a 360 × 780, 390 × 844 y 1280 × 800, sin desbordamiento horizontal.
  - Sigue reconocer al cliente al agendar (parte 7). La validación legal sigue pendiente antes de usar datos reales.
  - **Para la parte 7 (revisión de Claude):** a 360 px, la opción «Sin cumpleaños» de los selectores de día y mes se corta.

### 7. Reconocer al cliente al agendar
- `NewAppointmentSheet.tsx`: pide el celular antes que el nombre. Con los 10 dígitos, si hay ficha, completa el nombre y muestra "Última visita: 12 dic, corte con Carlos". Si la búsqueda falla, se puede agendar igual.
- Si el cliente es nuevo o su ficha no tiene autorización, muestra la casilla de la parte 6 (opcional para agendar). Marcada, `PanelBookingBody` lleva `consent: true` y se anota con fuente `panel` en la misma transacción.
- `AppointmentSheet.tsx`: enlace "Ver historial" cuando la cita tiene ficha.
- **Comprobar:** `tests/panel.test.ts` (con y sin casilla); cliente conocido, nuevo, cambio de celular a mitad y sin conexión; móvil y escritorio.

**Estado al 27 de diciembre de 2026.** Hecha por Codex y revisada por Claude. Revisión visual con capturas a 360 y 1280 px.

- La agenda busca el celular completo sin espacios ni guiones y solo acepta una coincidencia exacta de la barbería. Al cambiar de número descarta los datos sugeridos y desmarca la casilla. Conserva el nombre escrito a mano. «Ver ficha» abre otra pestaña y «Ver historial» aparece en las citas con ficha.
- La casilla compartida es opcional al agendar. Solo el contrato del panel admite `consent: true`. Se reutiliza la transacción de la reserva y se conserva la primera autorización. Los selectores de cumpleaños muestran «Sin día» y «Sin mes».
- Pasaron los tipos y las compilaciones de la raíz y de `web/`, y las 522 pruebas al repetir con más tiempo por prueba. En Edge con la API local a 360 × 780, 390 × 844 y 1280 × 800 se comprobaron las fichas con y sin visitas y autorización, el cambio de celular, las reservas nuevas con y sin casilla, el error 503 de búsqueda, el historial y los selectores. Postgres confirmó que solo las tres reservas marcadas de las nueve nuevas registraron autorización.
- Falta la revisión de Claude. La opción de agendar sin datos corresponde a la parte 8.

### 8. Cliente de paso, sin datos
- `db/21-walk-in.sql`: `appointments.client_phone` deja de ser obligatorio. No cambia filas. Sin celular, el trigger no crea ficha.
- `contract.ts`: solo el cuerpo de la cita **del panel** permite omitir celular y nombre (queda "Cliente de paso"). Web, WhatsApp, agente y MCP siguen exigiéndolos.
- `NewAppointmentSheet.tsx`: opción "Cliente de paso". `AppointmentSheet.tsx` y `BarberTabs.tsx`: sin celular, no muestran Llamar ni WhatsApp. **Va en el mismo PR:** la pantalla actual falla si el celular viene vacío.
- **Pruebas** (`tests/panel.test.ts`, `tests/schemas.test.ts` nuevo): cita sin datos creada, cancelada y marcada "No vino"; no crea ficha; no se cruza con otra cita; las demás entradas siguen rechazando la falta de celular.
- **Límite que ya existe:** no se agenda en el pasado y las horas van cada 10 minutos. Quien llega a las 10:03 queda a las 10:10.

**Estado al 28 de diciembre de 2026.** Hecha por Codex y revisada por Claude. Revisión visual con capturas a 360 y 1280 px.

- «Nueva cita» ofrece «Con datos» y «De paso». El segundo modo solo pide el nombre opcional y conserva aparte los datos del primero. Sin nombre se usa «Cliente de paso». La cita ocupa su horario y se puede cancelar o marcar «No vino». No se crea ficha ni se guarda autorización.
- El panel oculta las acciones de contacto y el historial cuando falta el celular. La agenda muestra la cita por día y por semana. El agente indica «sin celular» y las demás entradas siguen necesitando un celular.
- Prueba local de `db/21-walk-in.sql` sobre las migraciones 01 a 20 con datos ficticios. Antes y después había 4 citas y 2 fichas, con los mismos valores en todas las filas. Al insertar una cita con celular nulo quedaron 5 citas y 2 fichas. La cita quedó sin `client_id` y el celular de `booking_sessions` sigue siendo obligatorio.
- Pasaron 528 pruebas, tipos y compilaciones. Se revisaron las seis vistas a 360 × 780 y 1280 × 800 con la API local. Las 12 capturas están en `.playwright-mcp/r1p8/`, con 0 px de desbordamiento horizontal del documento.
- **Neon `develop` (28 dic 2026, con permiso del dueño):** respaldo en la rama `develop-respaldo-antes-21`; la 21 se aplicó y se anotó en `schema_migrations` en una sola transacción. Antes y después: 8 citas, 0 sin celular, 3 fichas y la misma huella de contenido; `client_phone` ya admite nulos. `production` no se tocó.
- Sigue pendiente la validación legal de R1 antes de usar datos reales.

## Migraciones
1. Probar en el Postgres local (las pruebas las aplican solas; una base local ya creada necesita aplicarlas a mano).
2. Pedir permiso al dueño y hacer copia de Neon `develop`.
3. Aplicar en Neon `develop`, anotar en `schema_migrations` y comprobar conteos. **Antes** de que el dueño haga merge.
4. Entre aplicar la 20 y desplegar la parte 3, no correr `datos:borrar`: la versión vieja no borra la ficha.

Las dos funcionan con el código que ya está desplegado. No se toca `production`.

## En cada parte
- Rama nueva desde `develop` actualizado; commit y push solo con permiso; PR hacia `develop` con enlace, título y descripción. El merge lo hace el dueño.
- `npx tsc --noEmit`, `npm test` y `npm run build`; si toca `web/`, también `npm run typecheck` y `npm run build` allí.
- Actualizar `BITACORA.md`, `ESTUDIO.md` y `PLAN-SAAS.md`, y anotar aquí qué cambió y qué falta.
- Las simulaciones (`web/src/mocks/`) hoy solo cubren la web de reservas, que no cambia de API en R1.

## Decisiones (26 dic 2026, del dueño del proyecto)
1. Dueño y empleado crean y corrigen fichas; queda registrado quién fue.
2. Cumpleaños solo con día y mes.
3. Aviso con enlace en web y WhatsApp, y casilla en el panel, registrados como dice *Autorización de datos*. Lo valida un especialista en Ley 1581 antes de tener clientes reales.

## Fuera de R1
Promociones, sellos, calificación, marca de servicio realizado, notas del cliente, unir fichas, exportar y borrar fichas desde el panel.
