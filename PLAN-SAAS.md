# Plan SaaS: cada barbería administra la suya

Objetivo: convertir la demo de una barbería (Filo Barber Club) en un producto para **muchas barberías**. Cada dueño entra a un panel, como en WordPress, y administra su barbería sin tocar código: barberos y sus fotos, servicios y precios, horarios, días libres, datos del negocio y la agenda del día.

> Versión 1 (16 dic 2026). Decisiones ya tomadas con Ivan: **varias barberías** (SaaS), **login del dueño con correo+contraseña o con código por WhatsApp** (el dueño elige), y **la demo actual queda desplegada en `main`** mientras esto se construye aparte.

---

## 0. Ramas y despliegue

- `main` = la demo desplegada (Render + Vercel + Neon). Solo recibe cosas terminadas.
- `develop` = integración del SaaS. Cada tarea sale de `develop` en su propia rama (`feat/saas-…`) y vuelve por PR a `develop`, con CI en verde.
- Cuando el SaaS esté **100 % funcional**, `develop` → `main` en un PR grande, con su migración de datos.
- Base de datos para probar: una **rama de Neon** (`develop`) copiada de la de producción. Se puede borrar y volver a crear sin tocar la demo.

## 1. Punto de partida: lo que hoy es "de una sola barbería"

| Qué | Dónde está fijo hoy |
|---|---|
| Barberos y servicios | Tablas sin dueño; `BarberId`/`ServiceId` son `z.enum([...])` fijos en `src/api/schemas.ts` |
| Horario (mar–sáb, 9:00–19:00, bloques de 10 min) | Constantes en `src/api/db.ts` y textos en `booking.service.ts` |
| Días que trabaja cada barbero | `barbers.work_days` (sin horas por barbero ni ausencias) |
| Nombre, dirección, horario en texto | Variables `BARBERSHOP_*` (`barbershopFromEnv` en `bot.ts`) |
| Marca de la web (nombre, colores, fotos) | `web/src/config.ts`, `web/src/theme/`, `web/public/img/` |
| WhatsApp | Un solo número (`WHATSAPP_PHONE_NUMBER_ID`) |
| Ids de citas | Secuencia global `A001, A002…` |

## 2. Decisiones de arquitectura

1. **Una base, una columna `shop_id` en cada tabla** (multi-tenant con esquema compartido). Es lo más simple de operar en Neon gratis; un esquema o una base por barbería no escala en costo ni en migraciones.
2. **Row Level Security (RLS) en Postgres como segunda barrera.** El código filtra por `shop_id`, y además la base lo exige: cada consulta corre dentro de una transacción con `SET LOCAL app.shop_id = '…'`, y las políticas solo dejan ver las filas de esa barbería. Si un día se olvida un `WHERE`, la base no deja filtrar datos de otra barbería. La API se conecta con un rol **sin** `BYPASSRLS`; las migraciones, con el dueño.
3. **Cómo se sabe de qué barbería es cada petición:**
   - Web pública: por el **slug** en la URL (`/b/filo/reservar?t=…`). El token de la sesión también apunta a la barbería, y la API verifica que coincidan.
   - WhatsApp: por el `phone_number_id` que llega en el webhook (cada barbería, su número).
   - Panel: por la **sesión del dueño** (cookie), nunca por un dato que mande el navegador.
4. **Ids:** las barberías usan `uuid`. Barberos y servicios conservan su id legible (`carlos`, `corte-barba`), pero ahora es un **slug dentro de su barbería**: la llave es `(shop_id, id)`, así dos barberías pueden tener cada una su `carlos`. Las citas mantienen un código legible por barbería (`A001` por barbería, con un contador por `shop_id`). *(Cambio respecto a la v1 del plan, que proponía uuid también para barberos y servicios: el slug compuesto es más simple, no rompe la web ni las fotos, y es igual de seguro.)*
5. **Validación dinámica:** los `z.enum` fijos se reemplazan por "existe en esta barbería y está activo", consultando la base.
6. **El panel vive en la misma web** (`web/`), en rutas `/panel/*`, con un enrutador. Comparte componentes, tema y el contrato de Zod.
7. **Sin dependencias pesadas para auth:** contraseñas con `scrypt` de `node:crypto`, sesiones en la tabla `owner_sessions` con cookie httpOnly firmada (como la demo pública). Se evalúa una librería (Better Auth) solo si el alcance crece.
8. **Fotos y logo:** almacenamiento de objetos externo (Cloudflare R2 o Cloudinary; se decide en la fase 5), con subida firmada directo desde el navegador.

## 3. Fases

Cada fase termina con: pruebas, BITACORA y ESTUDIO actualizados, PR a `develop` en verde.

### Fase 1 — Barberías (tenants) y RLS
> ✅ Hecha: `feat/saas-shops` (barberías y `shop_id`) y `feat/saas-rls` (Row Level Security). Ver BITACORA.

- Tabla `shops` (`id`, `slug` único, `name`, `timezone`, `created_at`).
- `shop_id` en `barbers`, `services`, `appointments`, `booking_sessions`; índices y llaves foráneas que incluyen `shop_id`; el `EXCLUDE` anti-cruce también por barbería. (`whatsapp_inbound` lo recibe en la fase 6, cuando cada barbería tenga su número.)
- Mientras la web no tenga slug en la URL (fase 5), la API acepta `?shop=<slug>` y, sin él, usa la barbería por defecto (`DEFAULT_SHOP_SLUG`, `filo`).
- Migración que crea "Filo Barber Club" y le asigna todo lo existente (la demo sigue igual).
- RLS: políticas por tabla, rol `app_user`, helper `withShop(shopId, fn)` que abre la transacción y hace `SET LOCAL`.
- Todo `booking.service` / `sessions.service` recibe el `shopId`.
- Pruebas: datos de dos barberías; ninguna consulta ve las filas de la otra, ni siquiera sin `WHERE`.
- (Mismo PR) `.vscode/` al `.gitignore`.

### Fase 2 — Cuentas de dueño (correo + contraseña)
> ✅ Hecha en `feat/saas-auth` (API; las pantallas del panel van con la fase 3). El correo real de "olvidé mi contraseña" espera proveedor (Resend o similar).

- Tablas `owners`, `shop_members` (dueño ↔ barbería, rol `owner`/`staff`), `owner_sessions`.
- Registro, login, logout, "olvidé mi contraseña" (enlace por correo; proveedor de correo a decidir: Resend o similar).
- Límite de intentos de login (429), cookie httpOnly + SameSite + Secure.
- Middleware `requireOwner` → pone `shopId` desde la sesión.

### Fase 3 — Panel: agenda
> ✅ Hecha en `feat/saas-panel-agenda` (API + pantallas: entrar, registro, olvidé/restablecer, agenda día/semana, detalle, nueva cita, "no vino").

- Enrutador en la web y layout del panel (`/panel`).
- Agenda del día y de la semana por barbero; crear cita a mano (cliente que llama), cancelar, marcar "no vino".
- Endpoints `/panel/api/appointments?from&to` con la misma validación del contrato.

### Fase 4 — Barberos, horarios y ausencias
> ✅ Hecha: 4a en `feat/saas-barber-hours` (base de datos + API + disponibilidad nueva) y 4b en `feat/saas-panel-barbers` (pantallas: Barberos, horario, ausencias, gris en la agenda).

- CRUD de barberos (nombre, especialidad, activo/inactivo).
- Horario por barbero y por día (`barber_hours`: día, desde, hasta; varios tramos), y ausencias (`barber_time_off`: vacaciones, cita médica).
- **Reescribir la disponibilidad**: hoy usa un horario fijo; pasa a calcularse con horario del barbero − ausencias − citas.
- **Dos barberos con el mismo nombre** (ej. dos "Carlos"): el dueño nunca escribe el id; se genera del nombre (`carlos`, y si ya existe `carlos-2`). El panel avisa (sin bloquear) que agregue apellido o apodo. El agente de WhatsApp, si el cliente dice "con Carlos" y hay dos, pregunta cuál en vez de adivinar (instrucción + prueba).
- El agente y el MCP usan la misma disponibilidad (sin cambios en sus herramientas).

> 🎨 Antes de la fase 5: rediseño del panel con Stitch (`feat/panel-redesign`, referencia en `design/stitch/`). Las pantallas nuevas siguen ese diseño.

### Fase 5 — Servicios, datos del negocio y marca
> ✅ 5a en `feat/saas-services` (servicios, combos, precio guardado en la cita), 5b en `feat/saas-shop-profile` (Ajustes: datos, horario en palabras y tema) y 5c en `feat/saas-photos` (logo y fotos en Neon Object Storage; la tarjeta de WhatsApp usa el `photo_url`).

- CRUD de servicios (duración, precio, descripción, qué barberos lo hacen).
- Datos de la barbería: dirección, mapa, teléfono, horario en texto, redes.
- Marca: logo, colores (los temas actuales como punto de partida), fotos de barberos y servicios → almacenamiento de objetos.
- La tarjeta de WhatsApp (`card.ts`) hoy busca la foto **por el nombre** del barbero (`carlos.jpg`): pasa a usar el `photo_url` de cada barbero (si no, dos "Carlos" saldrían con la misma foto).
- La web pública lee todo esto de la API según el slug (adiós `config.ts` fijo).

### Fase 6 — WhatsApp por barbería y login con código
> 🟡 6a hecha en `feat/saas-whatsapp-shops`: cada barbería con su número (se pega en Ajustes, token cifrado), el webhook atiende por `phone_number_id` y el simulador acepta `?shop=`. Faltan 6b (Embedded Signup) y 6c (login con código), que dependen de Meta.

- Tabla `shop_whatsapp` (phone_number_id, token cifrado, estado). El webhook resuelve la barbería por `phone_number_id`.
- Conectar el número de cada barbería: **Embedded Signup** de Meta (requiere ser *Tech Provider*; trámite de verificación de negocio).
- Login del dueño con **código por WhatsApp** (plantilla de autenticación, que es de pago por mensaje).
- La demo pública sigue funcionando por barbería (simulador con `shop_id`).

### Fase 7 — Alta de barberías y cobro
> 🟡 7a hecha en `feat/saas-onboarding`: asistente de bienvenida (datos → barberos → servicios → horario) en un solo envío. Faltan 7b (página del producto, términos) y 7c (cobro).

- Registro de una barbería nueva en pasos (datos → barberos → servicios → horario → listo), con datos de ejemplo.
- Plan de pago (Wompi o Mercado Pago para Colombia; Stripe si es internacional): prueba gratis, suscripción mensual, bloqueo suave al vencer.
- Página de inicio del producto (landing) y términos/privacidad.

## 4. Riesgos y cómo se cuidan

| Riesgo | Cuidado |
|---|---|
| Ver datos de otra barbería | `shop_id` en todo + RLS + pruebas con dos barberías en cada fase |
| Romper la demo de `main` | Todo en `develop` y una rama de Neon aparte; `main` solo al final |
| Migración de datos de la demo | Migración probada en una copia (rama de Neon) antes de `main` |
| Costos de WhatsApp (plantillas) y Meta Tech Provider | Fase 6 al final; mientras tanto el login con correo funciona solo |
| Alcance que crece | Una fase = un conjunto de PRs pequeños; nada de la fase siguiente hasta cerrar la actual |

## 5. Siguiente paso

Fase 1, primera rama: `feat/saas-shops` desde `develop` → tabla `shops`, `shop_id` en las tablas, migración de la demo y pruebas. RLS va en una segunda rama (`feat/saas-rls`) para revisarla aparte.

## 5. Seguridad (auditoría de dic 2026)

Auditoría de solo lectura del código; un PR por tema, desde `develop`. Detalle de cada arreglo en `docs/BITACORA.md`.

| ID | Gravedad | Tema | Estado |
|---|---|---|---|
| SEC-01 | Crítico | Rutas públicas de citas (cancelar, listar por celular, crear) | ✅ PR #50 (llegó a `main` por error, ver BITACORA); a `develop` por `fix/sec01-develop` |
| SEC-02 | Alto | Límite de peticiones por IP, scrypt sin tope, registro abierto | ✅ `fix/sec02-develop` (pendiente de merge) |
| SEC-03a | Alto | Bloqueo de login por correo (DoS de cuenta) → por correo + IP con techo | ✅ `fix/sec03a-login-lockout` (pendiente de merge) |
| SEC-03b | Alto | Verificación en dos pasos (TOTP) del dueño | ✅ API (PR #59) · panel (PR #60) |
| SEC-04 | Medio | La API usa el rol dueño de Neon (RLS depende de `SET ROLE`) | ✅ PR #68; activado en el SaaS (falta en la demo) |
| SEC-05 | Medio | Cabeceras de seguridad (CSP, anti-iframe, nosniff) | ✅ PR #62 |
| SEC-06 | Medio | Tope de costo de Gemini y de enlaces por número en WhatsApp real | ✅ PR #61 |
| SEC-07 | Medio | Backups probados, runbook de restauración, auditoría de acciones, proveedor de correo | En curso: copias (PR #65, #66) y registro de acciones (PR #67); falta el correo (no hay dominio) |
| SEC-08 | Medio | Retención de celulares (`whatsapp_inbound`) y Ley 1581 | ✅ PR #64 (validar plazos con un especialista) |
| SEC-09 | Bajo | Dependencias: `npm audit`, Dependabot, imágenes fijadas | ✅ PR #63 (Dependabot se activa al llegar a `main`) |
| SEC-10 | Bajo | Endurecimientos menores (verify token, `sslmode=verify-full`, sesiones) | ✅ PR #70, #71, #72, #74; probado en el SaaS (falta en la demo) |

## 6. Clientes e historial

[R1, parte 2](docs/PLAN-R1.md) · 26 dic 2026. Aviso de privacidad en la confirmación de reservas por WhatsApp implementado y probado en el simulador. Revisado por Claude.

[R1, parte 3](docs/PLAN-R1.md) · 27 dic 2026. Fichas por barbería, autorización en web y WhatsApp y borrado verificados en Postgres local. En una copia local con 42 citas ficticias de dos barberías, la migración creó 10 fichas y enlazó 36 citas. Las 6 anonimizadas quedaron sin enlace. Ninguna ficha recibió autorización retroactiva. Parte revisada por Claude. La limpieza de la demo también elimina las fichas 399… sin citas. Pendientes la validación legal y la migración de Neon `develop` con permiso.

[R1, parte 4](docs/PLAN-R1.md) · 27 dic 2026. API de búsqueda, detalle, alta y corrección de fichas implementada para dueños y empleados y probada en Postgres local. Usa la migración 20 de la parte 3. Revisada por Claude.

[R1, parte 5](docs/PLAN-R1.md) · 27 dic 2026. El panel permite buscar clientes por nombre o celular y consultar sus datos, próximas citas e historial. Probado con la API local en móvil y escritorio. Revisada por Claude.

[R1, parte 6](docs/PLAN-R1.md) · 27 dic 2026. El panel permite crear fichas y corregir el nombre y el cumpleaños. Se verificaron la autorización y el celular fijo con la API local y se probó el panel con datos simulados. Hecha por Codex y revisada por Claude.

[R1, parte 7](docs/PLAN-R1.md) · 27 dic 2026. La agenda reconoce al cliente por celular, muestra su última visita y permite registrar la autorización al reservar. El detalle enlaza al historial. Se verificaron las reservas y la autorización con la API local y Postgres en móvil y escritorio. Hecha por Codex y revisada por Claude.

[R1, parte 8](docs/PLAN-R1.md) · 27 dic 2026. El panel permite agendar sin celular, con nombre opcional y sin crear ficha. La migración 21 se probó en Postgres local y conservó todas las filas. Hecha por Codex y revisada por Claude. La 21 quedó aplicada y registrada en Neon `develop` el 28 dic 2026, con respaldo previo; las 8 citas y 3 fichas no cambiaron. Con esta parte termina el código de R1; falta la validación legal.

**Agenda diaria · 28 dic 2026.** Las citas cortas se ajustan a su duración y dejan espacio entre turnos consecutivos. Se comprobó la lectura y la apertura del detalle en móvil y escritorio con la API local. Hecha por Codex y revisada por Claude.

[Plan R2](docs/PLAN-R2.md) · 28 dic 2026. Promociones que crea el dueño, en 9 partes y 3 migraciones. Aprobado con las decisiones D1 a D7. Lo siguiente es la parte 1 (política de privacidad).

[R2, parte 1](docs/PLAN-R2.md) · 28 dic 2026. La política de privacidad explica los pagos, las promociones según visitas y cumpleaños, que los beneficios personales piden autorización y que al borrar la ficha se pierde el avance. Nueva versión `2026-12-28`. Hecha por Antigravity y revisada por Claude. Falta la validación legal.

[R2, parte 2](docs/PLAN-R2.md) · 28 dic 2026. Dueño y empleado pueden cobrar una cita iniciada. Solo el dueño anula. Las visitas cuentan cobros y el Inicio distingue lo esperado de lo cobrado. Migración 22 probada en Postgres local y aplicada en Neon `develop` el 28 dic 2026, con respaldo previo; las 10 citas y 3 fichas no cambiaron. Hecha por Codex y revisada por Claude.

[R2, parte 3](docs/PLAN-R2.md) · 28 dic 2026. API y simulaciones para administrar promociones y activar su uso por barbería. La migración 23 se probó en local y se aplicó en Neon `develop` el 28 dic 2026, con respaldo previo; las citas y fichas no cambiaron. Hecha por Codex y revisada por Claude.

**Agenda · 28 dic 2026.** El día, la semana, el detalle y la ficha distinguen las citas cobradas en verde y las terminadas sin cobrar con «Por cobrar». El reloj del panel actualiza el estado al terminar el turno. Hecha por Codex y revisada por Claude.

[R2, parte 4](docs/PLAN-R2.md) · 28 dic 2026. El dueño puede encender las promociones en Ajustes, crearlas desde una plantilla o en blanco y cambiar su estado. El empleado puede consultarlas. Hecha por Codex y revisada por Claude.

[R2, parte 5](docs/PLAN-R2.md) · 28 dic 2026. El panel ya puede consultar qué promociones le tocan a una cita y por qué, de mayor a menor descuento. Las personales solo se ofrecen a fichas con autorización. El motor acepta cinco reglas que el dueño podrá elegir en la parte 10, aprobada para hacerse antes de la 6. Hecha por Codex y revisada por Claude.

[R2, parte 10](docs/PLAN-R2.md) · 29 dic 2026. El dueño elige en cada promoción cinco reglas: cuándo llega el premio de sellos, si el canje suma sello, cómo vencen los sellos, si aplica a clientes de paso y cómo redondear el porcentaje. Las promociones existentes no cambian. Requiere la migración 24. Hecha por Codex y revisada por Claude.

[R2, parte 6](docs/PLAN-R2.md) · 29 dic 2026. Al cobrar, el panel sugiere la promoción de mayor descuento con su motivo. Quien cobra puede elegir otra o cobrar sin descuento. El servidor vuelve a comprobar la promoción y guarda el descuento y la frase. Dos citas seguidas del mismo cliente ya no pueden canjear dos veces el mismo premio. Sin migración. Hecha por Codex y revisada por Claude.

[R2, parte 7](docs/PLAN-R2.md) · 29 dic 2026. La ficha del cliente muestra cuántos sellos lleva, cuándo vencen y su cumpleaños próximo con el premio. «Nueva cita» muestra el dato más útil al reconocer al cliente. Solo con autorización y con las promociones encendidas. Sin migración. Hecha por Codex y revisada por Claude.

[R2, parte 8](docs/PLAN-R2.md) · 29 dic 2026. En la lista de promociones, el dueño ve por periodo (este mes, mes pasado o 90 días) cuántas veces se usó cada promoción, cuánto se descontó, cuánto se cobró y cuántos clientes nuevos trajo. Sin migración. Hecha por Codex y revisada por Claude.

[R2, parte 9](docs/PLAN-R2.md) · 29 dic 2026. La web de reservas muestra las horas con descuento y el precio final con el anterior tachado. Lo que se muestra al reservar queda guardado y se respeta al cobrar. Requiere la migración 25, ya aplicada en Neon `develop`. Hecha por Codex y revisada por Claude.

[R3, parte 1](docs/PLAN-R3.md) · 29 dic 2026. La API acepta un descuento puntual al cobrar, en porcentaje o pesos y con motivo. Solo lo da el dueño y nunca se suma con una promoción. Los resultados muestran cuánto se dio a mano. Requiere la migración 26, ya aplicada en Neon `develop`. La pantalla es la parte 2. Hecha por Codex y revisada por Claude.

[R3, parte 2](docs/PLAN-R3.md) · 29 dic 2026. El dueño da el descuento puntual desde la hoja de la cita al cobrar, en % o $ y con motivo, y ve el total antes de cobrar. La cita cobrada muestra el motivo y Promociones suma una línea de descuentos puntuales. Sin migración. Con esto R3 queda completo. Hecha por Codex y revisada por Claude.

[R4, parte 1](docs/PLAN-R4.md) · 29 dic 2026. El cliente escribe «sellos» por WhatsApp y recibe su tarjeta: cuántos lleva, cuántos le faltan, el premio y cuándo vence. La confirmación de la reserva suma la línea de sellos y la ficha del panel avisa cuando la próxima visita completa la tarjeta. Sin migración. La tarjeta en imagen es la parte 2. Hecha por Codex y revisada por Claude.

[R4, parte 2](docs/PLAN-R4.md) · 29 dic 2026. «Sellos» responde con una imagen de la tarjeta (logo, primer nombre, círculos marcados, premio y vencimiento) y el texto al pie. Si algo falla, responde solo en texto. Sin migración. Con esto R4 queda completo. Hecha por Codex y revisada por Claude.

[R7, parte 1](docs/PLAN-R7.md) · 29 dic 2026. La API ya tiene permisos por persona: cada acción del panel pide el suyo, y el celular del cliente se oculta a quien no puede verlo. El dueño invita por enlace (48 horas, un solo uso, atado al correo), cambia permisos y quita acceso. Requiere la migración 27. La pantalla Equipo es la parte 2. Hecha por Codex y revisada por Claude.

[R7, parte 2](docs/PLAN-R7.md) · 29 dic 2026. El panel muestra a cada persona solo lo que puede hacer, y el celular del cliente se esconde si el dueño lo apaga. Pantalla Equipo para invitar, cambiar permisos y quitar acceso, y página para aceptar la invitación con cuenta nueva o existente. Sin migración. Hecha por Codex y revisada por Claude.

[R7, parte 3](docs/PLAN-R7.md) · 30 dic 2026. Rol Barbero: entra con su cuenta y ve solo sus citas de hoy y los 7 días siguientes, sin celular ni precios, y puede avisar que un cliente no vino. La caja confirma o descarta el aviso desde la Agenda, e Inicio dice cuántos hay por revisar. Al agregar una persona, el rol se elige de una lista de tarjetas. Migración 28, ya en Neon `develop`. Hecha por Codex y revisada por Claude.

[R7, parte 4](docs/PLAN-R7.md) · 30 dic 2026. Topes y control del dueño: el administrador da descuentos hasta su tope (20 % por defecto, se cambia en Equipo), anula solo cobros de hoy y marca que un barbero faltó hoy. El dueño ve los descuentos puntuales separados por persona. Sin migración. Hecha por Codex y revisada por Claude.

[R8, parte 1](docs/PLAN-R8.md) · 30 dic 2026. Avisos del panel en la API: diez eventos (promociones, «No vino», descuentos, anulaciones y «Faltó hoy») dejan un aviso para quien corresponde, nunca para quien actuó ni para el barbero. Rutas para listar y marcar como leídos. Migración 29, ya en Neon `develop`. La campana es la parte 2. Hecha por Codex y revisada por Claude.

[R8, parte 2](docs/PLAN-R8.md) · 30 dic 2026. Campana de avisos en el panel, con el número de no leídos, en celular y computador. La lista marca como leído y lleva a la cita, la promoción o la ficha del barbero. El barbero no la ve. Sin migración. Hecha por Codex y revisada por Claude.

Textos de sellos · 30 dic 2026. En una promoción de sellos, el formulario dice primero «Qué servicios dan sello» y después «En qué servicios se usa el premio». Sin migración. Hecha por Codex y revisada por Claude.

Limpieza de avisos · 31 dic 2026. Los avisos del panel se borran a los 90 días con la limpieza que corre cada 6 horas, y la política de privacidad lo publica. La API no puede borrar avisos por su cuenta: usa una función de la base que nunca borra los de menos de 90 días. Migración 30, ya en Neon `develop`. Hecha por Codex y revisada por Claude.

[R9, parte 1](docs/PLAN-R9.md) · 31 dic 2026. Lista de avisos rediseñada: cada aviso es una tarjeta con título corto, los no leídos resaltados, «N nuevos», estado vacío con icono y contador rojo. Cuando llega un aviso nuevo aparece una tarjeta flotante abajo a la izquierda (encima de las pestañas en celular) que lleva al destino. Sin migración. Hecha por Codex y revisada por Claude.

Tarjetas de avisos a la derecha · 31 dic 2026. Las tarjetas de avisos nuevos salen abajo a la derecha en computador y arriba en celular, en la misma columna que los demás mensajes. Como mucho 2: el aviso más nuevo y «Y N avisos más». Duran 6 s. Sin migración. Hecha por Codex y revisada por Claude.

[R9, parte 3](docs/PLAN-R9.md) · 31 dic 2026. Promociones en una sola lista: activas y pausadas arriba, apagadas plegadas al final. Cada tarjeta tiene interruptor para pausar y un menú «…» con Editar y Apagar; al pausar, la tarjeta no se mueve. Resumen del periodo, descuentos puntuales aparte y 6 plantillas (Sellos, Cumpleaños, Primera visita, Te extrañamos, Horas flojas y En blanco). Sin migración. Hecha por Codex y revisada por Claude.

Campana junto al título · 31 dic 2026. En computador la campana de avisos va en la fila del título de cada página, antes de los botones, como en Stitch Equipo; ya no está en la barra lateral. En celular sigue en la barra fija de arriba, con el estilo de Stitch. El barbero no la ve. Sin migración. Hecha por Codex y revisada por Claude.

[R9, parte 2](docs/PLAN-R9.md) · 31 dic 2026. Equipo rediseñado: una sola lista con cuentas e invitaciones, permisos por grupo, menú «…» por persona y el aviso «N barberos sin acceso · Invitar». Al agregar, el rol va primero y los permisos recomendados vienen cerrados. En el celular, el botón principal de siete páginas pasa a un botón flotante abajo a la derecha. Sin migración. Hecha por Codex y revisada por Claude.

Promociones como Stitch · 31 dic 2026. La lista y las plantillas de Promociones se ven como el diseño de Stitch: una promoción por fila, con icono, frase corta y cifras a la derecha, y las plantillas como tarjetas. El interruptor es verde cuando está activo, en todo el panel. Sin migración. Hecha por Codex y revisada por Claude.

Crear promoción en 3 pasos · 31 dic 2026. Crear y editar una promoción es una página de 3 pasos como en Stitch: cuándo aplica, qué gana el cliente y límites, con una vista previa que muestra un precio real. Tocar un aviso de promoción lleva a la lista y la resalta, sin abrir el editor. Sin migración. Hecha por Codex y revisada por Claude.

Nombre automático de la promoción · 31 dic 2026. Al crear, si el nombre todavía es el que puso la plantilla, cambiar de condición lo actualiza (Sellos → Cumpleaños). Un nombre propio se respeta y al editar no cambia. Sin migración. Hecha por Codex y revisada por Claude.

Avisos nuevos y anteriores · 31 dic 2026. La campana muestra solo los avisos sin leer y «Ver anteriores» abre el historial de 30 días. Al cerrar la lista, los avisos que viste quedan leídos y el número rojo vuelve a cero. Sin migración. Hecha por Codex en paralelo, en su propia carpeta, y revisada por Claude.

Eliminar promociones sin uso y avisos con nombre · 31 dic 2026. Una promoción que nunca se usó se puede eliminar desde el menú «…», con confirmación; las usadas solo se apagan, para no perder sus resultados. Los avisos de promociones dicen quién hizo el cambio («Ana apagó la promoción X»). Migración 31 (permiso de borrar, tipo de aviso nuevo y dos índices). Hecha por Codex y revisada por Claude.

Horario del barbero en celular · 31 dic 2026. La pestaña Horario de un barbero ya no se sale de la pantalla en teléfonos angostos (hasta 320 px), incluso con varios bloques en un día. En computador se ve igual. Sin migración. Hecha por Codex y revisada por Claude.

Partir la web en trozos (B1) · 1 ene 2027. La reserva descarga 154 kB comprimidos en vez de 224 (31 % menos): cada página del panel se baja solo cuando se abre. Si se publica una versión nueva con la web abierta, la página se recarga una vez sola. Sin migración. Hecha por Codex y revisada por Claude.

Pruebas que no fallen por tiempo (A5) · 1 ene 2027. La suite completa pasa de ~400 s a ~150 s y ya no falla con la máquina cargada: preparar cada prueba tarda 74 ms en vez de 209. Solo pruebas, sin migración. Hecha por Codex y revisada por Claude.

«Mis citas», parte 1: API (D1) · 1 ene 2027. El cliente podrá ver, cancelar y cambiar de hora sus citas con un enlace personal de 24 horas; el dueño y los administradores de agenda reciben el aviso. Esta parte deja la API, las reglas y las simulaciones; la página y el bot vienen en las partes 2 y 3. Migración 32. Hecha por Codex y revisada por Claude.

«Mis citas», parte 2: página (D1) · 1 ene 2027. El cliente abre su enlace y ve sus citas, puede cancelar o cambiar la hora con el mismo selector de la reserva, y el dueño elige en Ajustes hasta cuándo se permite. Sin migraciones. Hecha por Codex y revisada por Claude.

«Mis citas», parte 3: bot (D1) · 1 ene 2027. El botón «Mis citas» del menú y frases como «mis citas» o «cancelar» mandan el enlace personal; la confirmación de cada reserva lo recuerda, y tras cancelar o cambiar desde la web el cliente recibe el aviso por WhatsApp. Con esto D1 queda completo. Sin migraciones. Hecha por Codex y revisada por Claude.

Bandeja de avisos del barbero (D1) · 1 ene 2027. Cuando un cliente cancela o cambia su cita desde Mis citas, el barbero de esa cita también recibe el aviso en su campana, sin el teléfono del cliente. Al tocarlo se abre Mis citas en el día de la cita. Sin migraciones. Hecha por Codex y revisada por Claude.

[R5, parte 1](docs/PLAN-R5.md) · 1 ene 2027. Calificación después del servicio, por dentro: si la barbería enciende «Pedir calificación», al cobrar el cliente recibe por WhatsApp un enlace de 7 días para calificar de 1 a 5 estrellas. El dueño (y quien tenga el permiso «Ver calificaciones») ve el resumen, la lista y un aviso cuando llega una de 1 o 2 estrellas. Migración 33. Pantallas en la parte 2. Hecha por Codex y revisada por Claude.

[R5, parte 2](docs/PLAN-R5.md) · 1 ene 2027. Pantallas de calificación: el cliente califica desde `/calificar` con estrellas y comentario; en Ajustes se enciende «Pedir calificación»; Inicio muestra el promedio del mes y los últimos comentarios; la ficha y el barbero muestran sus estrellas, y el aviso de nota baja abre la ficha. Sin migraciones. Hecha por Codex y revisada por Claude.

[R5, parte 3](docs/PLAN-R5.md) · 1 ene 2027. Si WhatsApp no pudo mandar el botón «Calificar» al cobrar, el bot lo ofrece una vez cuando el cliente vuelve a escribir, después de responderle. La pantalla de enlace vencido explica que duran 7 días. Sin migraciones. Hecha por Codex y revisada por Claude. R5 queda completa.

D2 (Agenda) · 1 ene 2027. Las citas cortas de la vista Día se pueden tocar en el celular: el área de toque llega a 24 px usando solo espacio libre, sin cambiar el dibujo ni tapar a la vecina. Sin migraciones. Hecha por Codex y revisada por Claude.

A4 (simulaciones) · 1 ene 2027. Los datos de prueba tienen una reserva por delante para cada barbero a cualquier hora, así la ficha ya no dice «0 citas próximas» de noche. La app no cambia. Hecha por Codex y revisada por Claude.

Aviso de cita nueva · 1 ene 2027. El barbero recibe en la campana cada reserva nueva de su silla (web, WhatsApp o panel), sin celular ni precio, y al tocarla abre Mis citas en ese día. Migración 34. Hecha por Codex y revisada por Claude.

Aviso de cancelación · 1 ene 2027. El barbero se entera cuando se cancela una cita suya: si la cancela el cliente por WhatsApp, con el mismo aviso que el enlace web; si la cancela el dueño o la caja desde el panel, con un aviso que dice quién lo hizo. Migración 35. Hecha por Codex y revisada por Claude.

Marcos y temas · 2 ene 2027. La web de reservas estrena el tema Vino (deja el color del video de referencia), cuatro temas nuevos y siete marcos animados para la foto del barbero, que se eligen en Ajustes. Miniaturas con nombre en lugar de números y fila deslizable con muchos barberos. Migración 36. Hecha por Codex y revisada por Claude.

Catálogo de servicios (R9) · 2 ene 2027. Catálogo fijo de 13 servicios con foto, descripción y duración, en la bienvenida y en «Nuevo servicio» («Del catálogo» o «Crear uno propio»). Diez fotos nuevas en el mismo estilo; sin foto se ven unas tijeras. Sin migración. Hecha por Codex y revisada por Claude.
