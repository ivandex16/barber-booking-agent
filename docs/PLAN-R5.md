# Plan R5: calificación después del servicio

Estado: **aprobado** (1 ene 2027). Sale de `docs/REQUISITOS.md` (R5): «Al terminar, el cliente recibe un enlace por WhatsApp para calificar su experiencia. El dueño ve las calificaciones. Opcional: interruptor "Pedir calificación" en Ajustes, apagado por defecto.»

## Idea central

Cuando la barbería **cobra** una cita, el servicio se hizo de verdad. En ese momento, si la barbería encendió «Pedir calificación», el cliente recibe por WhatsApp un enlace personal para calificar de 1 a 5 estrellas con un comentario opcional. El dueño ve las calificaciones en el panel y recibe un aviso si alguna es baja.

## Cómo llega el cliente

- Al cobrar se intenta enviar el mensaje con el enlace (D1, D2).
- WhatsApp solo acepta mensajes libres hasta 24 horas después del último mensaje del cliente. Si Meta lo rechaza, la calificación queda **pendiente** y el bot la ofrece la próxima vez que el cliente escriba (parte 3).
- No se pide en citas sin teléfono (clientes sin cita), con el teléfono borrado por retención, ni si la barbería no tiene WhatsApp conectado.

## Qué ve en la web

Página pública `/calificar?t=…` (reglas de `web/DESIGN.md`, con el tema de la barbería):

- «¿Cómo te fue con Carlos?», con servicio y fecha, cinco estrellas grandes y un comentario opcional (hasta 500 caracteres).
- Al enviar: «¡Gracias!». Enlace usado: «Ya recibimos tu calificación». Vencido: «Este enlace venció».

## Qué ve el panel

Stitch no tiene pantalla de calificaciones; se usan los componentes actuales:

- **Inicio:** tarjeta «Calificaciones» entre «Citas de la semana» y «Equipo hoy»: promedio del mes, cuántas y los últimos 3 comentarios. No se agrega como quinto indicador porque la fila de Stitch tiene 4.
- **Ficha del cliente:** estrellas junto a cada cita del historial.
- **Detalle del barbero:** su promedio del mes.
- **Campana:** aviso `rating.low` cuando llega una de 1 o 2 estrellas.
- **Ajustes:** interruptor «Pedir calificación», apagado por defecto.

## Por dentro

- **Migración 33:**
  - tabla `appointment_ratings` (una por cita: estrellas 1 a 5, comentario opcional, fecha), con `shop_id`, RLS y permiso para `api_user`;
  - tabla `rating_links` (token de 43 caracteres, cita, vence a los 7 días, un solo uso, `sent_at` para saber si el mensaje salió);
  - columna `shops.ask_rating` (por defecto `false`);
  - aviso nuevo `rating.low`;
  - permiso nuevo `ratings.view` («Ver calificaciones»), apagado por defecto para administradores.
- **API pública:** `GET /ratings/:token` y `POST /ratings/:token`, con límite de intentos. Nunca devuelven el teléfono.
- **API del panel:** resumen y lista para el dueño y quien tenga `ratings.view`. El barbero no las ve (D4).
- **Registro:** `rating.create` sin cuenta y con el teléfono enmascarado.

## Reparto

| # | Parte | Rama | Migración | Agente | Depende de |
|---|---|---|---|---|---|
| 1 | Migración, API pública y del panel, envío al cobrar, aviso, contrato, simulaciones y pruebas | `feat/r5-calificacion-api` | 33 | Codex | — |
| 2 | Página `/calificar`, interruptor en Ajustes, tarjeta de Inicio, ficha del cliente y detalle del barbero | `feat/r5-calificacion-web` | — | Codex | 1 |
| 3 | Bot: ofrecer la calificación pendiente cuando el cliente vuelve a escribir | `feat/r5-calificacion-bot` | — | Codex | 1 |

Claude revisa cada parte; las de pantalla, con capturas en celular y computador en al menos dos temas.

## Decisiones (aprobadas por el dueño el 1 ene 2027)

- **D1. Ventana de 24 horas:** se intenta el mensaje normal; si Meta lo rechaza, queda pendiente y el bot la pide cuando el cliente vuelva a escribir. Sin plantilla de Meta por ahora.
- **D2. Momento:** al cobrar.
- **D3. Escala:** 1 a 5 estrellas, comentario opcional.
- **D4. Quién las ve:** el dueño; los administradores solo con el permiso «Ver calificaciones». El barbero no.
- **D5. Interruptor:** «Pedir calificación» en Ajustes, apagado por defecto.
- **D6. Enlace:** un solo uso, vence a los 7 días. Una calificación por cita; anular el cobro no borra una calificación ya enviada.

## Fuera de este plan

- Plantilla de Meta para llegar fuera de las 24 horas.
- Publicar calificaciones en la web de reservas.
- Responder al cliente desde el panel.

## Avance de la parte 1 · Codex · 1 ene 2027

- Migración 33 y API implementadas en `feat/r5-calificacion-api`. La cita se bloquea al cobrar, anular y calificar. La anulación elimina el enlace pendiente, así que volver a cobrar genera otro si corresponde. Si ya hay estrellas, se conservan y no se vuelve a pedir calificación.
- El envío sale después de confirmar la transacción. Si falla o falta la línea, queda pendiente con `sent_at` nulo. Para la parte 3 hay que comprobar también que siga sin usar, vigente, con cobro y con celular válido.
- Parte 2 puede usar `RatingLinkResponse` con `shop`, `barber`, `service`, `start` y `rated`. El POST devuelve 201 con `rated: true`, 409 con `ALREADY_RATED`, 410 con `LINK_EXPIRED` o 404 con `NOT_FOUND` si no existe o se anuló. El token identifica la barbería. Si se indica `?shop=` debe coincidir.
- El resumen agrupa por fecha de calificación en Bogotá, ambos extremos incluidos. Sin datos devuelve promedio nulo y cantidad cero. La lista devuelve diez registros por defecto y acepta de 1 a 100. La agenda y la ficha incluyen `rating` solo con acceso. El perfil entrega `askRating` con `profile.manage`.
- Contratos, simulaciones y ejemplos en `web/README.md`. Solo se añadieron la etiqueta y el icono de campana al catálogo de avisos existente. Quedan la revisión de Claude, la aplicación autorizada en Neon y las partes 2 y 3.
- Pasaron 857 pruebas en 63 suites con `codex_r5_test`, TypeScript y las compilaciones de raíz y web. La raíz no incluye React. El archivo principal web pesa 494,50 kB.

**Revisión de Claude · 1 ene 2027 (parte 1).** Aprobada sin correcciones. En su propia base (`revision_r5_test`) pasaron 857 pruebas en 63 suites. Tipos y compilación de la raíz y de `web/`, sin React en la raíz, CRLF y `git diff --check` limpios; archivo principal de la web en 494,50 kB. Claude revisó la migración 33: es aditiva, las dos tablas llevan `shop_id`, RLS y permiso para `api_user`, y nadie puede editar ni borrar una calificación. Revisó que el enlace se cree dentro de la transacción del cobro y después de la última validación que puede fallar, y que el mensaje salga solo tras confirmar, así que un cobro rechazado no deja enlaces ni manda nada; que un fallo del envío solo registre el celular enmascarado, sin el enlace ni el error de Meta; que calificar bloquee la cita y relea el enlace, de modo que dos envíos a la vez guardan una sola calificación; que el token decida la barbería y una pista `?shop=` de otra responda «no existe»; que un cobro anulado antes de calificar invalide el enlace; que las estrellas se quiten de la agenda, la ficha y los cobros para quien no tenga `ratings.view`, y que la prueba que recorre todas las rutas del panel siga dando 403 al barbero en las dos nuevas; y que el perfil público no exponga `askRating`. Migración 33 aplicada en Neon `develop` el 1 ene 2027.

## Avance de la parte 2 · Codex · 1 ene 2027

- Se añadió la página pública `/calificar` con el tema del enlace, estrellas accesibles, comentario opcional, confirmación, estados de enlace y reintento. Ajustes guarda «Pedir calificación» con el perfil.
- Inicio y el detalle del barbero usan el mes de Bogotá. Inicio muestra también las tres últimas calificaciones, incluso si son de meses anteriores. La ficha muestra las estrellas de cada cita. En Equipo, «Ver calificaciones» está en Clientes.
- Al tocar un aviso de calificación baja, si la persona puede gestionar clientes, la web consulta la agenda de ese día para encontrar la ficha por el identificador de la cita. Sin permiso, sin ficha o si falla la consulta, abre Inicio. No hubo cambios de API ni migraciones.
- Pasaron 861 pruebas en 64 suites con `codex_r5w_test`, incluidas las nuevas pruebas de mes, texto y destino del aviso. Pasaron TypeScript y las compilaciones de raíz y web. La raíz no incluye React. El archivo principal pesa 494,88 kB y la página se carga aparte (4,02 kB).
- Revisadas 24 capturas en `.playwright-mcp/r5/` a 360 × 800 y 1280 × 800, con Mafia y Clásico en la web y Oro en el panel. Quedan la revisión de Claude y la parte 3 del bot.

**Revisión de Claude · 1 ene 2027 (parte 2).** Aprobada sin correcciones. En su propia base (`revision_r5w_test`) pasaron 861 pruebas en 64 suites. Tipos y compilación de la raíz y de `web/`, sin React en la raíz, CRLF y `git diff --check` limpios; archivo principal de la web en 494,88 kB y `/calificar` aparte en 4,02 kB. Claude revisó que las estrellas sean un grupo de opciones real (se eligen con teclado y el lector de pantalla dice «3 estrellas»), que el botón quede inactivo hasta elegir y que un error de envío conserve lo escrito; que la tarjeta de Inicio, el promedio del barbero y las estrellas de la ficha dependan de «Ver calificaciones» (y que el servidor las quite igual sin ese permiso); que el interruptor de Ajustes solo aparezca con permiso de perfil; y que el aviso de nota baja busque la ficha solo al tocarlo y con permiso de clientes. Solo usa tokens de tema. Revisó las 24 capturas: página pública en Mafia y Clásico (calificar, gracias, ya calificada, vencida) y, en Oro, Inicio, Ajustes, ficha y barbero en celular y computador.

## Avance de la parte 3 · Codex · 1 ene 2027

- Después de responder, el bot ofrece el mismo botón «Calificar» que al cobrar. Espera si el asistente tiene una confirmación pendiente y omite la demo. El reclamo atómico toma el enlace vigente de la cita cobrada más reciente que siga sin calificar para ese celular y esa barbería, con «Pedir calificación» activo. Si falla el envío, el bot libera el enlace sin usar para volver a intentarlo.
- La pantalla de enlace vencido indica «Los enlaces duran 7 días.». Revisadas seis capturas en `.playwright-mcp/r5-bot/` a 360 y 1280 px, con el simulador local para el chat y una respuesta 410 simulada para la página en Mafia y Clásico.
- Pasaron 875 pruebas en 64 suites con `r5bot_test`, los tipos y las compilaciones de raíz y web. El archivo principal pesa 494,88 kB. Sin migraciones. Queda la revisión de Claude.

**Revisión de Claude · 1 ene 2027 (parte 3).** Aprobada sin correcciones. En su propia base (`revision_r5b_test`) pasaron 875 pruebas en 64 suites. Tipos y compilación de la raíz y de `web/`, sin React en la raíz, CRLF y `git diff --check` limpios; archivo principal de la web en 494,88 kB y `/calificar` en 4,12 kB. Claude revisó que el bot tome el enlace con un solo `UPDATE … WHERE sent_at IS NULL` sobre un `SELECT … FOR UPDATE SKIP LOCKED`, así que dos mensajes seguidos no mandan el botón dos veces; que solo cuente si sigue sin usar, vigente, con cobro (anular el cobro borra la fila del cobro y el enlace sin usar), sin calificación, del mismo celular, con celular válido y con «Pedir calificación» encendido; que si el envío falla se libere solo un enlace sin usar; que no se ofrezca con un ✅/❌ pendiente ni en la demo; que un error nunca impida la respuesta normal, y que el registro lleve solo el celular enmascarado (la prueba comprueba que no salen el token, la URL ni el error de Meta). El texto del botón quedó en una sola función para el cobro y el bot. Revisó las capturas del simulador (saludo y después «Calificar») y de la pantalla vencida con «Los enlaces duran 7 días.» en Mafia y Clásico.
