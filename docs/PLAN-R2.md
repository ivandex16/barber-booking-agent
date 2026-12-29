# Plan R2: promociones que crea el dueño

Estado: **aprobado** (28 dic 2026), con las decisiones D1 a D7 tal como se proponen al final. Requisito: [`REQUISITOS.md`](./REQUISITOS.md), R2. Base: R1 (fichas e historial), ya en `develop`.

## Reparto

| # | Parte | Rama | Migración | Agente | Depende de |
|---|---|---|---|---|---|
| 1 | Política de privacidad: finalidad de promociones | `feat/r2-privacidad` | — | Antigravity | — |
| 2 | Cobrar una cita (marca de servicio realizado) | `feat/r2-cobrar` | `db/22-charges.sql` | Codex | — |
| 3 | Promociones: tabla, ajuste y API | `feat/r2-promociones-api` | `db/23-promotions.sql` | Codex | 2 |
| 4 | Panel: crear, editar y pausar promociones | `feat/r2-promociones-panel` | — | Codex | 3 |
| 5 | Motor: qué promoción le toca a una cita | `feat/r2-motor` | — | Codex | 3 |
| 6 | Cobrar con descuento | `feat/r2-cobrar-descuento` | — | Codex | 2 y 5 |
| 7 | Avance del cliente en su ficha («lleva 2 de 6») | `feat/r2-avance-ficha` | — | Codex | 5 |
| 8 | Resultados por promoción | `feat/r2-resultados` | — | Codex | 6 |
| 9 | Precio con descuento en la web de reservas | `feat/r2-precio-web` | `db/25-booking-promotion.sql` | Codex | 6 |
| 10 | Reglas que elige el dueño en cada promoción | `feat/r2-reglas-promocion` | `db/24-promotion-options.sql` | Codex | 4 y 5 |

La parte 10 se agregó y se aprobó el 28 dic 2026. Va después de la 5 y antes de la 6, por eso toma la migración 24 y la 9 pasa a la 25.

Claude revisa cada parte antes de pasar a la siguiente. La 4 y la 5 no se tocan entre sí y podrían ir en paralelo, pero van en orden para no mezclar cambios de `contract.ts`.

## Cómo funciona

- **Una visita cuenta cuando se cobra.** Hoy solo se sabe que una cita se agendó. Se agrega la acción **«Cobrar»** en el detalle de la cita: registra lo que se cobró y deja la cita como atendida. Es la marca de «servicio realizado» que pide `REQUISITOS.md` y sirve aunque las promociones estén apagadas.
- **El cobro guarda una foto.** Precio de lista, descuento, total, la promoción usada y su frase de resumen tal como estaban ese día. Editar o apagar una promoción después no cambia cobros hechos.
- **Los sellos no se guardan: se calculan.** Sellos de una promoción = visitas cobradas del cliente desde su último canje de esa promoción y dentro del vencimiento (12 meses por defecto). Así no hay contadores que se desincronicen, apagar las promociones no borra nada y el tiempo apagado cuenta para el vencimiento, como pide el requisito.
- **La app sugiere, la persona decide.** Al cobrar, el panel muestra la mejor promoción que aplica y el motivo («Cumpleaños: 20 % · cumple el 30 de diciembre»). Quien cobra la acepta o la quita. Nunca se aplica sola.
- **No se suman.** Si aplican varias, se sugiere la de mayor descuento (decisión 3 de `REQUISITOS.md`).
- **Interruptor por barbería.** «Usar promociones» en Ajustes, apagado por defecto. Apagado: no se ven promociones, sugerencias ni avance; cobrar sigue funcionando sin descuento.
- **Cliente de paso:** sin ficha solo le aplican promociones que no dependen de la persona (por ejemplo, «Martes de barba»).
- **Dos tipos de promoción.** *Personales*: dependen del historial o los datos del cliente (sellos, cumpleaños, primera visita, «no vuelve»). *De calendario*: dependen solo de la cita (día, hora, anticipación, «siempre»).
- **El cliente solo ve las de calendario, y solo en la web de reservas** (parte 9): «Martes de barba: $20.000 en vez de $25.000». Las personales se ven solo en el panel; WhatsApp no muestra promociones en esta versión, y la tarjeta para el cliente es R4.

### Formulario de una promoción

| Campo | Valores en la primera versión |
|---|---|
| Nombre | Texto libre, de 2 a 60 caracteres |
| Cuándo aplica | Siempre · al completar N visitas · cumpleaños (días antes y después) · primera visita · no vuelve hace N días · reservó con N horas de anticipación |
| Qué gana | % de descuento · valor fijo en pesos · precio final fijo («la barba a $20.000») · servicio gratis |
| Sobre qué | Todos los servicios o los elegidos (un combo es un servicio más; ver D6) |
| Con qué barberos | Todos o los elegidos (para llenar la agenda de uno en particular) |
| Vigencia | Fechas desde/hasta, días de la semana, franja de horas, máximo de usos (ver D2) |
| Sellos | Para «N visitas»: qué servicios suman sello (todos o los elegidos) y vencimiento en meses o sin vencimiento |
| Estado | Activa · pausada · apagada |

- Plantillas: **Sellos** (6 visitas, 50 %, vencen a los 12 meses) y **Cumpleaños** (20 %, 3 días antes y 3 después).
- Antes de guardar, una frase de resumen: «Al completar 6 visitas, 50 % en cualquier servicio». La genera una sola función compartida por la API y el panel.
- Un descuento nunca deja el total por debajo de cero. «Servicio gratis» = total 0 solo en los servicios elegidos. «Precio final fijo» no aplica si el servicio ya cuesta menos.
- «Anticipación» se mide desde que se creó la cita hasta su hora de inicio (`appointments.created_at`). Las citas antiguas sin esa fecha no la cumplen.

## Autorización de datos (Ley 1581)

- Usar el historial y el cumpleaños para dar beneficios es una **finalidad nueva**. La política (`web/public/privacidad.html`) debe decirlo; la parte 1 la agrega y sube `PRIVACY_VERSION`.
- Propuesta (D7): las promociones que dependen de la persona (sellos, cumpleaños, primera visita, «no vuelve») solo se sugieren a fichas **con autorización**. Las de calendario («martes», «siempre») aplican a cualquiera, incluso de paso.
- Pendiente para el especialista en Ley 1581, junto con lo de R1: si las autorizaciones con la versión anterior cubren la finalidad nueva o hay que pedirlas otra vez.

## Partes

### 1. Política de privacidad: finalidad de promociones
- `web/public/privacidad.html`: agregar «ofrecer beneficios y promociones según tus visitas y tu cumpleaños», sin tecnicismos. `src/api/privacy.ts`: nueva `PRIVACY_VERSION`.
- **Comprobar:** la página en móvil y escritorio en todos los temas; `npm test` (las pruebas que comparan la versión).
- **Qué cambió:**
  - `web/public/privacidad.html`: fecha actualizada a `28 de diciembre de 2026`; nuevos puntos de pagos y promociones usadas, finalidad de beneficios/promociones, texto de no publicidad de terceros/no mensajes promocionales, condición de autorización para beneficios personales, plazo de conservación («mientras la barbería use el servicio») y aviso de pérdida del avance al borrar la ficha. Sin cambios en plazos de 8 y 30 días, proveedores, contacto ni `privacidad.css`, y sin estilos en línea.
  - `src/api/privacy.ts`: `PRIVACY_VERSION = "2026-12-28"`.
- **Comprobado:** `npx tsc --noEmit`, `npm run build` y `npm test -- --testTimeout=30000` (40/40 suites, 528/528 pruebas en `r2privacidad_test`); `/privacidad.html` a 360 × 780 (0 px de desbordamiento) y 1280 × 800 (sin desbordamiento horizontal; `scrollWidth` 1265 px) y paso 4 en tema `mafia` (360 × 780) confirmando que el enlace abre la página nueva (HTTP 200). Capturas en `.playwright-mcp/r2p1/`. Saltos CRLF y `git diff --check` sin avisos.

### 2. Cobrar una cita (marca de servicio realizado)
- `db/22-charges.sql`: tabla `appointment_charges` (`shop_id`, `appointment_id`, precio de lista, descuento, total, promoción y frase usadas —vacías en esta parte—, `charged_at`, `charged_by`). Una por cita. RLS y permiso para `api_user`.
- API: `POST …/appointments/:id/charge` (dueño y empleado) solo para citas `booked` que ya empezaron; `DELETE …/charge` para anular (solo dueño, ver D3). Registro de acciones con el id.
- `PanelAppointment` suma `charge` (o `null`). La agenda muestra las citas cobradas con una marca discreta.
- **«Visita» cambia de significado:** pasa a ser cita cobrada (ver D1). Afecta `visits` y `lastVisit` de las fichas (R1) y las métricas de Inicio (dinero cobrado frente a esperado).
- Panel: botón «Cobrar $25.000» en `AppointmentSheet.tsx`; después, «Cobrada · $25.000» y «Anular cobro» para el dueño.
- **Pruebas:** cobrar, doble cobro (409), cita futura o cancelada (rechazo), anular, barbería ajena, cliente de paso, conteo de visitas.

#### Qué cambió

Hecha por Codex y revisada por Claude.

- El cobro guarda el precio reservado, el total, la hora y quién cobró. Las rutas de cobro y anulación registran la acción con el id de la cita. Ambas comparten el bloqueo de la cita con cancelar y marcar «No vino». Una cita cobrada sigue en `booked`.
- El detalle permite cobrar al dueño y al empleado, y anular solo al dueño. Día, semana e historial muestran la marca junto a la hora. Las fichas cuentan únicamente las visitas cobradas y muestran las 50 citas pasadas más recientes de cualquier estado.
- Ajuste de agenda del 28 dic 2026. El detalle y el historial muestran «Cobrada» en verde cuando existe un cobro. Al terminar un turno reservado sin cobro, la etiqueta pasa a «Por cobrar». Día y semana comparten la misma leyenda.
- El Inicio suma por fecha del cobro en Bogotá. Si la cita es anterior al rango de la agenda, `earlierCharges` aporta solo el importe y la hora. Las simulaciones comparten los cobros entre agenda y fichas.

#### Comprobado

- `npx tsc --noEmit`, `npm test -- --testTimeout=30000` (536 pruebas en 40 suites en `r2p2codex_test`) y `npm run build`. En `web/` pasaron `npm run typecheck` y `npm run build`. CRLF y `git diff --check` limpios.
- Se probaron simultaneidad, permisos, RLS, registro de acciones, precio reservado, visitas, métricas, limpieza de la demo y anonimización. En MSW se verificaron el cobro, la anulación, los errores 409 y 404 y los cambios en visitas.
- API local en tema oro a 360 × 780 y 1280 × 800. Se revisaron el detalle antes y después de empezar, la activación con la hoja abierta, la cita cobrada con ambos roles, la confirmación de anular, el día, la semana, la ficha y el Inicio. Las 18 capturas en `.playwright-mcp/r2p2/` tienen 0 px de desbordamiento horizontal. La cita cobrada de 20 minutos mide 22 px y deja 2 px hasta la siguiente.
- En Postgres local con las migraciones 01 a 21 y datos ficticios, la 22 conservó sin cambios 4 citas y 2 fichas. La tabla de cobros empezó vacía.
- Revisada por Claude. La migración 22 se aplicó y registró en Neon `develop` el 28 dic 2026, con respaldo previo. Los descuentos y las promociones corresponden a las siguientes partes.

### 3. Promociones: tabla, ajuste y API
- `db/23-promotions.sql`: `shops.promotions_enabled` (falso por defecto) y tabla `promotions` con los campos del formulario; `shop_id`, RLS y `api_user`.
- Contrato (`contract.ts`): `Promotion`, `NewPromotionBody`, `UpdatePromotionBody` y `promotionSummary()` (la frase), con validación cruzada (por ejemplo, «N visitas» exige N ≥ 2; porcentaje de 1 a 100).
- API (dueño): listar, crear, editar, pausar y apagar; activar el interruptor. Empleado: solo lectura. Registro de acciones.
- **Pruebas:** validaciones, frase de resumen para cada combinación, barbería ajena, interruptor.

#### Qué cambió

Hecha por Codex y revisada por Claude.

- La migración 23 crea `promotions`, el ajuste por barbería y la clave foránea desde los cobros. Las promociones se conservan en los tres estados y las 100 plazas incluyen las apagadas. El alta bloquea la fila de la barbería antes de contar.
- `PromotionBody` sirve para crear y reemplazar. Normaliza listas, indica qué campo corregir y separa los límites total y por cliente. `promotionKind` clasifica las seis condiciones y `promotionSummary` genera la frase con los nombres actuales.
- El dueño puede escribir y el empleado solo leer. Al editar se pueden conservar las selecciones inactivas. Los combos se eligen por su propio id. El interruptor se refleja en `/auth/me` y conserva las promociones. Se registran las cuatro acciones de escritura.
- Las cinco rutas tienen simulaciones con tres ejemplos. La interfaz queda para la parte 4. La evaluación de promociones y la autorización para beneficios personales corresponden a la parte 5.

#### Comprobado

- `npx tsc --noEmit`, `npm test -- --testTimeout=30000` (557 pruebas de 42 suites en `r2p3final_test`) y `npm run build`. En `web/`, `npm run typecheck` y `npm run build`. CRLF y `git diff --check` limpios.
- Se probaron los límites de condiciones y premios, los resúmenes, los permisos, RLS, el registro, la clave foránea y 10 inserciones inválidas directas. Al crear dos promociones simultáneas con 99 apagadas se obtuvo un 201 y un 409.
- En la copia local con las migraciones 01 a 22 se aplicó solo `db/23-promotions.sql`. Las 4 citas, 2 fichas y 3 cobros conservaron todos sus valores. El interruptor quedó apagado y la tabla empezó vacía.
- Se probaron las cinco rutas de MSW y el ajuste de sesión. El Inicio existente cargó con datos simulados a 360 × 780 y 1280 × 800 con 0 px de desbordamiento horizontal. Capturas en `.playwright-mcp/r2p3/`.
- Revisada por Claude. La migración 23 se aplicó y registró en Neon `develop` el 28 dic 2026, con respaldo previo.

### 4. Panel: crear, editar y pausar promociones
- Sección «Promociones» en el menú (solo con el interruptor encendido) y el interruptor en `SettingsPage.tsx`.
- Lista con estado y frase; hoja con el formulario, plantillas y la frase en vivo. Componentes de `ui.tsx`.
- Simulaciones en `web/src/mocks/` para las rutas nuevas.
- **Comprobar:** móvil y escritorio; crear desde plantilla, editar, pausar, apagar; interruptor apagado oculta todo.

#### Qué cambió

Hecha por Codex y revisada por Claude.

- El interruptor de Ajustes actualiza la sesión y la lista. La sección aparece después de Servicios en el menú lateral y en Más. Con las promociones apagadas, la ruta ofrece volver a Ajustes al dueño.
- El dueño puede crear, editar, pausar, activar, apagar con confirmación y reactivar promociones. El empleado consulta los tres grupos y ve el interruptor deshabilitado.
- La hoja empieza con Sellos, Cumpleaños o en blanco. Valida con `PromotionBody`, muestra los errores junto a cada campo y usa `promotionSummary` para la frase en vivo. Los elementos inactivos que ya estaban elegidos se pueden quitar una vez. Se añadieron las lecturas simuladas de los catálogos de servicios y barberos.
- Quedan para las partes 5 y 6 la evaluación por cita y el descuento al cobrar.

#### Comprobado

- Pasaron `npx tsc --noEmit`, `npm test -- --testTimeout=30000` (570 pruebas de 44 suites con PostgreSQL local) y `npm run build`. El listado del compilador de la raíz tuvo cero coincidencias con TSX de la web o React. En `web/` pasaron `npm run typecheck` y `npm run build`. CRLF y `git diff --check` limpios.
- En Chromium con la API local se crearon promociones desde las tres opciones. Se comprobó la edición con límites guardados, la frase al cambiar las visitas, los errores por campo, las opciones inactivas, los cambios de estado, la vista de empleado y el menú al encender y apagar sin recargar.
- 38 capturas en `.playwright-mcp/r2p4/`, a 360 × 780 y 1280 × 800, con 0 px de desbordamiento horizontal. También se probaron los cinco manejadores de promociones y los dos catálogos de MSW.

### 5. Motor: qué promoción le toca a una cita
- Función pura `promotionsFor(cita, ficha, visitas, promociones, ahora)` que devuelve las que aplican, ordenadas por descuento, cada una con su motivo. Sin base de datos, fácil de probar.
- API: `GET …/appointments/:id/promotions` arma los datos y llama al motor. Respeta el interruptor y D7.
- El motor sabe separar las de calendario de las personales (la parte 9 usa solo las primeras).
- **Pruebas** (la parte más importante): cada condición, vigencia por fecha, día y hora, servicios y barberos elegidos, anticipación (justo en el límite y cita sin fecha de creación), precio final fijo mayor que el precio de lista, máximo de usos, sellos que solo cuentan ciertos servicios, vencimiento de sellos, reinicio tras el canje, cumpleaños que cruza fin de año, 29 de febrero, cliente de paso, ficha sin autorización, empate de descuentos.

#### Qué cambió

Hecha por Codex y revisada por Claude.

- El motor devuelve alternativas independientes con motivo, tipo, descuento y total en pesos. Omite descuentos de cero y conserva el orden de entrada en empates. La API y MSW dan prioridad a la promoción creada primero y usan el id si coinciden las fechas de creación.
- Los porcentajes se redondean al peso más cercano por defecto. Con `discountRounding` de 100 o 1000 se baja al múltiplo elegido desde el descuento exacto. Los demás premios conservan su importe.
- La fecha de referencia es la de inicio de la cita en Bogotá. La vigencia incluye ambas fechas y excluye la hora final. El cumpleaños del 29 de febrero se celebra el 28 en años comunes. Los sellos vencen al cumplir los meses indicados, ajustando al último día del mes. La plantilla mantiene 12 meses y `null` conserva los sellos sin vencimiento.
- Por defecto el premio se ofrece después de N visitas cobradas y la visita del canje no suma. El cliente de paso puede usar promociones de calendario con tope individual sin conteo por ficha. El motor también acepta `stampsRewardOn: "completing"` y `walkInWithClientCap: "deny"`.
- Con `redeemVisitEarnsStamp: true`, el canje inicia la tarjeta nueva si el servicio suma. Cada sello vence por separado por defecto. Con `stampsExpiryMode: "card"`, el primer sello fija el vencimiento de toda la tarjeta. Un sello en esa fecha o después abre otra tarjeta. Queda para otra parte configurar y guardar las cinco opciones por barbería.
- Dueño y empleado pueden consultar las alternativas. Una cita ajena o inexistente da 404. Una cita cobrada, cancelada, marcada como ausente o con promociones apagadas devuelve una lista vacía. Las sugerencias personales exigen autorización. Queda para la parte 6 aplicar y volver a validar el descuento al cobrar.

#### Comprobado

- Pasaron `npx tsc --noEmit`, `npm test -- --testTimeout=30000` (594 pruebas en 45 suites con PostgreSQL local en `motor_test`) y `npm run build`. Los 717 archivos del listado de TypeScript de la raíz no incluyen React ni TSX de la web.
- Las pruebas cubren las seis condiciones, los cuatro premios, los límites de tiempo y uso, combos, barberos, sellos y cumpleaños. La ruta se probó con ambos roles, el interruptor, autorización, clientes de paso y citas con el mismo código en dos barberías.
- En la revisión se verificó el desempate por antigüedad en MSW y en la ruta con el id mayor en la promoción más antigua. Se probaron el canje con y sin sello, servicios excluidos, vencimiento individual y por tarjeta, reinicio en la fecha límite y después, fin de mes, ausencia de vencimiento y los tres redondeos, incluido el descuento de cero.
- En `web/` pasaron `npm run typecheck` y `npm run build` con el aviso de tamaño de Vite. MSW se comprobó en memoria con el interruptor, autorización, cliente de paso, cita cobrada y 404. Sin cambios de pantallas ni capturas.
- Revisada por Claude: repitió las comprobaciones en su propia base (594 de 594 pruebas). En la revisión se pidió desempatar por fecha de creación, y el dueño aprobó tres opciones más del motor: el canje que suma sello, el vencimiento por tarjeta y el redondeo.

### 6. Cobrar con descuento
- La hoja de cobro muestra la sugerencia y su motivo; quien cobra la acepta o la quita. Se guarda la foto de la promoción en el cobro.
- La API vuelve a calcular el motor al cobrar: si la promoción ya no aplica (por ejemplo, se acabaron los usos), responde con conflicto y el panel actualiza la sugerencia.
- Canjear una promoción de sellos reinicia el conteo (decisión 1 de `REQUISITOS.md`).
- **Pruebas:** cobro con y sin descuento, canje y reinicio, promoción editada después del cobro, carrera entre dos cobros por el último uso.

#### Detalle (29 dic 2026)

Sin migración: `appointment_charges` ya tiene `discount_cop`, `promotion_id` y `promotion_summary` desde la parte 2.

- **API.** `POST …/charge` acepta un cuerpo opcional `{ promotionId: uuid | null }`. Sin cuerpo o con `null`, cobra el precio completo, como hoy.
  - Con una promoción, dentro de la misma transacción y después de bloquear la cita: bloquear la fila de esa promoción (`FOR UPDATE`), volver a calcular el motor con los mismos datos que `GET …/promotions` y buscar esa promoción en el resultado.
  - Si no aparece, responde 409 con un código nuevo, `PROMOTION_UNAVAILABLE`, y el mensaje «Esta promoción ya no aplica. Revisa la sugerencia.». Esto pasa si la promoción se pausó, se acabaron sus usos o cambió su regla.
  - Si aparece, guarda `discount_cop`, `total_cop`, `promotion_id` y en `promotion_summary` la frase de la promoción en ese momento.
  - El cálculo de `promocionesDeCita` se separa para recibir la conexión de la transacción. La ruta GET y el cobro usan la misma función.
- **Quién y qué.** Dueño y empleado cobran con o sin descuento (D3). Solo se aplica una promoción (D4).
- **Sellos.** No hace falta lógica nueva: un cobro con la promoción de sellos ya cuenta como canje en el motor y reinicia la tarjeta. Anular el cobro libera el uso y deshace el canje.
- **Contrato.** `ChargeBody` para el cuerpo. `PanelAppointment.charge` suma `listPriceCOP`, `discountCOP` y `promotionSummary` (o `null`). El detalle muestra lo guardado aunque la promoción cambie después.
- **Panel.** En el detalle, si la cita puede cobrarse y las promociones están encendidas, se consultan las promociones de la cita:
  - Viene elegida la de mayor descuento, con su nombre, su motivo y el descuento. Debajo, las demás que aplican y «Sin descuento», para elegir una sola.
  - El botón dice el total final: «Cobrar $20.000».
  - Ante el 409, se muestra el mensaje, se vuelve a consultar y se elige otra vez la mejor.
  - Si la consulta falla, se puede cobrar sin descuento y se muestra un aviso.
  - Ya cobrada: «Cobrada · $20.000», y debajo «Antes $25.000 · {frase}».
  - Con componentes de `ui.tsx` y tokens del tema.
- **Simulaciones.** MSW acepta el cuerpo, guarda el descuento y devuelve 409 si la promoción ya no está en la lista.

#### Avance de Codex (29 dic 2026)

- El cobro acepta una promoción opcional. Después de bloquear la cita, bloquea la promoción de esa barbería y vuelve a consultar el mismo motor que usa la sugerencia. Guarda el descuento, el total y la frase con los nombres vigentes. La agenda y el detalle conservan esos datos aunque se edite la promoción. Los cobros anteriores al rango de Inicio mantienen solo el total y la hora.
- La hoja propone el mayor descuento, permite elegir otra opción o «Sin descuento» y muestra el total. Ante un 409 actualiza las opciones y vuelve a elegir la mejor. MSW conserva los canjes y los libera al anular.
- Pasaron `npx tsc --noEmit`, `npm run build` y `npm test` en `descuento_test` (607 pruebas en 46 suites). Se probaron los dos roles, el precio completo, las promociones inválidas, ajenas o no disponibles, la conservación de la frase, el canje y la anulación de sellos. Por el último uso simultáneo hubo un 201 y un 409. El listado de 720 archivos de la raíz no incluye React ni TSX de la web.
- En `web/` pasaron `npm run typecheck` y `npm run build` con el aviso de tamaño de Vite. En Chromium con MSW se verificaron la sugerencia, «Sin descuento», el 409 al pausar la opción elegida, el cobro con descuento y el aviso con cobro a precio completo si falla la consulta. Las ocho capturas de `.playwright-mcp/r2p6/` a 360 × 780 y 1280 × 800 tienen 0 px de desbordamiento horizontal.
- Corrección de revisión del 29 dic 2026. La API y MSW pasan al motor todos los cobros del cliente salvo el de la propia cita. El motor los ordena por hora de cobro aunque ya haya empezado el siguiente turno. Con corte a las 10:00, barba a las 10:30 y canje a las 10:40, la segunda cita ya no ofrece el premio de sellos ni «Primera visita». Intentar repetir cualquiera de los dos devuelve 409.
- Tras la corrección pasaron los tipos y las compilaciones de la raíz y la web. En `descuento_test`, la primera ejecución de `npm test` tuvo un tiempo de espera en `ratelimit.test.ts` (608 de 609). Al repetir sin cambiar el límite pasaron las 609 pruebas de 46 suites.
- Revisada por Claude: repitió las comprobaciones en su propia base (609 de 609 pruebas) y revisó las capturas. En la revisión pidió que los cobros de citas seguidas cuenten aunque se hagan después de empezar la siguiente. Sin migración.

### 7. Avance del cliente en su ficha
- `ClientDetail` suma el avance por promoción de sellos («lleva 2 de 6, vencen el 3 de marzo») y las promociones de cumpleaños próximas. Se muestra en `ClientPage.tsx` y como dato breve al reconocer al cliente en «Nueva cita».
- Oculto con el interruptor apagado o si la ficha no tiene autorización.

#### Detalle (29 dic 2026)

Sin migración: el avance se calcula de los cobros, como en el motor.

- **Motor.** Una función pura nueva, `clientProgress(ficha, visitas, promociones, hoy)`, en `promotions.engine.ts`. El conteo de sellos se comparte con `stampReason` para que la ficha y el cobro nunca den números distintos. Las pruebas actuales del motor no cambian.
  - **Sellos.** Para cada promoción activa de visitas con al menos un sello vigente, devuelve:
    - los sellos y los que hacen falta;
    - si ya puede canjear;
    - la fecha en que baja el avance: el sello más antiguo en «cada uno por separado» o la tarjeta en «todos juntos», o `null` si no vencen.
  - **Cumpleaños.** Para cada promoción activa de cumpleaños, devuelve la fecha de la celebración y la ventana (días antes y después). Solo si hoy está dentro de la ventana o si empieza en los próximos 30 días.
  - Se omiten las promociones fuera de vigencia (`validTo` pasado) y las que no son de sellos ni de cumpleaños.
- **Contrato.** `ClientDetail` suma `promotions`, una lista de `{ kind: "stamps", promotionId, name, summary, stamps, needed, ready, expiresOn }` o `{ kind: "birthday", promotionId, name, summary, celebration, from, to }`. Las fechas van como `AAAA-MM-DD`. La lista viene vacía con el interruptor apagado o sin autorización, y en ese caso no se consulta el historial.
- **API.** `detalleCliente` reúne las promociones activas y los cobros del cliente con la misma consulta que usa el cobro, y llama al motor. Dueño y empleado ven lo mismo que hoy en la ficha.
- **Panel.**
  - En `ClientPage.tsx`, una sección «Promociones» con una línea por promoción:
    - sellos: «Sellos · lleva 2 de 6. El próximo vence el 3 de marzo.», o «Ya puede canjear su premio.»;
    - cumpleaños: «Cumpleaños el 3 de marzo · 20 % de descuento, del 28 de febrero al 6 de marzo.».
  - En «Nueva cita», al reconocer un cliente con autorización, una línea breve con el dato más útil: un premio listo, luego el cumpleaños y luego los sellos.
  - Los textos se arman en un `.ts` sin React. Se usan los componentes de `ui.tsx`.
- **Simulaciones.** Una ficha con sellos a medias, otra con el premio listo y otra con cumpleaños próximo.
- **Pruebas:** avance con sellos que vencen por separado y por tarjeta, canje que reinicia, servicios que no suman, cumpleaños dentro y fuera de la ventana (incluido el fin de año), interruptor apagado, ficha sin autorización (sin leer el historial), promoción pausada o vencida, empleado y barbería ajena.

#### Avance de Codex (29 dic 2026)

- La ficha y el cobro comparten la consulta de visitas, el conteo de sellos y el cálculo del cumpleaños en Bogotá. Sin autorización o con el interruptor apagado se omite la lectura de cobros para promociones y se conservan las visitas y el historial de R1.
- El contrato incluye `stampsExpiryMode` y `rewardSummary` según el tipo. El resumen corto y la frase completa usan la misma función para el premio. La ficha muestra los vencimientos y las ventanas de cumpleaños. «Nueva cita» da prioridad al premio listo, luego al cumpleaños en curso y por último a los sellos.
- Pasaron `npx tsc --noEmit`, `npm run build` y `npm test` (620 pruebas en 48 suites en `avance_test`). El listado de TypeScript de la raíz no incluyó React ni TSX de la web. En `web/` pasaron `npm run typecheck` y `npm run build` con el aviso de tamaño de Vite.
- Se comprobaron los vencimientos, el canje y su anulación, los límites de la ventana de cumpleaños, la autorización, el interruptor, ambos roles y el aislamiento entre barberías. Con MSW se revisaron tres fichas y «Nueva cita» a 360 × 780 y 1280 × 800. Las ocho capturas de `.playwright-mcp/r2p7/` tienen 0 px de desbordamiento horizontal. Servidor de prueba cerrado.
- Corrección de revisión del 29 dic 2026. La ficha indica el año cuando difiere del actual en Bogotá para cada vencimiento, celebración y extremo de la ventana de cumpleaños. Se probaron ambos lados del cambio de año. Pasaron las 622 pruebas de 48 suites en `avance_test`, los tipos y las compilaciones de la raíz y la web. Se renovaron `avance-360.png` y `avance-1280.png` con 0 px de desbordamiento horizontal y se cerró el servidor de prueba.
- Revisada por Claude: repitió las comprobaciones en su propia base (622 de 622 pruebas) y revisó las capturas. En la revisión pidió mostrar el año en las fechas que no son del año en curso. Sin migración.

### 8. Resultados por promoción
- API (dueño): `GET …/promotions/results?desde&hasta` calculado desde `appointment_charges`: por promoción, cuántas veces se usó, cuánto se descontó, cuánto se cobró en esas citas y cuántos clientes nuevos llegaron con ella (su primera cita cobrada usó la promoción).
- Panel: en la lista de promociones, una línea por promoción («12 usos · $84.000 descontados · $216.000 cobrados») y un selector de periodo (este mes, mes pasado, 90 días). Con los componentes de `ui.tsx`.
- Los cobros anulados no cuentan. Las cifras salen de la foto del cobro, así que editar la promoción no las cambia.
- **Pruebas:** sumas por periodo, cobro anulado, promoción sin usos, barbería ajena, empleado sin acceso.

#### Detalle (29 dic 2026)

Sin migración: `appointment_charges` ya guarda el descuento, el total y la promoción, y tiene el índice `(shop_id, charged_at)`. Anular un cobro borra su fila, así que los anulados no cuentan.

- **API.** `GET …/promotions/results?from=AAAA-MM-DD&to=AAAA-MM-DD`, solo dueño (`ownerOnly`). El empleado recibe 403.
  - Los parámetros siguen el estilo de `AgendaQuery`: los dos días incluidos, `to >= from`, máximo 92 días. Si no, 400.
  - Los días son de Bogotá: cuentan los cobros con `charged_at` desde las 00:00 de `from` hasta antes de las 00:00 del día siguiente a `to`.
  - Respuesta: `{ from, to, results: [{ promotionId, uses, discountCOP, totalCOP, newClients }] }`. Solo vienen las promociones con al menos un uso; el panel muestra las demás en cero.
  - `uses` cuenta los cobros con esa promoción. `discountCOP` y `totalCOP` suman lo guardado en el cobro, así que editar la promoción no cambia las cifras.
  - `newClients` cuenta los clientes cuyo **primer cobro de siempre** usó esa promoción y cayó en el periodo. Los cobros de clientes de paso (sin ficha) cuentan en usos y montos, pero no como clientes nuevos.
  - Una sola consulta con `withShop` (RLS), agrupada por promoción. Va en `promotions.service.ts`.
- **Contrato.** `PromotionResultsQuery` y `PromotionResultsResponse` en `contract.ts`.
- **Panel.** En `PromotionsPage.tsx`, solo para el dueño y si hay promociones:
  - Un `Segmented` de `ui.tsx` con «Este mes», «Mes pasado» y «Últimos 90 días». Viene elegido «Este mes». Las fechas se calculan en Bogotá.
  - En cada promoción, una línea: «12 usos · $84.000 descontados · $216.000 cobrados», y «· 3 clientes nuevos» si hay. Con un uso, «1 uso». Sin usos: «Sin usos en este periodo».
  - Mientras carga, un `Skeleton` en la línea. Si falla, un aviso breve sin bloquear la lista.
  - Los textos y las fechas del periodo se arman en un `.ts` sin React, con pruebas en la raíz.
  - Cobrar o anular invalida los resultados.
- **Simulaciones.** MSW calcula los resultados con los cobros simulados y los canjes que ya guarda `mocks/promotions.ts`, y devuelve 403 si la sesión simulada es de empleado (si existe ese modo).
- **Pruebas:**
  - sumas dentro del periodo y en los bordes de medianoche de Bogotá;
  - cobro anulado;
  - promoción sin usos;
  - cliente nuevo frente a cliente que ya tenía cobros, y cliente de paso;
  - editar la promoción no cambia las cifras;
  - rango inválido o mayor a 92 días (400);
  - empleado (403);
  - otra barbería: no ve resultados ajenos.

#### Avance de Codex (29 dic 2026)

- El dueño puede consultar hasta 92 días incluidos en Bogotá. Una consulta agrupada por promoción suma los importes guardados y busca cobros anteriores de la ficha en toda la barbería, incluso sin descuento. Si dos cobros tienen la misma hora exacta, desempata el id de cita. Anular el primer cobro permite que el siguiente cuente como primera visita.
- El panel muestra el mes hasta hoy, el mes anterior completo o los últimos 90 días incluido hoy. Cobrar y anular invalidan los resultados de esa barbería. MSW usa los cobros y canjes de ejemplo y los que se hagan en la sesión.
- Pasaron `npx tsc --noEmit` y `npm run build` en la raíz. Los 725 archivos de TypeScript no incluyen React ni TSX de la web. En `web/` pasaron `npm run typecheck` y `npm run build` con el aviso de tamaño de Vite.
- En `resultados_test` se probaron los límites de medianoche y del rango, los importes tras editar y anular, las fichas nuevas y recurrentes, los clientes de paso, el 403 del empleado y el aislamiento entre barberías. La primera ejecución de `npm test` tuvo un tiempo de espera en `whatsapp.shops.test.ts` (625 de 626). Al repetir sin cambiar el límite pasaron las 626 pruebas de 49 suites.
- Se revisaron seis capturas de MSW en `.playwright-mcp/r2p8/` a 360 × 780 y 1280 × 800 con 0 px de desbordamiento horizontal. «Corte especial» pasó de dos usos este mes a tres en 90 días. «Martes de barba» quedó sin usos. Servidor cerrado.
- Revisada por Claude: repitió las comprobaciones en su propia base (626 de 626 pruebas) y revisó las capturas. Sin cambios en la revisión. Sin migración.

### 9. Precio con descuento en la web de reservas
- Al elegir servicio, barbero y hora, la web muestra la mejor promoción **de calendario** que aplica: «Martes de barba · $20.000 ~~$25.000~~». Las personales nunca se muestran ni se calculan en la web, porque ahí no sabemos quién es el cliente hasta el final.
- `db/25-booking-promotion.sql`: la cita guarda la promoción que se le mostró (`appointments.offered_promotion_id` y su frase), aditiva.
- Al cobrar, esa promoción se sugiere aunque después la hayan pausado o se haya acabado su cupo: lo prometido se respeta. Si al cobrar aplica una mejor (por ejemplo, la de sellos), se sugiere la mejor, sin sumarlas (D4). Si quien cobra la quita, queda registrado.
- El horario disponible se pide igual que hoy; el precio con descuento llega en la misma respuesta de horas (un campo opcional por hora) para no hacer más llamadas.
- Respeta el interruptor: apagado, la web se ve como hoy. WhatsApp sigue sin mostrar promociones.
- Simulaciones en `web/src/mocks/` y capturas en todos los temas (`web/DESIGN.md` manda).
- **Pruebas:** hora con y sin promoción, promoción solo para un barbero, anticipación, promoción pausada entre reservar y cobrar, interruptor apagado.

#### Detalle (29 dic 2026)

La web de reservas solo reserva con el enlace de WhatsApp (`reservarConSesion`). El agente de WhatsApp, el MCP y el panel llaman a `listarHorarios` directamente, así que no cambian.

- **Migración `db/25-booking-promotion.sql`, aditiva.** En `appointments`:
  - `offered_promotion_id UUID`, `offered_promotion_summary TEXT` y `offered_discount_cop INT`, los tres nulos o los tres llenos;
  - `offered_discount_cop` entre 1 y `price_cop`;
  - una llave `(shop_id, offered_promotion_id)` hacia `promotions`.
  - Los permisos ya están sobre toda la tabla (`db/05` y `db/18`). Se prueba en Postgres local con datos y, con permiso, se aplica en Neon `develop` antes del merge.
- **Horarios (solo `GET /slots` público).** `SlotsResponse` suma un campo opcional `offers: [{ start, name, discountCOP, totalCOP }]`, solo para horas con promoción. `slots` no cambia.
  - Una función nueva arma las ofertas: carga una vez las promociones activas de calendario y sus usos, y llama al motor por cada hora con `ficha = null` y `createdAt = ahora`, para medir la anticipación.
  - El tope por cliente no se revisa aquí, porque todavía no se sabe quién es el cliente; se revisa al reservar.
  - Con el interruptor apagado, sin `offers`.
- **Reserva por la web.** Dentro de la transacción de `reservarConSesion`, después de crear la cita:
  - se recalcula la mejor promoción de calendario con el cliente de la sesión, ya con su tope por cliente;
  - si aplica, se guardan en la cita el id, la frase y el descuento;
  - el servidor nunca recibe el precio ni la promoción desde la web.
  - `AppointmentResponse` suma `offer: { name, discountCOP, totalCOP } | null`. Si el resultado cambió desde que se vio la hora, la confirmación muestra lo que quedó guardado.
  - El mensaje de confirmación por WhatsApp no cambia.
- **Al cobrar.** `calcularPromociones` incluye la promoción guardada en la cita como una alternativa más:
  - con el descuento guardado, aunque la promoción se haya pausado, apagado, editado o se haya acabado su cupo, y aunque se haya apagado el interruptor;
  - con el motivo «Se le mostró al reservar.»;
  - si el motor la calcula hoy con un descuento mayor, se usa el mayor;
  - sigue la regla de no sumar (D4): se sugiere la de mayor descuento;
  - `promocionParaCobrar` la acepta y guarda la frase de la cita.
  - **Si quien cobra la quita**, queda registrado: el cobro guarda la promoción usada (o ninguna) y la cita la que se mostró. El detalle de la cita cobrada lo dice: «Al reservar se le mostró Martes de barba · $5.000.».
  - `PanelAppointment` suma `offered: { summary, discountCOP } | null`.
- **Web de reservas** (`web/DESIGN.md` manda, solo tokens del tema):
  - en el paso de la hora, las horas con promoción llevan una marca discreta;
  - al elegir una, se ve «Martes de barba · $20.000» con el precio normal tachado;
  - el resumen y la confirmación muestran el precio con descuento.
  - Sin promociones o con el interruptor apagado, la web se ve como hoy.
- **Simulaciones.** MSW devuelve `offers` en los horarios, `offer` al reservar y `offered` en la agenda.
- **Pruebas:**
  - hora con y sin promoción;
  - promoción solo para un barbero o solo un día;
  - anticipación;
  - tope por cliente revisado al reservar;
  - interruptor apagado;
  - promoción pausada, editada o con el cupo agotado entre reservar y cobrar, que se respeta;
  - mejor promoción al cobrar (sellos), sin sumar;
  - cobro sin la promoción mostrada;
  - WhatsApp y el panel no guardan oferta;
  - personales nunca en `offers`;
  - otra barbería.

#### Avance de Codex (29 dic 2026)

- Solo los horarios públicos incluyen la mejor oferta de calendario por hora libre. Al reservar se comprueba el tope individual con la ficha enlazada por teléfono y se guarda la oferta en la misma transacción. La confirmación usa lo que devolvió la reserva. El mensaje de WhatsApp sigue igual.
- Al cobrar se conserva el descuento ofrecido incluso si la promoción cambió, se agotó o se apagó. Si hay una opción mejor se sugiere sin sumar. Con una oferta guardada, `charge.usedOfferedPromotion` compara los identificadores para distinguir el cobro con esa promoción, con otra o sin descuento. El detalle avisa en los dos últimos casos.
- En `precio_test` se aplicó la migración 25 sobre la 24 con una cita existente. La fila se conservó con los tres valores nulos. Se probaron los límites, combinaciones inválidas, aislamiento entre barberías, anticipación, topes y cobros. Pasaron `npm test` (637 pruebas en 51 suites), `npx tsc --noEmit` y `npm run build`. El listado de TypeScript de la raíz no incluyó React ni TSX de la web. En `web/` pasaron `npm run typecheck` y `npm run build` con el aviso de tamaño de Vite.
- MSW arranca con promociones de mañana activadas. Se comprobó también el interruptor apagado y la confirmación cuando se apaga entre resumen y reserva. Se revisaron 13 capturas en `.playwright-mcp/r2p9/` a 360 × 780 y 1280 × 800, incluidos los cinco temas en móvil, con 0 px de desbordamiento horizontal. Servidor cerrado.
- Pendientes la revisión de Claude y, con permiso, la aplicación y registro de la migración 25 en Neon `develop`.

### 10. Reglas que elige el dueño en cada promoción
El dueño decide cómo ofrece sus promociones. El motor ya acepta estas cinco opciones con un valor por defecto (parte 5). Esta parte las guarda y las muestra en el panel.

| Opción | Por defecto | Alternativa | Aplica a |
|---|---|---|---|
| Cuándo se da el premio de sellos | En la visita siguiente a la N | En la visita N | Al completar visitas |
| La visita del canje suma sello | No | Sí, empieza la tarjeta nueva | Al completar visitas |
| Cómo vencen los sellos | Cada sello por separado | Toda la tarjeta, a los N meses del primero | Al completar visitas con vencimiento |
| Cliente de paso con tope por cliente | Puede usarla | No puede | Promociones de calendario con tope por cliente |
| Redondeo del porcentaje | Al peso | Hacia abajo, a $100 o $1.000 | Premio en porcentaje |

- `db/24-promotion-options.sql`, aditiva: cinco columnas en `promotions` con `DEFAULT` igual al comportamiento actual, más `CHECK` de valores y de coherencia. Las promociones existentes no cambian.
- `PromotionBody` suma los cinco campos con valor por defecto, para que los clientes actuales sigan funcionando. Valida que cada opción vaya con su condición y su premio, como hoy con los sellos.
- `promotionSummary` agrega lo que no es por defecto, sin tecnicismos («… el premio llega en la 6.ª visita»).
- Panel: en la hoja, un bloque «Más reglas», cerrado, que solo muestra las opciones que aplican a la condición y el premio elegidos. Con los componentes de `ui.tsx`.
- Fuera de esta parte: sumar descuentos (D4) y las reglas que protegen la ley y las cuentas, que no son configurables: autorización para las personales, solo cuentan citas cobradas, el total nunca baja de cero y un cobro hecho no cambia.
- **Pruebas:** valores por defecto en promociones existentes, cada opción guardada y leída, combinaciones inválidas, frase de resumen, motor con las opciones leídas de la base, hoja en móvil y escritorio.

#### Qué cambió

Hecha por Codex y revisada por Claude. Migración 24 aplicada en Neon `develop` el 29 dic 2026, con respaldo `develop-respaldo-antes-24`.

- La migración 24 y el contrato validan las cinco reglas. La API las guarda, las devuelve y las pasa al motor al consultar una cita. Los clientes que omiten las opciones conservan el comportamiento anterior. El resumen solo menciona las reglas que cambian.
- La hoja muestra «Más reglas» cerrado cuando hay opciones disponibles. Al cambiar la condición, el premio, el vencimiento o el tope individual, el formulario restablece solo las reglas que dejan de aplicar. La lista indica «Con ficha» si la promoción de calendario excluye clientes de paso. Las simulaciones incluyen ejemplos de las cinco reglas.

#### Comprobado

- En PostgreSQL local con las migraciones 01 a 23 y dos promociones ficticias, se aplicó solo la 24. Ambas conservaron todos sus datos y recibieron los cinco valores predeterminados. Se verificaron los 15 permisos por rol de lectura, inserción y actualización en las cinco columnas para `app_user` y `api_user`.
- Pasaron `npx tsc --noEmit`, `npm run build` y `npm test` (601 pruebas en 45 suites en `reglas_test`). El listado de 717 archivos de TypeScript de la raíz no incluye React ni TSX de la web. En `web/` pasaron `npm run typecheck` y `npm run build` con el aviso de tamaño de Vite.
- En Chromium con MSW se comprobó el guardado tras cambiar las reglas, la apertura con Enter, el foco visible y el giro del icono. Las 12 capturas de sellos, calendario con tope y porcentaje en `.playwright-mcp/r2p10/`, con el bloque abierto y cerrado a 360 × 780 y 1280 × 800, tuvieron 0 px de desbordamiento horizontal.

## Migraciones
1. `db/22-charges.sql`, `db/23-promotions.sql`, `db/24-promotion-options.sql` y `db/25-booking-promotion.sql`: nuevas y aditivas. Probar en Postgres local con datos.
2. Con permiso del dueño: respaldo de Neon `develop`, aplicar, anotar en `schema_migrations` y verificar conteos, **antes** del merge de cada parte.
3. No se toca `production`.

## En cada parte
- Rama nueva desde `develop` actualizado; commit y push solo con permiso; PR hacia `develop` con enlace, título y descripción. El merge lo hace el dueño.
- `npx tsc --noEmit`, `npm test` y `npm run build`; si toca `web/`, también `npm run typecheck` y `npm run build` allí, y capturas a 360 y 1280 px.
- Actualizar `BITACORA.md`, `ESTUDIO.md` y `PLAN-SAAS.md`, y anotar aquí qué cambió y qué falta.

## Decisiones (aprobadas el 28 dic 2026)
- **D1. Visitas anteriores a «Cobrar».** Propuesta: solo cuentan como visitas (y sellos) las citas cobradas. Las citas pasadas sin cobro quedan en el historial pero no suman sellos, porque no se sabe si el servicio se hizo. Alternativa: contarlas una vez al activar.
- **D2. Máximo de usos.** Propuesta: dos campos opcionales, «por cliente» y «en total».
- **D3. Quién cobra y quién anula.** Propuesta: cobran dueño y empleado (como las fichas de R1); anular un cobro, solo el dueño.
- **D4. Sumar descuentos.** Propuesta: en esta versión nunca se suman (se sugiere el mayor). El ajuste para permitirlo queda para después.
- **D5. Lo que ve el cliente.** Propuesta: en la web de reservas, el precio con descuento de las promociones de calendario (parte 9), y lo mostrado se respeta al cobrar. Las personales, nada (la tarjeta para el cliente es R4). En WhatsApp, nada.
- **D6. Combos.** Propuesta: una promoción sobre «Barba» no aplica al combo «Corte + barba» salvo que el dueño también lo elija.
- **D7. Autorización.** Propuesta: las promociones que dependen de la persona solo para fichas con autorización (ver arriba).

## Fuera de R2
Descuento puntual (R3), tarjeta para el cliente (R4), calificación (R5), factura (R6), 2x1 y otras formas de promoción, promociones en WhatsApp y avisos automáticos (necesitan plantillas de Meta), sumar descuentos.

### Más adelante (requisitos aparte, en este orden)
Salieron de comparar con lo que hacen otras barberías. Cada uno necesita su propio plan.
1. **Tiqueteras:** el cliente paga N cortes por adelantado y se le van descontando.
2. **Código promocional y referidos:** «trae a un amigo» y códigos para redes sociales.
3. **Citas con varios servicios:** agregar barba o cejas a un corte en la misma cita (hoy cada cita tiene un solo servicio).
4. **Membresías:** cuota mensual con cortes incluidos; necesitan pagos en línea.

No se planean por ahora: venta de productos, paquetes para grupos (novios, eventos).
