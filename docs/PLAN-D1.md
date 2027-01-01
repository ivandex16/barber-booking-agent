# Plan D1: «Mis citas» para el cliente

Estado: **aprobado** (1 ene 2027), con D1 a D6 tal como están abajo. Sale de la deuda anotada en la bitácora: «"Mis reservas" (ver y cancelar citas desde la web) junto con cancelar/mover desde WhatsApp».

## Idea central

El cliente pide «mis citas» por WhatsApp y recibe un enlace personal. Con él ve sus próximas citas en esa barbería y puede **cancelarlas o cambiarlas de hora** sin llamar. La barbería se entera por los avisos del panel y el cliente recibe la confirmación por WhatsApp.

## Cómo llega el cliente

- Escribe «mis citas», «cancelar» o «cambiar», o toca «Mis citas» en el menú del bot (D2). El bot responde con el enlace.
- La confirmación de cada reserva suma la línea «¿Necesitas cambiarla? Escribe *mis citas*».

## Qué ve en la web

Página pública `/mis-citas` (reglas de `web/DESIGN.md`, con el tema de la barbería):

- Sus citas pendientes en esa barbería: servicio, barbero con foto, día y hora, precio.
- **Cancelar:** con confirmación; después, «Cita cancelada».
- **Cambiar hora:** reutiliza el paso de elegir hora del asistente, con el mismo barbero y servicio (D5). Se mueve la misma cita (conserva su código), en una sola operación: si la hora nueva ya no está libre, la original sigue intacta.
- No aparecen las cobradas, canceladas ni «No vino». Las que están dentro del plazo mínimo (D3) se ven, pero dicen «Para cambiarla, escríbenos» en lugar de los botones.
- Enlace vencido: «El enlace venció. Escribe *mis citas* por WhatsApp para pedir otro.»

## Por dentro

- **Migración 32:** tabla `client_links` (token de 43 caracteres, `shop_id`, teléfono, vencimiento; se usa varias veces hasta que vence) con RLS y permiso para `api_user`; columna `shops.client_change_cutoff_min` (por defecto 120); dos tipos de aviso, `appointment.client_cancelled` y `appointment.client_moved`.
- **API pública:** `GET /client-links/:token`, `POST /client-links/:token/appointments/:id/cancel`, `POST /client-links/:token/appointments/:id/move`. Cada una comprueba que la cita sea de ese teléfono y de esa barbería, y tiene límite de intentos.
- **Mover** revalida todas las reglas de una reserva (horario, ausencias, cruce, pasado) y recalcula la promoción ofrecida para la hora nueva.
- **Avisos del panel:** «Laura canceló su cita del 5 ene, 3:00 p. m., con Carlos.». Los reciben el dueño, los administradores con permiso de agenda y el barbero de esa cita.
- **Registro:** `appointment.client_cancel` y `appointment.client_move`, sin cuenta y con el teléfono enmascarado (D6).
- **WhatsApp:** tras cancelar o cambiar, el cliente recibe la confirmación. Va dentro de las 24 horas desde su último mensaje: no necesita plantilla de Meta.

### Avance de Codex · Parte 1

Migración 32 y API de consulta, cancelación y cambio de hora con enlace reutilizable de 24 horas. El perfil del panel acepta `clientChangeCutoffMin` (0 a 2880, por defecto 120). Las simulaciones se describen en `web/README.md`. La parte 3 puede usar `crearEnlaceCliente` y `onClientChanged(event, shopId)` con `event.type` (`cancel` o `move`), `appointment` y `previousStart`.

En la primera entrega recibían avisos el dueño y los administradores con `appointments.create` o `appointments.cancel`. La bandeja del barbero se entregó por separado, después de las tres partes de D1.

**Revisión de Claude · 1 ene 2027 (parte 1).** Aprobada sin correcciones. En su propia base (`revision_d1_test`) pasaron 819 pruebas en 61 suites, con la versión final y las 12 de D1 (solo las citas propias; otra barbería y otro celular responden «no existe»; enlace vencido; cobrada intacta; mover conserva el código y recalcula la promoción; hora inválida o carrera perdida dejan la cita original; avisos sin autor y sin barbero; registro enmascarado; gancho; límite de intentos). Tipos y compilación de la raíz y de `web/`, sin React en la raíz, CRLF y `git diff --check` limpios. Claude revisó que la cita se bloquee antes de cambiarla, que un choque de horario deshaga toda la transacción y que el teléfono no salga en ninguna respuesta. Migración 32 aplicada en Neon `develop` el 1 ene 2027.

### Avance de Codex · Bandeja del barbero · 1 ene 2027

Pendiente de la parte 1 resuelto en `feat/avisos-barbero`. La cuenta vinculada al barbero de la cita recibe los cambios de hora y las cancelaciones del cliente, sin teléfono. La campana y los avisos emergentes abren Mis citas en el día de la cita, o en hoy si está fuera del rango. Sin migración. Pasaron 849 pruebas en 62 suites, los tipos y ambas compilaciones. Capturas en `.playwright-mcp/barbero/`. Queda la revisión de Claude.

### Avance de Codex · Parte 2

Lista la página pública de Mis citas con cancelación y cambio de hora, el plazo en Ajustes y las simulaciones de los avisos. La API pública indica si cada cita admite cambios y omite la duración del plazo, así que el saludo evita dar una cifra. Pasaron 162 pruebas en 15 suites de la web, tipos y compilaciones. Capturas en `.playwright-mcp/d1p2/`. Quedan la revisión de Claude y la parte 3 de WhatsApp.

**Revisión de Claude · 1 ene 2027 (parte 2).** Aprobada sin correcciones. En su propia base (`revision_d1p2_test`) pasaron 824 pruebas en 62 suites. Tipos y compilación de la raíz y de `web/`, sin React en la raíz, CRLF y `git diff --check` limpios; archivo principal en 493,61 kB y Mis citas aparte en 7,43 kB. Claude recorrió en Edge una reserva completa hacia adelante y con atrás/adelante del navegador (barbero, servicio, hora, resumen y vuelta), porque el historial ahora es un gancho compartido, y confirmó que sigue igual. En Mis citas, «Cambiar hora» y atrás vuelven a la lista, y un segundo atrás sale de la página; los enlaces `vencido` y `vacio` muestran su pantalla. Revisó que las acciones dependan de `canChange` y que el servidor siga siendo quien decide; que un choque de horario devuelva al paso de la hora con aviso; que un enlace vencido al confirmar muestre la pantalla de vencido; y que el número de WhatsApp use el prefijo 57 como el resto del panel. Se revisaron las capturas en los tres temas.

### Avance de Codex · Parte 3

El botón «Mis citas» y los pedidos breves abren el acceso personal de 24 horas sin pasar por Gemini. La ayuda escrita y el botón antiguo siguen disponibles. La confirmación y la web indican cómo pedir el enlace. Al mover o cancelar, la línea de la barbería envía el aviso por texto.

Pasaron las 846 pruebas de 62 suites en `codex_d1p3_test`, los tipos y ambas compilaciones. En Edge se comprobó el recorrido con el simulador y la API local. Capturas en `.playwright-mcp/d1p3/`. Queda la revisión de Claude.

## Reparto

| # | Parte | Rama | Migración | Agente | Depende de |
|---|---|---|---|---|---|
| 1 | API, reglas, avisos, contrato, simulaciones y pruebas | `feat/d1-citas-api` | 32 | Codex | — |
| 2 | Página «Mis citas» y plazo mínimo en Ajustes | `feat/d1-citas-web` | — | Codex | 1 |
| 3 | Bot: palabra clave, botón, línea en la confirmación y mensajes tras cancelar o cambiar | `feat/d1-citas-bot` | — | Codex | 1 |

Claude revisa cada parte; las de pantalla, con capturas en celular y computador en al menos dos temas.

## Decisiones (aprobadas por el dueño el 1 ene 2027, todas como se proponían)

- **D1. Duración del enlace:** 24 horas, reutilizable. El de reservar sigue en 30 minutos.
- **D2. Menú del bot:** «Necesito ayuda» pasa a **«Mis citas»**; la ayuda sigue funcionando escrita.
- **D3. Plazo mínimo:** hasta **2 horas antes**, configurable por barbería en Ajustes. Después, solo escribiendo a la barbería.
- **D4. Cambios por cita:** sin límite, siempre dentro del plazo.
- **D5. Barbero y servicio:** no se cambian, solo la hora. Para otra cosa, se cancela y se reserva de nuevo.
- **D6. Autor en el registro:** «el cliente», con el teléfono enmascarado (310•••0001).

## Fuera de este plan

- Recordatorio antes de la cita con enlace para cambiarla: necesita plantilla de Meta (fuera de las 24 horas).
- Cambiar de barbero o de servicio en la misma cita.

**Revisión de Claude · 1 ene 2027 (parte 3).** Aprobada sin correcciones. En su propia base (`revision_d1p3_test`) pasaron 846 pruebas en 62 suites. Tipos y compilación de la raíz y de `web/`, sin React en la raíz, CRLF y `git diff --check` limpios; archivo principal de la web en 493,56 kB. Claude revisó que las palabras clave se comparen sin mayúsculas, tildes ni signos («¿MÍS CITAS?!» funciona); que con un Sí/No pendiente y en frases largas («cancela la cita A003») el texto siga yendo al asistente; que el botón antiguo «Necesito ayuda» siga respondiendo; que el enlace de Mis citas comparta el tope con el de reservar y rechace números extranjeros; que el registro no lleve el token ni el celular completo; y que un fallo al avisar el cambio no deshaga la cita. Revisó las seis capturas del simulador: menú con «Mis citas», línea nueva en la confirmación, lista, mensaje de cambio con la hora anterior y mensaje de cancelación. El recuadro gris de la tercera es la máscara que tapa el celular en la captura, no parte de la página.

**Revisión de Claude · 1 ene 2027 (bandeja del barbero).** Aprobada sin correcciones. En su propia base (`revision_barbero_test`) pasaron 849 pruebas en 62 suites. Tipos y compilación de la raíz y de `web/`, sin React en la raíz, CRLF y `git diff --check` limpios; archivo principal de la web en 493,62 kB. Claude revisó que el permiso nuevo (`requireShopMember`) se use solo en las dos rutas de avisos y que la prueba que recorre todas las rutas del panel siga exigiendo 403 en las demás; que `barberId` solo exista en la sesión cuando el rol es barbero, así que el dueño y los administradores no cambian; que el barbero vea y marque solo filas dirigidas a su cuenta, de su ficha actual y de los dos tipos de cambio del cliente (una fila vieja de otra ficha o de una promoción queda oculta aunque exista); que otra barbería siga respondiendo 404; que el aviso no lleve el teléfono; y que si el barbero no tiene cuenta el dueño reciba igual los dos avisos. Revisó las capturas a 360 y 1280: campana con contador junto a «Salir», bandeja abajo en celular y a la derecha en escritorio, y «Cita cambiada» abre Mis citas en «Mañana · sábado, 2 de enero» con la cita de Mateo.
