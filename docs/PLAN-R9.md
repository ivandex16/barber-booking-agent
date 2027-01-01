# Plan R9: rediseño del panel (Avisos, Equipo y Promociones)

Estado: **aprobado** (30 dic 2026), con D1 a D6 tal como están abajo. Referencia: proyecto de Stitch «Filo Barber Club Admin», 11 pantallas en celular y computador (22 diseños).

## Idea central

Llevar al panel el diseño nuevo de Stitch **sin cambiar lo que hace el panel**. Todo es de la web (`web/`): no hay migraciones ni cambios en la API. Se usan los componentes de `ui.tsx` y los tokens de `themes.css`, y debe verse bien en los cinco temas. Los colores de Stitch (tema oro) solo sirven de guía.

## Qué cambia en cada pantalla

### Avisos (campana y lista)

Ya funciona desde R8. El diseño nuevo cambia el aspecto:

- Cada aviso tiene un **título corto** según su tipo («Cobro anulado», «Descuento puntual», «Ausencia registrada», «Cliente no vino», «Promoción activada»…) y debajo el texto que ya existe. El título sale del tipo de aviso, sin cambiar la API.
- Los no leídos van en tarjeta con borde de color a la izquierda y un punto; los leídos, en tarjeta plana.
- Encabezado con contador («3 nuevos») y una línea «Más recientes arriba» junto a «Marcar todo como leído».
- Vacío con icono `BellOff` y la frase «Cuando tu equipo registre novedades, aparecerán aquí.».
- En computador ya se abre como panel lateral de 460 px, como en Stitch.

#### Avance de Codex

- Implementé las tarjetas con los diez títulos, el contador, el estado vacío y los avisos flotantes en el mismo `Toaster`. Los identificadores vistos se conservan en memoria por cuenta y barbería. La primera carga es silenciosa.
- Contraste del número sobre `danger` con `--on-danger: var(--bg)` en cada tema. Mafia 5,98:1, oro 7,05:1, menta 6,42:1, eléctrico 6,29:1 y clásico 4,71:1.
- Simulaciones con cuentas de `@example.invalid`. Usar `dueno` para la lista con 3 sin leer, `vacia` para el estado vacío, `muchos` para 9+ y `nuevo` o `varios` para recibir uno o cinco avisos en la segunda consulta.
- Guardé 24 capturas en `.playwright-mcp/r9p1/` a 360 y 1280 px en oro y clásico. El panel fija oro, así que apliqué clásico en el navegador de prueba. Comprobé la apertura de la agenda y de la lista, marcar todo como leído, la pausa con foco y mouse, el cierre automático, el movimiento reducido y que los avisos no se repitan al cerrar la lista. A 360 × 480 px verifiqué que los dos grupos de mensajes no se superponen.
- Pasaron TypeScript en la raíz (sin TSX de la web ni React en `--listFiles`), `typecheck` y `build` en la web. Vite advierte que el paquete principal supera 500 kB. En la primera ejecución local fallaron tres pruebas de otras áreas. Pasaron al repetir sus suites junto con la de avisos (40/40) y al repetir todo en `r9_avisos_test` (775/775, 56 suites).
- Pendiente la revisión de Claude. Sin cambios en la API ni en Neon.

**Revisión de Claude · 31 dic 2026.** Aprobada sin correcciones. Incluye las tarjetas flotantes de avisos nuevos, que el dueño pidió al aprobar la parte. 775 pruebas en 56 suites en una sola corrida en `revision_r9p1_test`; tipos y compilación de la raíz y de `web/`, CRLF y `git diff --check` limpios; capturas revisadas a 360 y 1280 px en oro y clásico. Dos detalles menores aceptados (en la bitácora). Sin migración.

**Ajuste pedido por el dueño · 31 dic 2026.** Las tarjetas flotantes pasan abajo a la derecha en computador y arriba en celular, en una sola columna con los demás mensajes; como mucho 2 por tanda (el más nuevo y «Y N avisos más»), y duran 6 s. Rama `fix/avisos-derecha`, hecha por Codex. Revisión de Claude: aprobada sin correcciones, 775 pruebas en 56 suites en `revision_avisos_der_test` y capturas revisadas a 360 y 1280 px.

#### Avance de Codex · Campana junto al título

- En computador la campana de 44 px va antes de las acciones en la fila del título, como en Equipo de Stitch. El contexto de `PanelFrame` comparte el contador y la apertura de la misma hoja con `PageHeader`, Agenda y las fichas de barbero y cliente. Promociones apagadas también usa `PageHeader`. Ajustes recuperó `lg:top-8`.
- En celular la campana de 36 px sigue en la barra fija. Comprobé una sola campana visible, el «9+» con la cifra exacta en la etiqueta accesible, la apertura desde Equipo en ambos tamaños y la ausencia de campana en Mis citas.
- Reemplacé las capturas anteriores por 14 en `.playwright-mcp/campana/` con simulaciones en oro y clásico a 360 × 800 y 1280 × 800. Apliqué clásico solo en el navegador de prueba porque el panel fija oro.
- Pasaron TypeScript en la raíz (sin TSX de la web ni React en `--listFiles`), `typecheck` y `build` en la web. Vite advierte que el paquete principal supera 500 kB. Por indicación del coordinador no repetí `npm test` para este ajuste de la web. Queda la revisión de Claude.

**Revisión de Claude · 31 dic 2026 (campana).** Aprobada. El dueño eligió el diseño de Stitch Equipo en lugar del de Avisos: en computador la campana va en la fila del título y no hay barra arriba. Claude encontró en el navegador que en Agenda, a 1280 px, «Nueva cita» se bajaba a otra línea, y Codex lo corrigió. Tipos y compilación de la raíz y de `web/`, CRLF y `git diff --check` limpios; capturas revisadas. Sin migración.

### Equipo

- **Lista más compacta:** una fila por persona. El dueño sin acciones. Administradores con etiquetas de los grupos de permisos que tienen («Agenda y caja», «Clientes», «Configuración (parcial)») y un menú «…» con «Cambiar permisos» y «Quitar acceso». Barberos con su foto y «Ficha: nombre».
- **Invitaciones pendientes** en la misma lista: «Pendiente · vence el 02/01/2027» y «Revocar».
- **Aviso nuevo arriba:** «2 barberos sin acceso · Invitar». Se calcula en la web con las fichas activas que no tienen cuenta ni invitación. «Invitar» abre «Agregar persona» con Barbero ya elegido.
- **Agregar persona:** el rol va primero (dos botones: Administrador / Barbero), luego nombre y correo con su etiqueta visible.
  - Administrador: «Permisos recomendados» cerrados, con un botón «Personalizar» que abre la lista. Se siguen usando los `Toggle` de hoy.
  - Barbero: selector de ficha (solo las libres, como hoy) y la nota «El barbero solo verá su propia agenda y podrá avisar si un cliente no vino.».
- **Enlace creado:** tarjeta con «Invitación para Laura Martínez · Administrador · Vence en 48 horas» y un recuadro de aviso con «Este enlace solo se muestra una vez. Cópialo o envíalo ahora antes de cerrar.». Botones Copiar y Enviar por WhatsApp como hoy.
- Se conserva la línea «Verificación en dos pasos», que Stitch no muestra.

**Agregado por el dueño · 31 dic 2026.** En el celular, el botón principal de cada página (por ejemplo, «Agregar persona» o «Nueva cita») pasa a un botón flotante redondo, abajo a la derecha y encima de las pestañas, para no tener que volver arriba en listas largas. Se hace junto con Equipo, con un solo componente en `ui.tsx`. En computador no cambia.

#### Avance de Codex

- Reuní cuentas e invitaciones en una tarjeta, con foto, permisos por grupo, tope, verificación y acciones por persona. El aviso y el selector usan la misma función de fichas libres. El rol se elige primero y el administrador puede personalizar permisos. «Faltó hoy» se agrupa con Agenda y caja solo en la web.
- Añadí el botón flotante en Equipo, Agenda, Inicio (también tiene «Nueva cita»), Clientes, Barberos, Servicios y Promociones. Conservé los botones de escritorio y los permisos. Los controles de promoción incluyen el nombre.
- Pasaron 779 pruebas en 56 suites en `r9_equipo_test`, los tipos y las compilaciones de raíz y web. La raíz no incluye React ni TSX de la web. Vite advierte que el paquete principal supera 500 kB. Tras la revisión, extraje `freeBarbers` a `web/src/panel/teamRules.ts` y añadí a `Fab` el foco visible de `Button`. Pasaron los cinco casos de `tests/team-rules.test.ts` (ficha inactiva, con cuenta, con invitación, libre y cuentas sin ficha). Queda repetir la suite completa a cargo de Claude.
- Con Playwright comprobé el recuento al invitar y revocar (2, 1, 0 y 1), el grupo de «Faltó hoy», el botón de 56 px, el espacio al final y la ausencia del botón sin permisos en Barberos, Servicios y Promociones. Guardé 42 capturas a 360 y 1280 px en `.playwright-mcp/r9p2/`, con una URL de ejemplo en lugar del enlace generado.
- No encontré pantallas de Equipo en `design/stitch/`. El panel fija oro. Al forzar clásico en el navegador, la regla global `.panel` de `index.css` mantiene oscuro el texto sobre el acento rojo y reduce el contraste. Queda para revisión de Claude, fuera de los archivos asignados.

**Revisión de Claude · 31 dic 2026.** Aprobada con dos correcciones que hizo Codex: la regla de fichas libres pasó a `teamRules.ts` con 5 pruebas, y el botón flotante tiene foco visible con teclado. 783 de 784 pruebas en 57 suites en `revision_r9p2_test` (promociones falló por tiempo y pasó sola); tipos y compilación de la raíz y de `web/`, CRLF y `git diff --check` limpios; revisión propia en el navegador a 360 y 1280 px. El aviso de contraste en clásico no aplica porque el panel siempre usa oro. Sin migración.

### Promociones: lista y plantillas

- **Sin pestañas por estado.** Todas las promociones en una sola lista, cada una con su etiqueta de estado (Activa en verde, Pausada en gris, Apagada).
- Cada tarjeta: nombre, estado, resumen, «N usos este mes», un **interruptor** y un menú «…».
- Arriba, una tarjeta de **resumen del periodo** con un selector («Este mes», «Mes pasado», «Últimos 90 días») y el total: «42 usos · $630.000». El total se suma en la web con los resultados que ya llegan.
- «Descuentos puntuales» en su propia tarjeta: «Este mes en caja», total, cantidad y una línea por persona.
- **Plantillas:** de 3 pasan a 6. Todas usan condiciones que ya existen en el contrato:
  - Sellos (`visits`), Cumpleaños (`birthday`) y En blanco: ya están.
  - Primera visita (`first_visit`): «Bienvenida a clientes nuevos».
  - Te extrañamos (`win_back`, 45 días): «Si lleva 45 o más días sin venir».
  - Horas flojas (`always` con días y horario): «Horarios de baja demanda».

#### Avance de Codex

- Lista única con interruptor, menú compartido con teclado, confirmación de apagado y grupo plegable. Al pausar o activar se conserva el puesto de la tarjeta. El resumen suma las promociones del periodo y los descuentos puntuales se muestran aparte.
- Seis plantillas, simulaciones y pruebas de las reglas nuevas y del total. Por indicación del coordinador, Sellos conserva `stampsRewardOn: "next"` y dice «Con 6 sellos, la siguiente visita sale al 50 %». No cambié la hoja de edición, la API ni la base de la aplicación.
- Guardé 24 capturas en `.playwright-mcp/r9p3/` a 360 y 1280 px en oro y clásico. El panel fija oro, así que apliqué clásico en el navegador de prueba. Comprobé con Playwright posición y tamaño al pausar, reactivación, movimiento reducido, flechas, Escape, foco, clic afuera, cambio de periodo y enlaces a apagadas con y sin permiso de edición.
- Pasaron los tipos y la compilación de raíz y web. La raíz no incluye TSX de la web ni React. Vite advierte que el paquete principal supera 500 kB. Hubo fallos por tiempo en WhatsApp y promociones en las primeras corridas. Pasaron las cuatro suites al repetirlas (70/70) y luego toda la suite en `r9_promos_test` (779/779 en 56 suites). Queda la revisión de Claude.

**Revisión de Claude · 31 dic 2026.** Aprobada sin correcciones. 779 pruebas en 56 suites en una sola corrida en `revision_r9p3_test`; tipos y compilación de la raíz y de `web/`, CRLF y `git diff --check` limpios; capturas revisadas a 360 y 1280 px en oro y clásico, y prueba propia en el navegador de pausar, reactivar y apagar. Un detalle menor queda para la parte 4: el interruptor debe llevar el nombre de la promoción en su etiqueta. Sin migración.

#### Avance de Codex · Promociones como Stitch

- En `fix/promociones-stitch` ajusté las filas, las seis plantillas, el resumen y los descuentos puntuales. El panel comparte el menú de 36/40 px y el interruptor verde o gris de 44 × 24 px. La tarjeta resume el premio y la condición. Editar conserva la regla completa. Del contrato solo exporté dos formateadores. Sin cambios de API ni migraciones.
- Pasaron 787 pruebas en 58 suites con `promos_stitch_test`, TypeScript en la raíz (sin React ni TSX de la web en `--listFiles`), la compilación de raíz, los tipos y la compilación de web. Vite conserva el aviso de 500 kB. Con Playwright comprobé los tres periodos, la posición al pausar, cancelar el apagado, apagar y reactivar con movimiento reducido en móvil y normal en escritorio.
- Comparé 25 capturas en oro de `.playwright-mcp/promos-stitch/` con la referencia HTML de Stitch. Usé 360 × 800 y 1280 × 800 en vez de los anchos de referencia de 390 y 1440. La simulación vacía se abre con `vacia@example.invalid`. Norte permite comprobar la vista sin gestión.

| Capturas | Diferencias respecto a Stitch |
| --- | --- |
| Lista, menú y pausada | Una columna, sin icono en móvil. Se conservan la campana, el botón flotante, el subtítulo en móvil y las opciones originales del periodo. Por decisión del dueño se añaden cobrados y clientes nuevos. A 360 px el detalle puede ocupar dos líneas. El aviso de pausa es temporal. |
| Apagadas y puntuales | El grupo plegable muestra Reactivar. El periodo y el recuento son breves también en escritorio. La API no da roles para las personas. |
| Vacía y hoja Nueva promoción | Las frases describen las reglas aprobadas. No se anuncian los tres pasos hasta la parte 4. La hoja conserva una columna en ambos tamaños. En móvil se desplaza la lista para ver las últimas plantillas. |
| Sin gestión, con y sin promociones | La referencia muestra al dueño. En Norte se ocultan controles de gestión, resultados y plantillas según permisos. El aviso vacío no invita a crear. |
| Equipo, Ajustes, Servicios y Barberos a 360 px | La referencia solo especifica el interruptor. Revisé ambos estados y el deshabilitado, incluidos Horario, Datos, servicios y Ausencias. En Ajustes el servidor local de WhatsApp no respondió, sin impedir revisar el interruptor. Horario desborda hasta 398 px por la fila de horas, también al volver a 40 px el ancho del interruptor en el navegador. Queda fuera de este cambio. **Arreglado el 31 dic 2026** en `fix/horario-barbero-movil`. |

- Ajuste tras la revisión de Claude. Con permiso de gestión, «Nueva promoción» también aparece en el encabezado de la lista vacía en escritorio. Los importes y el número de clientes nuevos permanecen junto a la palabra que los acompaña.

**Revisión de Claude · 31 dic 2026 (Promociones como Stitch).** Aprobada con dos correcciones que hizo Codex: «Nueva promoción» vuelve al título con la lista vacía, como en Stitch, y las cifras no se separan de su palabra en el celular. 787 pruebas en 58 suites en una sola corrida en `revision_promos_test`; tipos y compilación de la raíz y de `web/`, CRLF y `git diff --check` limpios. Claude comparó las capturas con las pantallas de Stitch de lista y plantillas, en celular y computador. Diferencia aceptada: las tarjetas conservan el radio de 20 px de todo el panel (Stitch usa 12 px). Sin migración.

### Crear promoción en 3 pasos

Hoy es un formulario largo en una hoja. Stitch lo parte en tres pantallas con barra de progreso, «Paso N de 3», volver y un botón fijo abajo («Continuar» / «Guardar promoción»):

1. **¿Cuándo aplica?** Nombre y la condición en tarjetas. Si es por visitas, ahí mismo: «Qué servicios dan sello», vencimiento y «Más reglas» (cuándo se entrega el premio, cómo vencen los sellos, si la visita con premio pone sello).
2. **¿Qué gana el cliente?** Tipo de premio, valores rápidos (10, 20, 50 %), «En qué servicios se usa el premio», barberos y una vista previa «Así se verá: $25.000 → $12.500» con el precio de un servicio real.
3. **Límites** (todo opcional): fechas, días, horario, usos por cliente y en total.

La lógica de `promotionForm.ts` (validación con el contrato, `patchForm`, `changeCondition`) no cambia: solo se reparte en pasos. Al pasar de paso se validan los campos de ese paso; al guardar, todo.

**Correcciones sobre Stitch** (el diseño tiene cosas que no existen o que ya cambiamos):

- «Cuentan visitas sin cita» no existe. No se agrega. La regla real de clientes de paso (`walkInWithClientCap`) va en el paso 3, solo cuando aplica.
- El redondeo es «Al peso», «A $100» o «A $1.000», y solo con % de descuento: va en el paso 2, no en las reglas de sellos.
- Los textos de servicios usan los que se aprobaron en el PR #119.
- Las fechas y horas usan los selectores que ya tiene el panel, no texto libre.

**Acomodo (de las 6 pantallas de Stitch).** Es una página del panel, no una hoja: `/panel/$slug/promociones/nueva` y `…/$id/editar`, con el paso en la dirección para que «atrás» funcione.

- **Computador:** columna centrada; arriba «Volver a…», «Nueva promoción · Paso N de 3», el título grande y, a la derecha, tres rayas de progreso. Abajo, sin fijar, «Cancelar» o «Atrás» a la izquierda y «Continuar» o «Guardar promoción» a la derecha.
- **Celular:** sin la barra ni las pestañas del panel. Arriba, flecha con «Paso N de 3» y las rayas. Abajo, un botón fijo a todo el ancho.
- **Paso 1:** nombre; 6 tarjetas de condición (2 columnas en computador, 1 en celular) con icono, título y descripción, y la cantidad dentro de la elegida («Cada [6] visitas»). Las reglas de sellos van debajo de la cuadrícula en computador y justo debajo de «Al completar visitas» en celular.
- **Paso 2:** 4 botones de tipo de premio, valores rápidos con «Otro» (también en celular, que Stitch no lo trae), redondeo si es %, servicios y barberos en dos tarjetas (una con dos filas en celular) y «Así se verá» con un precio real tachado y el precio final en verde.
- **Paso 3:** fechas, días (Lun…Dom en computador, L…D en celular), horario y máximos, todos marcados como opcionales, y la misma vista previa.

**Decisiones del dueño (31 dic 2026):**

- La opción elegida (tarjetas, tipo de premio, valores, Todos/Elegir, días) va en **dorado, como el resto del panel**, no con el borde blanco de Stitch.
- **Tocar un aviso de una promoción ya no abre el editor.** Lleva a la lista y resalta esa promoción un momento. Si está apagada, abre «Apagadas». El aviso solo informa; para editar está el menú «…». Va en esta parte porque toca los mismos archivos.

- Resuelto en la parte 2: el interruptor de cada tarjeta ya anuncia el nombre de la promoción.

#### Avance de Codex

- Reemplacé la hoja por las páginas de creación y edición con tres pasos, validación por paso y precio calculado con la misma función del motor. Los avisos resaltan la tarjeta sin abrir el editor. Sin migraciones ni cambios en la API.
- Comparé Sellos, En blanco y Editar en Chromium a 360 y 1280 px con el recorte de las seis pantallas de Stitch. Capturas en `.playwright-mcp/r9p4/`. Verifiqué el icono y la cantidad en los cinco temas, el historial al guardar, los errores y los avisos con y sin permiso de gestión. Se mantienen el dorado y los radios del panel, los textos aprobados y los controles reales de sellos, porcentaje y límites.
- Pasaron tipos y compilaciones de raíz y web, sin React ni TSX de la web en la raíz. Vite advierte que el paquete principal supera 500 kB. En `codex_r9p4_test` falló primero un caso de sellos del simulador de WhatsApp y al repetir pasaron las 794 pruebas de las 59 suites. Falta la revisión de Claude.

**Revisión de Claude · 31 dic 2026 (crear promoción en 3 pasos).** Aprobada sin correcciones. 794 pruebas en 59 suites en una sola corrida en `revision_r9p4_test`; tipos y compilación de la raíz y de `web/`, sin React en la raíz, CRLF y `git diff --check` limpios. Claude comparó las capturas de los 3 pasos (Sellos, En blanco y Editar) con las 6 pantallas de Stitch, en celular y computador, y probó en el navegador: errores al continuar, la vista previa con precio real, guardar y volver atrás sin regresar al asistente, y el aviso que resalta una promoción apagada. Diferencias aceptadas: la opción elegida en dorado (decisión del dueño) y los radios del panel. Sin migración.

### Después de la parte 4: el nombre sigue a la condición

Aprobada por el dueño el 31 dic 2026. Al crear desde la plantilla Sellos y cambiar a Cumpleaños, la promoción se guardaba como «Sellos» aunque fuera de cumpleaños. Se sigue pudiendo cambiar de condición, pero al **crear**, si el nombre todavía es uno automático, cambia con ella: Sellos, Cumpleaños, Primera visita, Te extrañamos, Reserva anticipada o Descuento. «Horas flojas» también cuenta como automático. Un nombre propio se respeta, uno vacío sigue vacío y al **editar** nunca se cambia. Sin migración.

**Revisión de Claude · 31 dic 2026 (nombre automático).** Aprobada sin correcciones. Hecha por Codex en `promotionForm.ts` (`changeCondition` con `rename`) y `PromotionFields.tsx` (solo al crear), con 6 pruebas nuevas en `tests/promotion-form.test.ts`. En `revision_nombre_test` fallaron 6 pruebas de 4 suites (promociones, límite de intentos y dos de WhatsApp) mientras corría al mismo tiempo la suite de otra tarea; al repetirlas pasaron las 71, y en la corrida de Codex pasaron las 800 de 59 suites. Tipos y compilación de la raíz y de `web/`, sin React en la raíz, CRLF y `git diff --check` limpios. Claude probó en el navegador: Sellos → Cumpleaños → Siempre da «Cumpleaños» y «Descuento»; «Martes de barba» y un nombre vacío no cambian; al editar «Corte especial» el nombre se queda.

### Después de la parte 4: avisos nuevos y anteriores

Aprobada por el dueño el 31 dic 2026 (opción A2). Hoy la campana muestra todos los avisos de 30 días y solo se marcan leídos al tocarlos o con «Marcar todo como leído». Cambia así:

- Al abrir la campana se ven solo los avisos sin leer. Abajo, «Ver anteriores» muestra el historial (30 días, como hoy).
- Mientras la lista está abierta nada se mueve. **Al cerrarla, los avisos que se vieron quedan leídos**: el contador vuelve a cero y la próxima vez esos avisos están en «Ver anteriores».
- Tocar un aviso y «Marcar todo como leído» siguen igual.
- Sin migración: usa el «leído» que ya existe.

**Revisión de Claude · 31 dic 2026 (avisos nuevos y anteriores).** Aprobada con un ajuste. Hecha por Codex en su propia carpeta de trabajo, en paralelo con el arreglo del nombre: `notifications.ts` (`noticeSnapshot` e `idsToMarkOnClose`), `NoticeSheet.tsx` (foto al abrir, «Ver anteriores» y marcar al desmontar la hoja) y 3 pruebas nuevas en `tests/panel-notifications.test.ts`. 797 pruebas en 59 suites en una sola corrida en `revision_avisos_test`; tras traer `develop`, `tsc` y las suites de avisos y del formulario de promociones otra vez (42/42). Tipos y compilación de la raíz y de `web/`, sin React en la raíz, CRLF y `git diff --check` limpios. Claude revisó las capturas a 360 y 1280 px y probó en el navegador tocar un aviso que lleva a la Agenda: la campana queda en cero y al reabrir sale «No tienes avisos nuevos.» con «Ver anteriores». **Ajuste pedido por el dueño:** sin avisos nuevos ya no sale «Más recientes arriba». Sin migración.

### Después de la parte 4: eliminar promociones sin uso

Aprobada por el dueño el 31 dic 2026. Hoy una promoción solo se puede apagar. Se agrega «Eliminar» en el menú «…», solo para las que nunca se usaron, con confirmación. Las que ya se usaron conservan «Apagar», con una línea que explique por qué no se pueden borrar (sus usos quedan en los resultados). Toca la API y quizá los permisos de `api_user`: si hace falta migración, se pregunta antes.

**Revisión de Claude · 31 dic 2026 (eliminar promociones sin uso y avisos con nombre).** Aprobada con un ajuste. Hecha por Codex: migración `db/31-promotion-delete.sql` (permiso de borrar a `app_user` y `api_user`, tipo de aviso `promotion.deleted` y dos índices), `eliminarPromocion` con bloqueo de la fila y respuesta 409 si ya se usó, ruta `DELETE …/promotions/:id` con `promotions.manage` y auditoría `promotion.delete`, campo `used` en cada promoción, «Eliminar» en el menú «…» y los textos de los avisos con el nombre de quien hizo el cambio. 806 pruebas en 59 suites en `revision_eliminar_test`. Tipos y compilación de la raíz y de `web/`, sin React en la raíz, CRLF y `git diff --check` limpios. Claude revisó las capturas a 360 y 1280 px y probó en el navegador: borrar «Primera visita» (pausada, sin uso) la quita de la lista con «Promoción eliminada»; «Sellos» y «Corte especial» (usadas) no ofrecen «Eliminar»; el aviso «Ana eliminó la promoción Fin de año.» lleva a la lista sin resaltar nada. **Ajuste de la revisión, aprobado por el dueño:** dos índices parciales en la misma migración para que calcular «ya se usó» no recorra todas las citas y cobros. Migración 31 pendiente de aplicar en Neon `develop`.

## Lo que Stitch muestra y no se hace en R9

- **Selector de sede** («Sede Chapinero» con flecha): el panel ya cambia de barbería desde su propio menú. No se agrega uno nuevo.
- **Contador rojo** en la campana: ver D5.
- **Barra de pestañas del celular:** en cada diseño la cuarta pestaña es la pantalla que se está mostrando (Promociones en uno, Equipo en otro). Parece un detalle del mockup: ver D2.

## Reparto

| # | Parte | Rama | Migración | Agente | Depende de |
|---|---|---|---|---|---|
| 1 | Avisos | `feat/r9-avisos` | — | Codex | — |
| 2 | Equipo | `feat/r9-equipo` | — | Codex | — |
| 3 | Promociones: lista y plantillas | `feat/r9-promociones-lista` | — | Codex | — |
| 4 | Crear promoción en 3 pasos | `feat/r9-crear-promocion` | — | Codex | 3 |

Claude revisa cada parte con capturas en celular y computador, en al menos dos temas (uno oscuro y `clasico`). Las partes 1 a 3 no se tocan entre sí, pero van una a la vez para no pelear por el mismo árbol de trabajo.

## Decisiones (aprobadas por el dueño el 30 dic 2026, todas como se proponían)

- **D1. Interruptor de las promociones.** Hay tres estados (activa, pausada, apagada) y el interruptor tiene dos. Propuesta: el interruptor pasa de activa a pausada y al revés; «Editar» y «Apagar» van en el menú «…». Una apagada muestra «Reactivar» en lugar del interruptor.
- **D2. Pestañas del celular.** Propuesta: se quedan como hoy (Inicio, Agenda, Barberos, Más), y «Más» se marca cuando la pantalla abierta está dentro de «Más». Alternativa: cambiar la cuarta pestaña según el rol, pero entonces Clientes, Servicios, Ajustes y Equipo necesitan otro lugar.
- **D3. Pestañas por estado en Promociones.** Propuesta: quitarlas como en Stitch y ordenar activas, luego pausadas, luego apagadas. Si hay muchas apagadas, se agrupan al final bajo «Apagadas (N)» plegado.
- **D4. Etiqueta del tipo de promoción** («Según el cliente», «Con ficha», «Para todos»). Stitch no la muestra. Propuesta: dejarla en el resumen como texto pequeño y no como etiqueta, para que el estado sea lo único resaltado.
- **D5. Color del contador de avisos.** Stitch lo pone rojo (`danger`); hoy usa el color del tema (`accent`). Propuesta: rojo, que es lo que la gente reconoce como «sin leer», siempre que se lea bien en los cinco temas.
- **D6. Plantillas nuevas.** Propuesta: agregar Primera visita, Te extrañamos (45 días) y Horas flojas (lunes a jueves, de 2:00 a 5:00 p. m., 20 %). Hay que confirmar esos valores por defecto.

## Fuera de este plan

- Partir la web en trozos para que cargue más rápido (B1 de la propuesta de deuda): conviene hacerlo antes o después, no mezclado. **Hecho el 1 ene 2027** en `perf/partir-web`, después de R9.
- Rediseñar Inicio, Agenda, Clientes, Servicios y Ajustes: Stitch todavía no tiene pantallas nuevas para ellas.
