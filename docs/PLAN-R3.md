# Plan R3: descuento puntual

Estado: **aprobado** (29 dic 2026), con D1 a D6 tal como se proponen abajo. Requisito: [`REQUISITOS.md`](./REQUISITOS.md), R3. Base: R2 (cobro con descuento), ya en `develop`.

## Reparto

| # | Parte | Rama | Migración | Agente | Depende de |
|---|---|---|---|---|---|
| 1 | Descuento puntual en la API | `feat/r3-descuento-api` | `db/26-manual-discount.sql` | Codex | — |
| 2 | Descuento puntual en el panel | `feat/r3-descuento-panel` | — | Codex | 1 |

Claude revisa cada parte antes de pasar a la siguiente.

## Cómo funciona

- **Lo da el dueño al cobrar.** En la hoja de cobro, junto a las promociones que sugiere el sistema y «Sin descuento», el dueño ve una opción más: «Descuento puntual». Elige porcentaje o valor en pesos, escribe el motivo y el botón muestra el total final.
- **Solo el dueño (D1).** El empleado no ve la opción, y si la API la recibe de un empleado, responde 403. Las promociones siguen como en R2: el empleado puede cobrar con las que sugiere el sistema.
- **No se suma (D4 de R2).** Un cobro lleva una promoción, un descuento puntual o nada. Nunca dos.
- **Queda registrado.** El cobro guarda el descuento, el total, el motivo y quién cobró (que es el dueño). El detalle de la cita cobrada muestra «Antes $25.000 · Descuento puntual: {motivo}».
- **Interruptor.** Con «Usar promociones» apagado no aparece, como pide `REQUISITOS.md` (R2, «Opcional para cada barbería»). Cobrar sin descuento sigue funcionando.
- **Sellos y visitas.** Un cobro con descuento puntual es una visita cobrada más: suma sello si el servicio suma y cuenta como visita en la ficha. No es canje de ninguna promoción.

## Partes

### 1. Descuento puntual en la API

- **Migración 26** (`db/26-manual-discount.sql`, aditiva):
  ```sql
  ALTER TABLE appointment_charges
    ADD COLUMN manual_reason TEXT CHECK (char_length(manual_reason) BETWEEN 3 AND 120),
    ADD CHECK (manual_reason IS NULL OR promotion_id IS NULL),
    ADD CHECK (manual_reason IS NULL OR discount_cop > 0);
  ```
  Los cobros existentes quedan con `manual_reason` en `NULL` y cumplen los tres controles. Los permisos de la 22 son sobre toda la tabla, así que la columna nueva ya los tiene. Probar en Postgres local con cobros existentes, con y sin promoción.
- **Contrato.** `ChargeBody` suma `manualDiscount` opcional: `{ kind: "percent" | "amount", value: int, reason: string }`.
  - `percent`: de 1 a 100. `amount`: de 1 al precio de la cita (si pasa del precio, 422 con mensaje claro).
  - `reason`: se recorta, de 3 a 120 caracteres.
  - `promotionId` y `manualDiscount` juntos: 400.
  - El porcentaje se calcula en el servidor y se redondea hacia abajo al peso. El total nunca baja de cero.
- **Cobro.** `POST …/charge` con `manualDiscount`:
  - si quien cobra no es dueño, 403 `FORBIDDEN`;
  - si las promociones están apagadas, 409 con un código nuevo, `DISCOUNTS_OFF`, y el mensaje «Las promociones están apagadas. Cobra sin descuento o enciéndelas en Ajustes.»;
  - si todo está bien, guarda `discount_cop`, `total_cop` y `manual_reason`, con `promotion_id` y `promotion_summary` en `NULL`.
  - El resto del cobro no cambia: misma transacción, mismos 404, 409 y 422 de R2.
- **Lo que devuelve.** `PanelAppointment.charge` suma `manualReason: string | null`. `promotionSummary` sigue igual. El empleado también ve el motivo en un cobro ya hecho.
- **Resultados (parte 8 de R2).** `GET …/promotions/results` suma, aparte de la lista por promoción, un resumen `manual: { uses, discountCOP, totalCOP }` del mismo periodo. Así el dueño ve cuánto dio a mano. Sin clientes nuevos, porque no es una promoción.
- **Registro de acciones.** Igual que hoy: el cobro queda con el id de la cita y quién lo hizo.
- **Simulaciones.** MSW acepta `manualDiscount`, aplica las mismas reglas (dueño, interruptor, límites) y suma el resumen de resultados.
- **Pruebas:** porcentaje y pesos, redondeo, límites (0, 101, más que el precio), motivo corto o largo, `promotionId` y `manualDiscount` juntos, empleado (403), interruptor apagado (409), otra barbería (404), anular un cobro con descuento puntual, sellos después de un cobro con descuento puntual y el resumen de resultados.

#### Avance de Codex (29 dic 2026)

- El cobro valida el rol de la sesión y el interruptor dentro de la transacción. La API y MSW calculan el descuento con el precio de la cita y devuelven el motivo recortado. El empleado puede verlo y sigue cobrando a precio completo o con promoción.
- Con el interruptor apagado se devuelve 409 `DISCOUNTS_OFF`. Se acordó devolver 422 `INVALID_DISCOUNT` si el descuento supera el precio o queda por debajo de un peso, incluso si el servicio es gratis. La respuesta de resultados separa `manual` en la misma consulta y con los mismos días de Bogotá. El motor de sellos ya cuenta estas visitas sin reiniciar la tarjeta.
- En Postgres local (`descuento_puntual_test`) se aplicó la 26 sobre la 25 con dos cobros, uno con promoción y otro sin ella. Se conservaron todas sus columnas anteriores y ambos motivos quedaron en `NULL`. Se probaron los tres controles de la migración, los límites del descuento y el motivo, permisos, aislamiento, sellos, medianoche y anulación.
- Pasaron `npx tsc --noEmit`, `npm run build` y `npm test` (646 pruebas en 51 suites). Los 728 archivos de TypeScript de la raíz no incluyen React ni TSX de la web. En `web/` pasaron `npm run typecheck` y `npm run build` con el aviso de tamaño de Vite. Se probaron en memoria el cobro, los rechazos, los resultados y la anulación de MSW. La cita simulada A011 muestra un descuento puntual de $3.750.
- Pendientes la revisión de Claude, la migración de Neon `develop` con permiso y la parte 2 del panel.

### 2. Descuento puntual en el panel

- **Hoja de cobro** (`AppointmentSheet.tsx`), solo para el dueño y con promociones encendidas:
  - debajo de las promociones sugeridas y «Sin descuento», la opción «Descuento puntual»;
  - al elegirla aparece: un selector «%» o «$» con los componentes de `ui.tsx`, el valor y el motivo (obligatorio);
  - el botón dice el total final, «Cobrar $20.000», calculado igual que en el servidor;
  - los errores de la API (403, 409, 422) se muestran junto al formulario.
- **Cita cobrada.** «Cobrada · $20.000», y debajo «Antes $25.000 · Descuento puntual: {motivo}».
- **Resultados.** En la lista de promociones, debajo de las líneas por promoción, una línea «Descuentos puntuales: N usos · $X descontados» si hubo alguno en el periodo.
- **Diseño.** Tokens del tema, Lucide, móvil primero. Capturas a 360 y 1280 px en los temas del panel: hoja con descuento puntual en % y en $, error de motivo, cita cobrada y resultados.

#### Avance de Codex (29 dic 2026)

- El dueño puede elegir «Descuento puntual» antes de «Sin descuento» en una cita cobrable con promociones encendidas, incluso sin sugerencias o si falla la consulta. Se valida el motivo con el contrato y se calcula el total con `manualDiscountCOP`. El cobro envía el tipo, el valor y el motivo recortado con `promotionId: null`.
- La cita cobrada muestra el motivo. El dueño ve usos, descuento y total cobrado por periodo aunque no haya creado promociones. Sin usos se oculta la línea.
- Pasaron `npx tsc --noEmit`, la comprobación de los 728 archivos de raíz sin React ni TSX web, ambas compilaciones y `npm run typecheck` de la web. Vite avisó del tamaño del paquete. En `puntual_panel_test`, la primera ejecución falló en la preparación de una prueba de RLS. Al repetir `npm test` sin otras tareas en paralelo pasaron las 660 pruebas de 51 suites.
- Con MSW se verificaron el cobro, el periodo, los roles, la consulta vacía o fallida y los tres errores, incluida la recarga de sesión al apagar las promociones. Capturas en `.playwright-mcp/r3p2/` a 360 × 780 y 1280 × 800 sin desbordamiento horizontal. El panel usa Oro. Las otras cuatro paletas se aplicaron solo en el navegador de prueba. Servidor cerrado.
- Pendiente la revisión de Claude. Sin cambios en la API, las simulaciones ni Neon.

## Decisiones (aprobadas el 29 dic 2026)

- **D1. Quién lo da.** Solo el dueño. *Decidida el 29 dic 2026.* Si hace falta que lo dé otra persona, se resuelve en R7 (equipo y rol de encargado).
- **D2. Cuándo se da.** Propuesta: al cobrar, en la misma hoja de cobro. Alternativa: dejarlo puesto en una cita agendada para que otro la cobre después; tiene sentido cuando existan empleados (R7).
- **D3. Formas.** Propuesta: porcentaje o valor en pesos, como las promociones. Sin «servicio gratis» aparte: es 100 %.
- **D4. Motivo.** Propuesta: obligatorio, de 3 a 120 caracteres. El panel recuerda no escribir datos personales del cliente («Cliente frecuente», no su cédula).
- **D5. Interruptor.** Propuesta: con «Usar promociones» apagado no aparece, como dice `REQUISITOS.md`.
- **D6. Resultados.** Propuesta: una línea aparte con los descuentos puntuales del periodo, para que el dueño vea cuánto dio a mano.

## Migraciones
1. `db/26-manual-discount.sql`: nueva y aditiva. Probar en Postgres local con cobros existentes.
2. Con permiso del dueño: respaldo de Neon `develop`, aplicar, anotar en `schema_migrations` y verificar conteos, **antes** del merge de la parte 1.
3. No se toca `production`.

## En cada parte
- Rama nueva desde `develop` actualizado; commit y push solo con permiso; PR hacia `develop` con enlace, título y descripción. El merge lo hace el dueño.
- `npx tsc --noEmit`, `npm test` y `npm run build`; si toca `web/`, también `npm run typecheck` y `npm run build` allí, y capturas a 360 y 1280 px.
- Actualizar `BITACORA.md`, `ESTUDIO.md` y `PLAN-SAAS.md`, y anotar aquí qué cambió y qué falta.

## Fuera de R3
Dejar el descuento puesto antes del cobro (D2), que lo dé un encargado (R7), sumarlo con una promoción (D4 de R2) y descuentos sobre varios servicios de una misma cita (las citas tienen un solo servicio).
