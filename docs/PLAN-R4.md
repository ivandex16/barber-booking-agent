# Plan R4: tarjeta del cliente

Estado: **aprobado** (29 dic 2026), con D1 a D7 tal como se proponen abajo. Requisito: [`REQUISITOS.md`](./REQUISITOS.md), R4. Base: R2 (sellos y avance en la ficha), ya en `develop`.

## Qué ya existe y qué falta

- **Ya existe (R2, parte 7).** El panel muestra el avance en la ficha del cliente («Sellos · lleva 2 de 6. El próximo vence el 3 de marzo.») y como dato breve en «Nueva cita». Al cobrar, el sistema sugiere el premio cuando la tarjeta está completa. El motor calcula todo desde los cobros: no hay tarjeta guardada aparte.
- **Falta.** Que **el propio cliente** vea su tarjeta sin depender de la física. PLAN-R2 lo dejó para R4 (D5 de R2): hoy el cliente no ve sus promociones personales en ningún lado.

## Reparto

| # | Parte | Rama | Migración | Agente | Depende de |
|---|---|---|---|---|---|
| 1 | Tarjeta por WhatsApp (texto) | `feat/r4-tarjeta-whatsapp` | — | Codex | — |
| 2 | Tarjeta en imagen | `feat/r4-tarjeta-imagen` | — | Codex | 1 |

Claude revisa cada parte antes de pasar a la siguiente. Ninguna parte necesita migración.

## Cómo funciona

- **Por WhatsApp (D1).** El cliente le escribe a la barbería «sellos», «mi tarjeta» o «cuántos llevo» y recibe su avance:
  > 🎟️ *Tu tarjeta en Filo Barber Club*
  > Llevas *4 de 6* sellos. Te faltan 2 para 50 % en cualquier servicio.
  > El próximo sello vence el 3 de marzo.
- **Tarjeta completa:** «¡Completaste tu tarjeta! En tu próxima visita tienes 50 % en cualquier servicio.»
- **Por qué WhatsApp y no la web:** WhatsApp ya comprueba que quien escribe es el dueño de ese celular. En la web, cualquiera podría escribir el número de otra persona y ver sus visitas. La respuesta va solo al celular que preguntó y solo con datos de esa barbería.
- **En la confirmación de la reserva (D3).** Si el cliente tiene sellos, el mensaje de «Tu cita quedó agendada» suma una línea: «🎟️ Llevas 4 de 6 sellos.» o «🎟️ En esta visita puedes usar tu premio.».
- **Interruptor y autorización.** Con «Usar promociones» apagado, o si la ficha no tiene autorización de datos (R1), no se muestra avance; el motor ya devuelve la lista vacía en esos casos.

## Partes

### 1. Tarjeta por WhatsApp (texto)

- **Servicio.** `tarjetaDeCliente(shopId, phone, now)` busca la ficha por celular en esa barbería y reutiliza `promocionesDeCliente` (con `withShop`). Devuelve las promociones de sellos y, si aplica, el cumpleaños dentro de su ventana (D4). Sin ficha, sin autorización o sin promociones: lista vacía.
- **Bot** (`src/whatsapp/bot.ts`). Una dependencia nueva, `clientCard(phone)`, que en `setup.ts` llama al servicio con el `shopId` de la línea.
  - Reconoce el pedido por palabras (D6), antes del pedido de enlace y del asistente, y no si hay una confirmación ✅/❌ pendiente.
  - Celular que no es de Colombia: el mismo aviso que hoy al pedir enlace.
  - Respuestas (texto con el formato de WhatsApp, función pura y probada):
    - con avance: la tarjeta de arriba; si hay varias promociones de sellos, una línea por cada una con su nombre;
    - con premio listo: el mensaje de tarjeta completa;
    - con cumpleaños en su ventana: «🎂 Por tu cumpleaños tienes 20 % hasta el 12 de marzo.»;
    - sin nada que mostrar (D5): «Todavía no tienes sellos en {barbería}. Se suman cada vez que te atienden. Si quieres agendar, escribe *hola*.». El mismo texto para «no hay ficha», «sin autorización» o «promociones apagadas»: no se dice cuál de los tres es.
  - **Saludo (D7).** Si la barbería tiene una promoción de sellos activa, el saludo suma «Escribe *sellos* para ver tu tarjeta.». Los tres botones no cambian (WhatsApp permite máximo tres).
- **Confirmación** (`confirmation.ts`). `createBookingNotifier` recibe `clientCard` opcional y suma la línea de sellos al texto y al pie de la imagen. Si la consulta falla, se manda la confirmación sin la línea: nunca se pierde por esto.
- **Sellos «al completar».** Pendiente técnico de BITACORA: con 5 de 6 y premio «al completar», la próxima visita ya recibe el premio, pero el texto dice solo «lleva 5 de 6». Revisar cómo llega `ready` en ese caso y corregir el texto en la ficha del panel (`clientPromotions.ts`) y en WhatsApp: «Tu próxima visita completa la tarjeta y tiene 50 %.».
- **Simulador.** Funciona en el simulador local de WhatsApp, para probar sin Meta.
- **Pruebas:** avance con vencimiento por sello y por tarjeta, sin vencimiento, premio listo, «al completar», varias promociones de sellos, cumpleaños dentro y fuera de su ventana, sin ficha, sin autorización, interruptor apagado, promoción pausada, celular de otro país, confirmación ✅/❌ pendiente, palabras que no deben activarlo («sello de la cita» no; ver D6), otra barbería con el mismo celular (cada línea responde solo con lo suyo) y confirmación de reserva con y sin sellos, incluida la falla de la consulta.

**Avance de Codex · 29 dic 2026.** Implementada la parte 1. La consulta exige coincidencia exacta de barbería y celular y limita el cumpleaños a su ventana en Bogotá. El saludo conserva los tres botones. La confirmación comprueba el canje para la cita antes de ofrecer el premio. Si la consulta opcional falla o supera 750 ms, el saludo o la confirmación siguen sin esa línea. La ficha y «Nueva cita» indican cuándo la próxima visita completa la tarjeta.

Pasaron `npx tsc --noEmit`, la comprobación de archivos de la raíz sin React ni TSX de la web, `npm run build`, `npm test` (685 pruebas en 52 suites en `tarjeta_whatsapp_test`) y, en `web/`, `npm run typecheck` y `npm run build`. Vite avisó del tamaño del paquete principal. Probados en el simulador local el saludo, «sellos» sin avance y con 4 de 6, y una reserva con el avance al pie de la imagen. Revisada también la ficha con 5 de 6 y premio al completar. Capturas a 360 y 1280 px en `.playwright-mcp/r4p1/`. Servidor cerrado. Pendientes la revisión de Claude y la parte 2.

### 2. Tarjeta en imagen

- Igual que la tarjeta «CITA AGENDADA» (A6), con el mismo motor de imágenes (`card.ts`): una tarjeta de sellos con el nombre y el logo de la barbería, los círculos marcados y vacíos («4 de 6»), el premio y el vencimiento.
- Se manda como imagen con el texto de la parte 1 como pie. Si la imagen falla, se manda solo el texto.
- Sin datos personales en la imagen más allá del primer nombre (como hoy en A6).
- **Pruebas:** contenido de la tarjeta, de 2 a 12 sellos sin desbordar, nombre largo de barbería, PNG real de menos de 1 MB y caída al texto si falla.
- **Capturas** de la imagen con 0, la mitad y todos los sellos.

**Avance de Codex · 29 dic 2026.** Implementada la parte 2 con el motor de A6. La imagen muestra la primera promoción de sellos, el logo o la inicial y solo el primer nombre del perfil de WhatsApp. El pie conserva todas las promociones. Sin sellos, sin las dependencias de imagen, si falla el envío de la imagen o si el pie supera 1024 caracteres, el bot responde en texto.

Pasaron `npx tsc --noEmit`, la revisión de archivos sin React ni TSX de la web, `npm run build`, `npm test` (713 pruebas en 52 suites en `tarjeta_imagen_test`) y, en `web/`, `npm run typecheck` y `npm run build`. Vite avisó del tamaño del paquete principal. En `.playwright-mcp/r4p2/` quedaron seis PNG de 1080 × 1350 de menos de 90 kB (1, 4 y 6 de 6, 5 de 6 al completar, 12 de 12 y nombre largo sin logo) y dos capturas del simulador local con una promoción ficticia a 360 y 1280 px. Con cero sellos se comprobó la respuesta de texto. Servidor cerrado.

**Revisión de Claude · 29 dic 2026.** Aprobada sin cambios. 713 pruebas en 52 suites en `revision_imagen_test`, compilación y chequeo de tipos de la raíz y de `web/`, CRLF y `git diff --check` limpios. Las ocho imágenes se ven bien. Sin hallazgos altos ni medios (detalle en la bitácora). Con esto R4 queda completo.

## Decisiones (aprobadas el 29 dic 2026)

- **D1. Canal.** Propuesta: solo WhatsApp. Alternativa para después: un enlace personal enviado por WhatsApp que abra la tarjeta en la web, con un token que vence, como el de reservar.
- **D2. Imagen.** Propuesta: sí, como parte 2. Se parece a la tarjeta física y se puede guardar o mostrar en la barbería. Si se prefiere ir rápido, la parte 1 ya cumple el requisito.
- **D3. Confirmación de reserva.** Propuesta: sumar la línea de sellos. Es el momento en que el cliente está pendiente del mensaje y no necesita plantilla de Meta (responde a su reserva).
- **D4. Cumpleaños.** Propuesta: mostrarlo solo dentro de su ventana (por ejemplo, 3 días antes y después). Fuera de ella no se menciona.
- **D5. Sin nada que mostrar.** Propuesta: un solo texto amable, sin decir si falta la ficha, la autorización o si las promociones están apagadas.
- **D6. Palabras.** Propuesta: «sellos», «sello», «mi tarjeta», «tarjeta», «puntos», «cuántos llevo» y «cuántos sellos», como mensaje corto. Un texto largo que solo las menciona de paso va al asistente, como hoy.
- **D7. Menú.** Propuesta: no cambiar los tres botones; una línea en el saludo cuando hay sellos activos.

## En cada parte
- Rama nueva desde `develop` actualizado; commit y push solo con permiso; PR hacia `develop` con enlace, título y descripción. El merge lo hace el dueño.
- `npx tsc --noEmit`, `npm test` y `npm run build`; si toca `web/`, también `npm run typecheck` y `npm run build` allí, y capturas a 360 y 1280 px.
- Probar en el simulador de WhatsApp; no enviar mensajes a clientes reales.
- Actualizar `BITACORA.md`, `ESTUDIO.md` y `PLAN-SAAS.md`, y anotar aquí qué cambió y qué falta.

## Fuera de R4
La tarjeta en la web (D1), avisar solo al cliente cuando gana un sello o completa la tarjeta (es un mensaje que el cliente no pidió: necesita plantilla aprobada por Meta), Apple Wallet o Google Wallet, y pedir la autorización de datos por WhatsApp.
