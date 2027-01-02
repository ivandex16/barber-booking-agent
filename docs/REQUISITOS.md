# Requisitos funcionales: clientes y fidelización (borrador)

Salen de una conversación del 26 dic 2026 con una persona que administró una barbería. No se copian nombres de personas.

## Hoy en la app
- La cita guarda nombre y celular del cliente y el precio cobrado. **No hay ficha del cliente**: cada cita va suelta.
- No hay sellos, descuentos, cumpleaños, calificaciones ni factura.

## En orden propuesto

### R1. Ficha e historial del cliente (base de todo)
- Problema: nadie recuerda quién atendió a un cliente que vuelve.
- Se crea sola cuando el cliente reserva; en el local se puede crear rápido desde el panel.
- Datos: nombre y celular. Cumpleaños opcional.
- Hecho cuando: al buscar un cliente se ve cuándo vino, qué servicio se hizo y con qué barbero.
- Debe permitir atender sin dar datos (cliente de paso o extranjero).

### R2. El administrador crea sus propias promociones
Desde el panel crea todas las que quiera, las edita, pausa y apaga, **sin depender del desarrollador**. Cada una se arma con un formulario:

| Paso | Opciones |
|---|---|
| Nombre | El que quiera ("Martes de barba") |
| Cuándo aplica | Siempre · al completar N visitas · en el cumpleaños · primera visita · cliente que no vuelve hace N días |
| Qué gana | % de descuento · valor fijo en pesos · servicio gratis |
| Sobre qué | Todos los servicios o los que elija |
| Vigencia | Fechas, días de la semana, horas y número máximo de usos |

Ejemplos:
- Sellos: al completar 6 visitas, 50 %; los sellos vencen a los 12 meses.
- Cumpleaños: 20 % desde 3 días antes hasta 3 días después.
- Martes de barba: $5.000 menos en barba, solo los martes.

- Trae la de sellos y la de cumpleaños como plantillas para no empezar de cero.
- Antes de guardar muestra un resumen en una frase ("Al completar 6 visitas, 50 % en cualquier servicio").
- Cambiar o apagar una promoción no altera cobros ya hechos ni borra sellos ganados.
- La app sugiere el descuento y dice el motivo; quien cobra lo confirma.
- Hecho cuando: el administrador crea una promoción nueva y se aplica sin tocar código.
- Primera versión: las combinaciones de la tabla. Otras formas (como 2x1 entre dos personas) se agregan después.

**Opcional para cada barbería:** en Ajustes hay un interruptor "Usar promociones", apagado por defecto.
- Apagado: no aparecen sellos, descuentos (incluido el puntual de R3) ni el "lleva 2 de 6". La ficha y el historial (R1) siguen funcionando.
- Encendido: se muestran las plantillas y el administrador activa las que quiera.
- Apagar no borra nada; al volver a encender, los sellos ganados siguen ahí. El tiempo apagado cuenta para su vencimiento.

### R3. Descuento puntual
- Quien cobra pone un % o un valor en pesos a una cita, con motivo. Queda registrado.
- Hecho el 29 dic 2026 ([PLAN-R3](PLAN-R3.md)). Por ahora solo lo da el dueño; con R7 también el administrador, con tope.

### R4. Tarjeta del cliente
- La app muestra "lleva 2 de 6". Si el cliente olvida la tarjeta física, manda la app.
- Hecho el 29 dic 2026 ([PLAN-R4](PLAN-R4.md)): el cliente escribe «sellos» por WhatsApp y recibe su tarjeta en imagen con el avance al pie.

### R5. Calificación después del servicio
- Al terminar, el cliente recibe un enlace por WhatsApp para calificar su experiencia.
- El dueño ve las calificaciones.

- Opcional: interruptor "Pedir calificación" en Ajustes, apagado por defecto.

### R6. Factura electrónica al correo (más adelante)
- Solo para quien la pide. En Colombia requiere integrarse con la facturación de la DIAN: se evalúa aparte.

### R7. Equipo: invitar y quitar empleados
- Problema: el rol «empleado» existe en la base y en los permisos, pero no hay forma de crearlo. Hoy solo entra el dueño, y si comparte su cuenta, cualquiera puede administrar todo y el registro no dice quién hizo qué.
- El dueño, en Ajustes > Equipo, agrega a alguien con su correo y su rol. Esa persona recibe un enlace, crea su contraseña y entra solo a esa barbería.
- El dueño ve quién tiene acceso y puede quitarlo en cualquier momento.
- Hecho cuando: el administrador entra con su propia cuenta, cobra y atiende la agenda; el barbero ve solo sus citas; y el dueño puede quitarles el acceso.
- Anotado el 29 dic 2026, al planear R3.

**Roles (acordados con el dueño del proyecto el 29 dic 2026)**

Hoy el rol «empleado» es cualquier cuenta que no sea del dueño; no distingue barbero de caja. El barbero es solo una ficha (nombre, foto, horario) y no entra al panel. R7 lo cambia a tres roles:

| Rol | Quién es | Qué hace |
|---|---|---|
| **Dueño** | El dueño de la barbería | Decide las reglas: precios, servicios, barberos y horarios, promociones, ajustes y equipo. También puede hacer todo lo de la caja: en barberías pequeñas, la atiende él. |
| **Administrador** | Quien atiende la caja (administrador o cajera) | Opera el día: ve toda la agenda, cobra, cancela citas, da descuentos puntuales con tope y es quien marca «No vino». No cambia precios, promociones, ajustes ni equipo. |
| **Barbero** | Cada barbero | Ve solo sus propias citas y puede avisar que el cliente no vino. No cobra, no cancela y no marca «No vino». |

- El rol «empleado» de hoy pasa a ser el administrador: ya tiene casi esos permisos.
- La cuenta del barbero se vincula a su ficha de barbero, para saber cuáles son sus citas.

**«No vino» con aviso del barbero**

1. Pasa la hora y el cliente no llega. El barbero toca «Avisar que no vino» en su cita.
2. El aviso no marca la cita: queda pendiente, visible para el administrador en la agenda.
3. El administrador revisa: si confirma, marca «No vino»; si el cliente sí llegó, descarta el aviso.
4. El barbero también puede decirlo de voz; entonces el administrador lo marca directamente.

Así un «No vino», que queda en el historial del cliente, no depende de una sola persona.

**El dueño decide los permisos (29 dic 2026)**

Cada barbería se organiza distinto: hay dueños que atienden la caja y otros que casi nunca están en el local. Por eso el dueño decide qué puede hacer cada administrador: el rol trae permisos iniciales y el dueño los enciende o apaga por persona. El barbero, en cambio, tiene permisos fijos (ver sus citas y avisar que no vino), para que nadie le dé por error algo que no le corresponde. Solo unas pocas cosas quedan siempre para el dueño: el equipo, la conexión de WhatsApp y la cuenta. Detalle en [PLAN-R7](PLAN-R7.md).

**Decisiones (aprobadas el 29 dic 2026 con la recomendación de Claude)**

- **Nombre del rol:** «Administrador», como lo llama el dueño del proyecto.
- **Datos del cliente que ve el barbero:** solo nombre y servicio, sin teléfono. El contacto lo maneja la caja y se exponen menos datos personales (Ley 1581).
- **Qué días ve el barbero:** hoy y los próximos 7 días, solo sus citas, para organizarse sin ver la agenda de otros.
- **Roles para elegir:** al agregar una persona, el rol se elige de una lista que sale de un catálogo único; un rol nuevo en el futuro no obliga a rehacer la pantalla.
- **Desde cuándo el barbero puede avisar:** 15 minutos después de la hora de la cita, para dar margen al que llega un poco tarde.
- **Tope del descuento puntual del administrador:** lo configura cada dueño, con un valor sugerido (por ejemplo, 20 %). Por encima, solo el dueño.
- **Anular un cobro:** recomendado solo para el dueño, o para el administrador únicamente el mismo día. Es donde más se presta para errores o abusos.
- **Resultados de promociones:** apagados para el administrador por defecto; el dueño puede encenderlos. Muestran usos, dinero descontado, dinero cobrado y clientes nuevos, y sirven para decidir si una promoción vale la pena: una decisión del dueño. Además dejan ver parte de los ingresos, y la línea de descuentos puntuales es el control del dueño sobre la caja. El dueño los ve con los descuentos puntuales separados por persona. El administrador sí ve siempre las promociones activas con su frase y los usos que les quedan, porque eso le sirve para atender.
- **Días libres de un barbero:** el administrador puede marcar que un barbero no vino hoy; el horario fijo lo cambia solo el dueño.

### R8. Centro de notificaciones del panel (depende de R7)
- Problema: cuando el dueño activa, pausa o apaga una promoción, nadie más se entera. El empleado solo la descubre si abre la lista o cuando la hoja de cobro la sugiere, y no puede anticiparla con los clientes.
- En el panel hay un centro de notificaciones (por ejemplo, una campana con contador de no leídas). En el momento en que el dueño activa una promoción, el equipo ve un aviso: «Nueva promoción activa: Martes de barba · $5.000 menos en barba, solo los martes».
- También avisa cuando una promoción se pausa, se apaga o cambia sus condiciones, y cuando se enciende o apaga «Usar promociones».
- Cada persona marca sus avisos como leídos. El dueño no recibe aviso de sus propios cambios.
- Primera versión dentro del panel, sin depender de Meta ni de correo. Avisos por WhatsApp o correo, después (WhatsApp necesita plantilla aprobada).
- Hecho cuando: el dueño activa una promoción y el empleado, al abrir el panel, ve el aviso con la frase de resumen antes de que llegue el primer cliente que la usa.
- Avisos que salen de los roles de R7:
  - Al administrador: cuando un barbero avisa que su cliente no vino.
  - Al dueño: cuando el administrador da un descuento puntual grande o anula un cobro.
- Más adelante puede avisar otras cosas (citas nuevas, cancelaciones), pero empieza por las promociones.
- Anotado el 29 dic 2026, a pedido del dueño del proyecto.

### R9. Catálogo de servicios con imágenes por defecto
- Problema: cada barbería nueva escribe sus servicios desde cero y quedan sin imagen, aunque la app ya tiene fotos buenas para los servicios de la demo (`web/public/img/services/`: corte, barba, corte y barba).
- **Catálogo de servicios:** al configurar la barbería (y después en Servicios) el dueño elige de una lista de servicios comunes (corte, barba, corte y barba, cejas, diseño, tinte, etc.). Cada uno trae nombre, descripción corta, duración sugerida e imagen por defecto; el dueño solo ajusta precio y duración.
- **Imágenes por defecto:** corte, barba y corte y barba usan las imágenes que hoy tienen los servicios de la demo. Las de los demás servicios del catálogo las crea Codex con su herramienta de imágenes, en el mismo estilo de las actuales: foto realista de primer plano en barbería, fondo oscuro con luz cálida, sin rostros completos reconocibles, sin texto ni marcas, 1200×600 en WebP (unos 80 kB), guardadas en `web/public/img/services/`. Se revisan las capturas antes de aceptarlas. El dueño puede cambiar la imagen subiendo la suya, como hoy.
- **Servicios propios:** sigue existiendo «Crear servicio» para lo que no esté en el catálogo, con nombre, descripción, duración, precio e imagen opcional. Sin imagen, se muestra una imagen neutra en vez de un hueco.
- Hecho cuando: una barbería nueva agrega «Corte y barba» del catálogo con un toque y en la web de reservas aparece con su foto; y puede crear «Limpieza facial» aunque no esté en la lista.
- **Decidido (2 ene 2027):** el catálogo es una lista fija en el código para empezar; al agregar un servicio del catálogo se copia y queda libre para editarlo (nombre, descripción, duración, precio e imagen); los nombres son neutros, sin «para caballero» ni «para dama», y cada barbería los ajusta si quiere.
- **Lista inicial (15):** Corte, Barba, Corte y barba, Corte y diseño, Corte, barba y diseño, Corte infantil, Cejas, Diseño o líneas, Afeitado clásico con toalla, Tinte o mechas, Limpieza facial, Alisado o keratina, Manicure, Manicure con esmalte y Pedicure. Las imágenes de uñas muestran manos y pies de personas diferentes.
- **Prueba de imágenes:** Codex ya generó imágenes de referencia realistas para la página del producto (estudio crema, sin texto ni logos); su herramienta de imágenes sirve para este catálogo.
- Anotado el 2 ene 2027, a pedido del dueño del proyecto.

### R10. Agregar extras a una cita
- Problema: cada cita tiene un solo servicio. Quien quiere corte y diseño, o corte, barba y cejas, solo puede reservarlo si la barbería creó ese combo. Con muchos servicios hay demasiadas mezclas para crearlas todas a mano. Mientras tanto, el catálogo de R9 trae los combos más pedidos (Corte y barba, Corte y diseño, Corte, barba y diseño).
- El cliente elige el servicio principal y después puede agregar extras («¿Algo más?»), por ejemplo diseño, cejas o barba. La cita suma duración y precio, y los horarios libres se calculan con el tiempo total. La barbería decide qué servicios se ofrecen como extra.
- Toca: cómo se guarda la cita (necesita migración), la web de reservas, el flujo de WhatsApp, la agenda y el detalle de la cita en el panel, el cobro, las promociones (a qué servicio aplica un descuento) y los avisos.
- Hecho cuando: un cliente reserva «Corte + Diseño + Cejas» en una sola cita por la web y por WhatsApp; el barbero la ve como una cita con la duración total, y el cobro muestra cada servicio con su precio.
- Por decidir: qué pasa si un barbero hace el servicio principal pero no un extra; cómo conviven los extras con los combos que ya existen; si los extras cuentan para la tarjeta de sellos.
- Anotado el 2 ene 2027, a pedido del dueño del proyecto.

## Antes de construir
- Guardar historial y cumpleaños son datos personales (Ley 1581): pedir autorización y actualizar la política de privacidad.
- Enviar el enlace de calificación por WhatsApp fuera de las 24 horas necesita una plantilla aprobada por Meta.
- R2 a R5 necesitan saber cuándo un servicio se realizó de verdad, no solo que se agendó.

## Decisiones (26 dic 2026, por lógica; confirmar con ella cuando se pueda)
1. Al usar el premio, los sellos vuelven a cero.
2. Los sellos vencen a los 12 meses por defecto; cada barbería lo cambia o lo quita.
3. Los descuentos no se suman: se aplica el mayor. Cada barbería puede permitir sumarlos.
4. "Referido" es el barbero que atendió al cliente (interpretación del dueño del proyecto).
5. Una visita da un sello, aunque sea un combo.
6. Los descuentos los da el dueño o el administrador (ver roles en R7).

Referencias: otros programas reinician la tarjeta al canjear ([StampMe](https://www.stampme.com/case-studies/seven-hair-body)) y dejan configurar cuántos sellos se necesitan ([Booksy](https://biz.booksy.com/features/digital-loyalty-cards)). No se encontró una regla común sobre sumar descuentos.
