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
- El dueño o encargado pone un % a un servicio concreto, con motivo. Queda registrado.

### R4. Tarjeta del cliente
- La app muestra "lleva 2 de 6". Si el cliente olvida la tarjeta física, manda la app.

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
- Si hace falta un rol intermedio («encargado»: por ejemplo, dar descuentos puntuales sin administrar la barbería), se decide aquí.
- Hecho cuando: un empleado entra con su propia cuenta, cobra y atiende la agenda, y el dueño puede quitarle el acceso.
- Anotado el 29 dic 2026, al planear R3.

### R8. Centro de notificaciones del panel (depende de R7)
- Problema: cuando el dueño activa, pausa o apaga una promoción, nadie más se entera. El empleado solo la descubre si abre la lista o cuando la hoja de cobro la sugiere, y no puede anticiparla con los clientes.
- En el panel hay un centro de notificaciones (por ejemplo, una campana con contador de no leídas). En el momento en que el dueño activa una promoción, el equipo ve un aviso: «Nueva promoción activa: Martes de barba · $5.000 menos en barba, solo los martes».
- También avisa cuando una promoción se pausa, se apaga o cambia sus condiciones, y cuando se enciende o apaga «Usar promociones».
- Cada persona marca sus avisos como leídos. El dueño no recibe aviso de sus propios cambios.
- Primera versión dentro del panel, sin depender de Meta ni de correo. Avisos por WhatsApp o correo, después (WhatsApp necesita plantilla aprobada).
- Hecho cuando: el dueño activa una promoción y el empleado, al abrir el panel, ve el aviso con la frase de resumen antes de que llegue el primer cliente que la usa.
- Más adelante puede avisar otras cosas (citas nuevas, cancelaciones), pero empieza por las promociones.
- Anotado el 29 dic 2026, a pedido del dueño del proyecto.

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
6. Los descuentos los da el dueño o encargado.

Referencias: otros programas reinician la tarjeta al canjear ([StampMe](https://www.stampme.com/case-studies/seven-hair-body)) y dejan configurar cuántos sellos se necesitan ([Booksy](https://biz.booksy.com/features/digital-loyalty-cards)). No se encontró una regla común sobre sumar descuentos.
