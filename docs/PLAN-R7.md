# Plan R7: equipo, roles y permisos

Estado: **aprobado** (29 dic 2026), con D1 a D9 tal como están abajo. Requisito: [`REQUISITOS.md`](./REQUISITOS.md), R7. Base: R3 (descuento puntual) y el registro de acciones (SEC-07), ya en `develop`.

## Idea central

Cada barbería se organiza distinto. Hay dueños que atienden la caja y otros que casi nunca están en el local. Por eso **el dueño decide qué puede hacer cada persona**: el sistema trae valores iniciales razonables por rol y el dueño los enciende o apaga uno por uno. Solo unas pocas cosas quedan siempre para el dueño (ver D2).

## Qué ya existe y qué falta

- **Ya existe.**
  - `shop_members` une una cuenta con una barbería y un rol: `owner` o `staff`. Una cuenta puede estar en varias barberías.
  - El rol se lee de la base en cada pedido (`ownerFromSession`), así que un cambio de permisos vale desde el siguiente clic.
  - La API separa lo que puede cualquier miembro (`guard`) de lo que solo puede el dueño (`ownerOnly`, 20 rutas en `panel.routes.ts`). El panel oculta botones con `shop.role === "owner"`.
  - `audit_log` guarda quién hizo qué, cuándo y desde qué IP. `appointment_charges.charged_by` guarda quién cobró.
  - «Olvidé mi contraseña» ya tiene enlaces de un solo uso guardados como hash (`password_resets`).
- **Falta.**
  - No hay forma de crear una cuenta de empleado. Hoy el dueño tiene que compartir la suya.
  - No hay rol de barbero ni permisos por persona.
  - **No hay proveedor de correo en producción** (`mailer.ts` solo escribe en la consola en desarrollo). Esto define cómo se invita (D3).

## Reparto

| # | Parte | Rama | Migración | Agente | Depende de |
|---|---|---|---|---|---|
| 1 | Permisos e invitaciones (API) | `feat/r7-equipo-api` | 27 | Codex | — |
| 2 | Pantalla Equipo y panel según permisos | `feat/r7-equipo-panel` | — | Codex | 1 |
| 3 | Rol Barbero y aviso de «No vino» | `feat/r7-barbero` | 28 | Codex | 2 |
| 4 | Topes y control del dueño | `feat/r7-control` | 29 | Codex | 2 |

Claude revisa cada parte antes de pasar a la siguiente. Cada migración se aplica en Neon `develop` antes de desplegar su parte, con permiso.

## Roles y permisos

| Permiso | Dueño | Administrador (inicial) | Barbero (fijo) |
|---|---|---|---|
| Ver la agenda | Siempre | Encendido: toda | Solo sus citas |
| Ver el celular del cliente | Siempre | Encendido | No |
| Crear citas desde el panel | Siempre | Encendido | No |
| Cobrar | Siempre | Encendido | No |
| Cancelar citas | Siempre | Encendido | No |
| Marcar «No vino» | Siempre | Encendido | No (solo avisa) |
| Descuento puntual | Siempre | Encendido, tope 20 % | No |
| Anular un cobro | Siempre | Apagado; si se enciende, solo el mismo día | No |
| Marcar que un barbero faltó hoy | Siempre | Encendido | No |
| Ver y editar fichas de clientes | Siempre | Encendido | No |
| Ver resultados de promociones | Siempre | Apagado | No |
| Crear, editar y pausar promociones | Siempre | Apagado | No |
| Editar servicios y precios | Siempre | Apagado | No |
| Editar barberos y horarios fijos | Siempre | Apagado | No |
| Editar perfil e imágenes de la barbería | Siempre | Apagado | No |
| Avisar que el cliente no vino | Siempre | — | Sí, en sus citas |

- «Encendido/Apagado»: el dueño lo puede cambiar por persona, solo para el administrador.
- «No»: ese rol no lo puede tener.
- **El barbero tiene permisos fijos** (D6): ve sus propias citas de hoy y de los próximos 7 días (hora, nombre y servicio) y avisa que el cliente no vino. Nada más. La pantalla Equipo no le muestra interruptores y la API rechaza cualquier permiso extra para ese rol. Así el dueño no puede darle por error algo que no le corresponde.
- Siempre del dueño, sin delegar (D2): el equipo (invitar, quitar, cambiar permisos), la conexión de WhatsApp, el interruptor «Usar promociones», la configuración inicial y lo que venga de cuenta y suscripción.
- El administrador **siempre** ve las promociones activas con su frase de resumen, y cuántos usos le quedan si tienen tope. Eso es para atender, no son resultados.

## Partes

### 1. Permisos e invitaciones (API) · migración 27

- **Migración `db/27-team.sql`** (aditiva):
  - `shop_members.permissions TEXT[]` con las claves encendidas, y `shop_members.discount_cap_pct SMALLINT` (0 a 100, nulo para el dueño). Los `staff` que ya existan reciben los valores iniciales del administrador.
  - Tabla `member_invitations` (`shop_id`, `token_hash`, `role`, `permissions`, `discount_cap_pct`, `created_by`, `expires_at`, `used_at`, `revoked_at`) con RLS por `shop_id` y permiso para `api_user` (como `db/18-api-user.sql`). El enlace se guarda solo como SHA-256, igual que `password_resets`.
- **Catálogo de permisos** en un solo archivo (`src/api/permissions.ts`): las claves, los valores iniciales por rol y cuáles admite cada rol. Lo usan la API, el contrato y el panel. Una clave desconocida se rechaza con 400.
- **Middleware `requirePermission(key)`** reemplaza a `requireOwnerRole` en cada ruta según la tabla de arriba. El dueño pasa siempre. Las rutas de D2 quedan con `ownerOnly`.
- **Rutas del equipo** (solo el dueño):
  - `GET  /panel/api/shops/:slug/team`: miembros e invitaciones pendientes (nombre, correo, rol, permisos, tope; sin hashes).
  - `POST .../team/invitations`: crea una invitación y devuelve el enlace **una sola vez**.
  - `DELETE .../team/invitations/:id`: la revoca.
  - `PATCH .../team/:memberId`: cambia el rol, los permisos o el tope.
  - `DELETE .../team/:memberId`: quita el acceso. Si la persona ya no pertenece a otra barbería, se cierran sus sesiones.
- **Aceptar la invitación** (público, con tope de intentos):
  - `GET /auth/invitations/:token`: nombre de la barbería y rol, o «enlace vencido o usado» (el mismo mensaje para ambos casos).
  - `POST /auth/invitations/:token/accept`: sin cuenta, crea una con nombre y contraseña (mismas reglas que el registro); con cuenta, pide iniciar sesión y la une a la barbería. Un solo uso.
- **Reglas de seguridad:**
  - El dueño no se puede quitar ni bajar de rol a sí mismo. Siempre queda al menos un dueño.
  - Nadie puede darse permisos a sí mismo ni dar uno que el rol no admite.
  - Todo queda en `audit_log`: `team.invite`, `team.invite_revoke`, `team.join`, `team.update`, `team.remove`.
  - Los registros no guardan el enlace ni el correo completo (`maskEmail`).
- **`/auth/me` y `/panel/api/shops/:slug`** suman `permissions` y `discountCapPct`, para que el panel sepa qué mostrar. Contrato y simulaciones (`web/src/mocks/`) se actualizan.
- **Pruebas:**
  - Cada ruta: el dueño pasa; el administrador pasa o recibe 403 según su permiso; un miembro de otra barbería recibe 404.
  - Invitación vencida, usada o revocada; aceptar con o sin cuenta.
  - Quitar el acceso cierra las sesiones; el último dueño no se puede quitar.
  - RLS de `member_invitations` entre barberías.

**Avance de Codex, 29 dic 2026.** Implementados la migración 27, el catálogo, los permisos por pedido, la API de equipo e invitaciones, el contrato, las simulaciones y las pruebas. La API oculta el celular también en los conflictos de horario. La migración se prueba en `equipo_api_test` sobre la 26 con un administrador previo. Sin cambios en Neon.

**Pendiente para la parte 2.** Adaptar `ContactActions` y cada uso del celular en el panel cuando llegue `null`. Usar `ClientDetailResponse` y `ClientSearchResponse` y quitar las versiones temporales de lectura con teléfono obligatorio (`ClientDetail` y `ClientSummary`). Al crear una ficha se sigue exigiendo el celular. Las simulaciones incluyen Filo (dueño), Norte (administrador) y los enlaces de prueba de `MOCK_INVITATIONS`.

**Revisión de Claude · 29 dic 2026.** Aprobada sin cambios. 723 pruebas en 53 suites en `revision_equipo_test`, tipos y compilación de la raíz y de `web/`, CRLF y `git diff --check` limpios. Sin hallazgos altos ni medios (detalle en la bitácora). La migración 27 va en Neon `develop` antes de desplegar.

### 2. Pantalla Equipo y panel según permisos

- **Ajustes > Equipo** (solo el dueño), con los componentes de `web/src/panel/ui.tsx`:
  - Lista de personas con su rol y un resumen («Cobra, cancela, descuento hasta 20 %»).
  - «Agregar persona»: nombre, correo, rol y permisos con interruptores ya puestos en los valores iniciales. Al guardar, se muestra el enlace con «Copiar» y «Enviar por WhatsApp» (abre `wa.me` sin número, para que el dueño elija el contacto). El aviso dice que vence en 48 horas y que solo se ve una vez.
  - En cada persona: cambiar permisos, cambiar el tope de descuento y «Quitar acceso» con confirmación.
  - Las invitaciones pendientes aparecen con «Revocar».
- **Página para aceptar** (`/invitacion/$token`): «Te invitaron a Filo Barber Club como Administrador». Crear la cuenta o iniciar sesión. Con un enlace vencido: «Este enlace ya no sirve. Pídele uno nuevo al dueño.».
- **El panel respeta los permisos**: se cambia cada `shop.role === "owner"` por un `can(shop, "permiso")` en un solo lugar. Lo que no puede hacer no se muestra; la API igual lo rechaza.
- Etiqueta del rol: «Dueño», «Administrador» y, desde la parte 3, «Barbero».
- **Capturas** a 360 y 1280 px: Equipo vacío, con personas, agregar, enlace creado, aceptar invitación y el panel de un administrador sin permisos de configuración. Temas claro y oscuro.

**Avance de Codex · 29 dic 2026.** Implementados Equipo, permisos por acción y la aceptación de invitaciones con registro, login y MFA en la misma ruta. El panel admite celulares ocultos y usa los contratos definitivos. En el servicio de clientes solo cambiaron los tipos. Las fotos usan `profile.manage`, como exige la API. El descuento puntual y la anulación siguen reservados al dueño hasta la parte 4.

**Comprobaciones.** Tipos y compilación de raíz y web correctos. TypeScript de la raíz no incluyó React ni TSX de la web. Jest pasó 737 pruebas en 54 suites con `equipo_panel_test`. Se revisaron 44 capturas de MSW en `.playwright-mcp/r7p2/` a 360 y 1280 px en oro y clásico (tema claro aplicado en el navegador). Se comprobó que sin permisos no se consultan los resultados de promociones. Vite avisa que el paquete principal supera 500 kB. Pendiente la revisión de Claude.

**Revisión de Claude · 29 dic 2026.** Aprobada sin cambios. 737 pruebas en 54 suites en `revision_panel_test`, tipos y compilación de la raíz y de `web/`, CRLF y `git diff --check` limpios; capturas revisadas a 360 y 1280 px. Sin hallazgos altos ni medios (detalle en la bitácora). Sin migración.

### 3. Rol Barbero y aviso de «No vino» · migración 28

- **Migración `db/28-barber-role.sql`**:
  - Agrega `barber` al `CHECK` de `shop_members.role` y una columna `barber_id` que apunta a `barbers (shop_id, id)`. Un barbero sin ficha vinculada no se puede invitar.
  - Tabla `no_show_reports` (`shop_id`, `appointment_id`, `reported_by`, `reported_at`, `resolved_by`, `resolved_at`, `resolution`: `confirmed` o `dismissed`) con RLS y permiso para `api_user`. Un aviso abierto por cita.
- **Agenda del barbero:**
  - La API siempre filtra por su `barber_id`.
  - El celular del cliente nunca sale en la respuesta para un barbero: no basta con esconderlo en pantalla.
  - En la base, un miembro `barber` siempre tiene la lista de permisos vacía (un `CHECK` lo asegura).
  - Una vista sencilla: sus citas de hoy y de los próximos 7 días, con un selector de día («Hoy», «Mañana» y los siguientes). Cada cita muestra hora, nombre y servicio.
  - La API rechaza fechas fuera de ese rango (antes de hoy o más de 7 días adelante).
- **Avisar que no vino:** el botón aparece desde 15 minutos después de la hora de la cita, solo en sus citas de hoy no cobradas ni canceladas. No marca la cita.
- **Administrador:** la cita con aviso se ve marcada en la agenda («Luis avisa que no vino»), con «Confirmar No vino» o «Sí llegó». Confirmar usa el mismo `marcarNoVino` de hoy y cierra el aviso.
- **Catálogo de roles** en un solo lugar (junto al de permisos, en `src/api/permissions.ts`), del que leen la API, el contrato, la pantalla y las pruebas. Cada rol dice:
  - su nombre en pantalla y una frase corta («Atiende la caja y la agenda», «Ve sus citas y avisa si alguien no vino»);
  - si sus permisos se eligen con interruptores (administrador) o son fijos (barbero);
  - si necesita una ficha de barbero vinculada.

  Un rol nuevo en el futuro se agrega con una entrada en el catálogo, sin rehacer el formulario.
- **Elegir el rol al agregar persona:** en la pantalla Equipo, el rol pasa de texto fijo a una lista para elegir, cada opción con su frase, usando los componentes que ya existen en `ui.tsx`. El formulario se adapta al rol: con «Administrador» muestra los interruptores; con «Barbero» pide elegir su ficha y no muestra interruptores. La etiqueta del rol en el menú y en la lista del equipo también sale del catálogo.
- **Pruebas:** el barbero no ve citas de otros ni celulares (en la respuesta de la API); no puede avisar antes de tiempo, dos veces, en citas ajenas o en citas cobradas; solo quien tiene «Marcar No vino» confirma. Invitar o cambiar un barbero con algún permiso extra responde 400.
- **Capturas** del barbero a 360 px (su uso real es el celular), con hoy y otro día; del formulario «Agregar persona» con cada rol; y de la agenda del administrador con un aviso.

**Avance de Codex · 30 dic 2026.** Implementados la migración 28, el catálogo de roles, la invitación vinculada a una ficha y «Mis citas» para hoy y los siete días siguientes en Bogotá. El barbero solo puede consultar sus citas y enviar avisos. La caja revisa los avisos desde Inicio y Agenda. El cobro, la cancelación y la resolución cierran el aviso en la misma transacción que modifica la cita.

**Comprobaciones.** Tipos y compilación de raíz y web correctos, sin React ni TSX de la web en la raíz. Con `barbero_test`, la última ejecución de `npm test` pasó 741 de 744 pruebas en 53 de 54 suites. Tres casos de `schedules.test.ts` superaron los cinco segundos. Al repetir esa suite sola pasaron sus 12 pruebas. En otros intentos hubo tiempos de espera en otras suites. Todas pasaron entre ejecuciones, pero falta una pasada completa en verde. El paso 27→28 conserva los permisos y el tope personalizados del administrador previo. Revisadas 36 capturas con MSW en `.playwright-mcp/r7p3/`, a 360 y 1280 px, en oro y clásico (claro forzado en el navegador). Se comprobó el cambio de rol con las flechas del teclado y la redirección desde Agenda a «Mis citas».

**Pendiente.** Repetir Jest en una sola pasada, revisión de Claude y aplicar la migración en Neon con permiso. Vite avisa que el paquete principal supera 500 kB. En clásico sigue el bajo contraste de los botones principales y algunos bloques de agenda. El ajuste global de colores queda fuera de esta parte.

**Revisión de Claude · 30 dic 2026.** Aprobada con tres detalles corregidos: un punto doble, invitar con una ficha desactivada (con prueba) y el orden de un `import`. 744 pruebas en 54 suites en una sola corrida en `revision_barbero_test`; tipos y compilación de la raíz y de `web/`, CRLF y `git diff --check` limpios; capturas revisadas a 360 y 1280 px. Sin hallazgos altos ni medios (detalle en la bitácora). Migración 28 aplicada en Neon `develop` el 30 dic 2026, con el respaldo `develop-respaldo-antes-28`. El contraste del tema clásico queda como deuda aparte.

### 4. Topes y control del dueño · sin migración

- **Tope del descuento puntual:** al cobrar, la API compara el descuento (en % o pesos, llevado a porcentaje del precio) con el `discount_cap_pct` de quien cobra. Si lo supera: 403 con «Tu descuento máximo es 20 %. Pídele al dueño que lo autorice.». El formulario muestra el tope antes de enviar.
- **Anular un cobro:** si el administrador tiene el permiso, solo puede anular cobros del mismo día (hora de Bogotá). El dueño, siempre.
- **Faltó hoy:** con el permiso, el administrador crea una ausencia para el día de hoy del barbero, usando `barber_time_off`. No puede tocar otros días ni el horario fijo.
- **Descuentos por persona en los resultados** (solo el dueño): la línea de descuentos puntuales se separa por persona («Ana: 4 descuentos · $18.000»), con `charged_by`.
- **Migración `db/29-...`**, solo si hace falta (por ejemplo, un índice por `charged_by`). Si no hace falta, esta parte queda sin migración.
- **Pruebas:** tope en % y en pesos, justo en el límite y por encima; anular de ayer como administrador (403) y como dueño (OK); ausencia de hoy sí y de mañana no.

**Avance de Codex · 30 dic 2026.** Implementados los tres permisos en API, panel y MSW, con tope editable, anulación según el día de Bogotá, marca y corrección de «Faltó hoy» y resultados por persona solo para el dueño. Según la revisión de Claude, el cobro usa los permisos y el tope que `ownerFromSession` vuelve a leer mediante `shopsOf` en cada petición. Sin permiso o con tope nulo devuelve 403. Se comprobó que bajar el tope tiene efecto en el siguiente cobro sin iniciar sesión otra vez. `src/api/db.ts` coincide con `develop`. El índice por barbería y fecha cubre la consulta sin migración.

**Comprobaciones.** Pasaron las 752 pruebas de 54 suites en `topes_test`, tipos y compilación de raíz y web. La raíz no incluye React ni TSX. Se revisaron 40 capturas MSW en `.playwright-mcp/r7p4/` a 360 y 1280 px, en Oro y Clásico. El tema claro se aplicó en el navegador de prueba porque el panel fija Oro. Persiste el contraste bajo de algunos controles en Clásico y Vite avisa del tamaño del paquete. Queda la revisión de Claude.

**Revisión de Claude · 30 dic 2026.** Aprobada con una corrección: `withShop` vuelve a quedar igual que en `develop` y el cobro usa el tope de la sesión, cerrado por defecto si falta el permiso o el tope. 752 pruebas en 54 suites en una sola corrida en `revision_topes_test`; tipos y compilación de la raíz y de `web/`, CRLF y `git diff --check` limpios; capturas revisadas a 360 y 1280 px. Sin hallazgos altos ni medios después de la corrección (detalle en la bitácora). Sin migración.

## Decisiones (aprobadas el 29 dic 2026)

Ya aprobadas en REQUISITOS el 29 dic 2026: el nombre «Administrador»; el barbero ve nombre y servicio sin celular; avisa desde 15 minutos después; tope configurable con 20 % sugerido; anular solo el dueño, o el administrador el mismo día; resultados de promociones apagados por defecto para el administrador y con descuentos por persona para el dueño; el administrador marca la falta de hoy y el horario fijo lo cambia el dueño.

- **D1. Permisos por persona.** Propuesta: cada persona tiene sus propios interruptores, que parten de los valores iniciales de su rol. Sin «roles a medida» con nombre propio: es más simple y cubre lo mismo. Si un día hay muchos empleados, se pueden agregar plantillas.
- **D2. Lo que nunca se delega.** Propuesta: el equipo, la conexión de WhatsApp, «Usar promociones», la configuración inicial, y lo de cuenta y suscripción. Si un administrador pudiera manejar el equipo, podría darse a sí mismo cualquier permiso.
- **D3. Cómo se invita.** Propuesta: un enlace que el dueño copia o manda por WhatsApp. Vence en 48 horas, sirve una sola vez y se puede revocar. Por correo, cuando haya proveedor (hoy no hay en producción).
- **D4. Una persona en varias barberías.** Propuesta: sí, con su misma cuenta (la base ya lo permite). Al entrar, el panel abre la primera barbería y se cambia a otra con el selector «Cambiar de barbería» que ya existe. Los permisos son distintos en cada barbería y el dueño de una no ve que la persona trabaja en otra.
- **D5. Efecto inmediato.** Propuesta: un cambio de permisos vale desde el siguiente clic. Quitar el acceso cierra sus sesiones si no pertenece a otra barbería.
- **D6. Permisos del barbero.** Decidido por el dueño del proyecto el 29 dic 2026: fijos y no configurables. Ve solo sus citas de hoy y de los próximos 7 días (ampliado el 30 dic 2026) y avisa que el cliente no vino. Así se evita que el dueño le dé por error un permiso que no es para el barbero.
- **D7. Nombre en la base.** Propuesta: el valor `staff` se queda en la base y en pantalla se muestra «Administrador». Renombrarlo no aporta y obliga a tocar datos existentes.
- **D8. Tope por persona.** Propuesta: el tope de descuento se fija por persona, no uno para toda la barbería. Así una cajera nueva puede tener 10 % y el administrador de confianza 30 %.
- **D9. Segundo paso de seguridad (MFA).** Propuesta: recomendado y no obligatorio en esta versión. La pantalla Equipo muestra quién lo tiene activo. Más adelante, el dueño podría exigirlo.
- **D10. Roles en un catálogo.** Decidido por el dueño del proyecto el 30 dic 2026: el rol se elige de una lista que sale de un catálogo único, para que un rol nuevo no obligue a rehacer la pantalla ni la API.

## Fuera de este plan

- El centro de notificaciones (R8): los avisos al dueño por descuentos grandes o cobros anulados van ahí.
- Una pantalla de «Actividad» con todo el `audit_log`. Por ahora, los descuentos por persona cubren el control principal.
- Correos de invitación, cuando haya proveedor de correo.
