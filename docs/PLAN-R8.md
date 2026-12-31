# Plan R8: centro de notificaciones del panel

Estado: **aprobado** (30 dic 2026), con D1 a D7 tal como están abajo. Requisito: [`REQUISITOS.md`](./REQUISITOS.md), R8. Base: R7 (equipo, roles y permisos), ya en `develop`.

## Idea central

Lo que una persona hace en el panel y le importa a otra queda como un **aviso** para esa otra persona. Una campana con contador muestra los avisos sin leer. Primera versión solo dentro del panel: sin WhatsApp ni correo.

## Qué ya existe y qué falta

- **Ya existe.**
  - `audit_log` guarda quién hizo qué. Sirve como rastro, pero no dice a quién le importa ni si ya lo vio.
  - El panel ya se actualiza solo cada 60 segundos en la Agenda (`refetchInterval`).
  - Las acciones que generan avisos ya existen: promociones (crear, editar, cambiar estado y «Usar promociones»), aviso de «No vino», cobro con descuento puntual, anular un cobro y «Faltó hoy».
- **Falta.**
  - Guardar los avisos y quién los leyó.
  - La campana, la lista y «marcar como leído».

## Reparto

| # | Parte | Rama | Migración | Agente | Depende de |
|---|---|---|---|---|---|
| 1 | Avisos en la API | `feat/r8-avisos-api` | 29 | Codex | — |
| 2 | Campana y lista en el panel | `feat/r8-avisos-panel` | — | Codex | 1 |

Claude revisa cada parte. La migración 29 se aplica en Neon `develop` antes de desplegar la parte 1, con permiso.

## Qué avisa y a quién

Regla general: **nadie recibe aviso de lo que hizo él mismo**.

| Qué pasa | Quién recibe el aviso |
|---|---|
| Se crea y activa, se pausa, se apaga o se edita una promoción | Administradores, y el dueño si lo hizo un administrador |
| Se enciende o se apaga «Usar promociones» | Administradores |
| Un barbero avisa que su cliente no vino | El dueño y los administradores con el permiso de «No vino» |
| Un administrador da un descuento puntual (cada uno) | El dueño |
| Un administrador anula un cobro | El dueño |
| Un administrador marca que un barbero faltó hoy | El dueño |

El barbero no recibe avisos en esta versión: no ve precios ni promociones.

### Textos (ejemplos)

- «Nueva promoción activa: Martes de barba · $5.000 menos en barba, solo los martes.» (usa la frase de resumen que ya existe).
- «Se pausó la promoción Martes de barba.» · «Se apagó…» · «Cambiaron las condiciones de Martes de barba: …».
- «Se encendió “Usar promociones”: la hoja de cobro vuelve a sugerir descuentos.»
- «Andrés avisa que un cliente no vino (9:30 a. m.).»
- «Ana dio un descuento puntual de $3.750 (15 %) en Corte. Motivo: Cliente frecuente.»
- «Ana anuló un cobro de $21.250 (Corte, 29 dic).»
- «Ana marcó que Andrés faltó hoy. 5 citas quedaron dentro de la ausencia.»

**Sin datos del cliente en los avisos**: ni nombre ni celular. El aviso lleva a la cita, donde cada persona ve lo que su permiso le deja ver. El motivo del descuento ya pide no escribir datos personales.

## Decisiones (aprobadas el 30 dic 2026; D1 a D3 las eligió el dueño del proyecto)

- **D1. Descuentos:** el dueño recibe aviso de cada descuento puntual de un administrador, con cuánto y el motivo. Son pocos, porque ya hay tope.
- **D2. Promociones:** los reciben los administradores (y el dueño si el cambio lo hizo un administrador). El barbero no.
- **D3. Faltó hoy:** el dueño recibe aviso cuando un administrador lo marca.
- **D4. A quién se manda se decide en el momento.** Al crear el aviso se guarda una fila por destinatario, según los roles y permisos de ese momento. Si después alguien pierde un permiso o sale del equipo, no ve avisos nuevos de ese tipo; quien entra después no ve avisos viejos.
- **D5. En la misma transacción.** El aviso se guarda junto con la acción. Si la acción falla, no queda aviso, y si la acción queda, el aviso también.
- **D6. Cómo llegan:** el panel pregunta cada 60 segundos y al volver a la pestaña, como ya hace la Agenda. Sin conexiones abiertas ni servicios nuevos (sirve en el plan gratis de Render).
- **D7. Cuánto se guardan:** la lista muestra los últimos 30 días. Borrar avisos viejos queda como deuda (no hay tarea programada todavía).

## Partes

### 1. Avisos en la API · migración 29

- **Migración `db/29-notifications.sql`**, aditiva:
  - `notifications`: `shop_id`, `id` (uuid), `kind` (lista cerrada con CHECK), `actor_id` (FK `owners`, nulo si no aplica), `text`, referencias opcionales (`appointment_id`, `promotion_id`, `barber_id`), `created_at`.
  - `notification_recipients`: `shop_id`, `notification_id`, `owner_id`, `read_at` nulo. Índice por `(shop_id, owner_id, read_at)` para contar los no leídos.
  - Las dos con `shop_id`, RLS (`shop_isolation` y `api_all`) y permisos para `app_user` y `api_user` (ver `db/18-api-user.sql`). Sin permiso de borrar para la app.
- **Un solo módulo** (`notifications.service.ts`) arma el texto y los destinatarios y se llama desde cada acción, dentro de su transacción. Los textos salen de un solo lugar.
- **Rutas** (para dueño y administrador; el barbero queda fuera por el control de entrada, como en R7):
  - `GET …/notifications` → avisos de los últimos 30 días de quien pide, con `unread`.
  - `POST …/notifications/read` con `{ ids }` o `{ all: true }`. Solo marca avisos propios.
- **Pruebas:**
  - cada evento de la tabla crea el aviso para quienes debe y para nadie más;
  - quien hace la acción no recibe aviso;
  - el administrador sin el permiso de «No vino» no recibe ese aviso;
  - el barbero no puede abrir las rutas;
  - si la acción falla (por ejemplo, descuento sobre el tope), no queda aviso;
  - marcar como leído no toca avisos de otra persona ni de otra barbería;
  - el texto no lleva nombre ni celular del cliente.

**Avance de Codex · 30 dic 2026.** Implementada la parte 1 en `feat/r8-avisos-api`. La migración 29 agrega las dos tablas y limita la edición a la fecha de lectura. Los diez eventos guardan el aviso y sus destinatarios junto con la acción. Se añadieron las dos rutas, el contrato, el cliente web y las simulaciones. Con autorización del coordinador, en `db.ts` solo se agregaron las dos tablas al vaciado de pruebas de `resetDb`.

- En PostgreSQL local (`avisos_test`), la transición 28→29 conservó los permisos y el tope del administrador de prueba. Pasaron 764 pruebas en 55 suites, incluidas 12 nuevas de avisos.
- Pasaron `npx tsc --noEmit` y `npm run build` en la raíz. El listado de archivos de TypeScript no incluyó React ni archivos TSX de la web. En `web/` pasaron `npm run typecheck` y `npm run build`. Vite mantiene la advertencia por el tamaño del archivo principal.
- Pendientes la revisión de Claude, aplicar la migración 29 en Neon con permiso antes del despliegue y la parte 2 del panel.

**Revisión de Claude · 30 dic 2026.** Aprobada sin cambios. 764 pruebas en 55 suites en una sola corrida en `revision_avisos_test`; tipos y compilación de la raíz y de `web/`, CRLF y `git diff --check` limpios. En `db.ts` solo cambió la línea autorizada de `resetDb`. Sin hallazgos altos ni medios (detalle en la bitácora). Migración 29 aplicada en Neon `develop` el 30 dic 2026, con el respaldo `develop-respaldo-antes-29`.

### 2. Campana y lista en el panel

- **Campana** (`Bell` de Lucide) en la barra de arriba del panel, en móvil y escritorio, con el número de no leídos (máximo «9+»).
- **Lista de avisos** en una hoja lateral (`Sheet` de `ui.tsx`): los más nuevos arriba, los no leídos resaltados, hora en Bogotá y botón «Marcar todo como leído». Tocar un aviso lo marca como leído y lleva a la cita, la promoción o el barbero.
- Estado vacío: «No tienes avisos nuevos.».
- El barbero no ve la campana.
- Simulaciones (`web/src/mocks/`) con avisos de cada tipo.
- Capturas a 360 y 1280 px en oro y clásico: campana con contador, lista con leídos y no leídos, lista vacía.

**Avance de Codex · 30 dic 2026.** Implementada la parte 2 en `feat/r8-avisos-panel`. El panel muestra la campana en la barra del celular y junto a la marca en el menú de escritorio. La hoja permite leer un aviso o todos y abrir la cita, la promoción o la ficha del barbero según el acceso. La API incluye la fecha de Bogotá si la cita existe. Sin migración.

- En PostgreSQL local (`campana_test`) pasaron 769 pruebas en 56 suites. Pasaron los tipos y la compilación de la raíz y de `web/`. El listado de TypeScript de la raíz no incluyó React ni TSX de la web. Vite mantiene la advertencia por el tamaño del paquete principal.
- Revisadas 24 capturas con simulaciones en `.playwright-mcp/r8p2/`, a 360 y 1280 px en oro y clásico. Para clásico se cambió el tema del contenedor solo en el navegador de prueba. Marcar todo conserva los avisos leídos. El estado vacío se probó con una respuesta sin avisos.
- Se comprobó la actualización al minuto y al volver a la pestaña, el reintento tras un error, la apertura y el cierre de cita y promoción, el cambio de barbería, la consulta sin permiso para editar promociones ni ver el celular y «Mis citas» sin campana ni solicitudes de avisos.
- Pendiente la revisión de Claude.

**Revisión de Claude · 30 dic 2026.** Aprobada con una corrección: el número de la campana pasa de `text-bg` a `text-on-accent`. 769 pruebas en 56 suites en una sola corrida en `revision_campana_test`; tipos y compilación de la raíz y de `web/`, CRLF y `git diff --check` limpios; capturas revisadas a 360 y 1280 px. Sin hallazgos altos ni medios (detalle en la bitácora). Sin migración.

### Seguimiento de D7 · limpieza de avisos

**Avance de Codex · 30 dic 2026.** En `feat/limpiar-avisos`, la lista sigue mostrando 30 días. La limpieza al arrancar y cada 6 horas borra los avisos de más de 90 días y registra cuántos eliminó. La política publica el plazo sin cambiar `PRIVACY_VERSION`.

- El borrado directo falló en tres pruebas porque la API usa `api_user`. Con autorización del coordinador, la migración 30 agrega `public.delete_old_notifications`. Solo `api_user` entre los roles de la aplicación puede ejecutarla. La función impone el mínimo de 90 días incluso con una fecha futura. Ningún rol de la aplicación obtuvo permiso de borrado directo.
- En `limpieza_test` pasaron 772 pruebas en 56 suites. Se comprobó el borrado en cascada a los 91 días, la conservación de avisos y destinatarios a los 89 y 90 días, el conteo, la política y los permisos. Pasaron los tipos y la compilación de la raíz, sin React ni TSX de la web en el listado de TypeScript. CRLF y `git diff --check` correctos.
- Pendientes la revisión de Claude y, con permiso, aplicar la migración 30 en Neon antes del despliegue.

**Revisión de Claude · 31 dic 2026.** Aprobada sin correcciones. 772 pruebas en 56 suites en una sola corrida en `revision_limpieza_test`; tipos y compilación de la raíz, CRLF y `git diff --check` limpios. Permisos comprobados en la base: ningún rol de la aplicación borra avisos directo y solo `api_user` ejecuta la función. Sin hallazgos altos ni medios (detalle en la bitácora). Migración 30 aplicada en Neon `develop` el 31 dic 2026, con respaldo previo; permisos comprobados también allá.

## Fuera de este plan

- Avisos por WhatsApp o correo (WhatsApp necesita plantilla aprobada por Meta).
- Avisos de citas nuevas y cancelaciones.
- Ajustes para apagar tipos de aviso.
- ~~Borrar avisos viejos automáticamente.~~ → hecho en `feat/limpiar-avisos` (90 días, migración 30).
