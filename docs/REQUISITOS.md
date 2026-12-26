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

### R2. Promociones que configura cada barbería
El dueño las crea, cambia y apaga desde el panel, **sin depender del desarrollador**. Tres tipos:

| Tipo | Qué configura | Valor inicial propuesto |
|---|---|---|
| Sellos | visitas necesarias, % de premio, vigencia | 6 visitas, 50 %, 12 meses desde el primer sello |
| Cumpleaños | % y cuántos días antes y después vale | apagada; el dueño elige el % |
| Temporada | nombre, %, servicios, fechas y días de la semana | apagada |

- Hecho cuando: el dueño cambia "6 visitas" por "8" y la app lo aplica sin tocar código.
- Cambiar una promoción no altera cobros ya hechos ni borra sellos ganados.
- La app sugiere el descuento y dice el motivo; quien cobra lo confirma.

### R3. Descuento puntual
- El dueño o encargado pone un % a un servicio concreto, con motivo. Queda registrado.

### R4. Tarjeta del cliente
- La app muestra "lleva 2 de 6". Si el cliente olvida la tarjeta física, manda la app.

### R5. Calificación después del servicio
- Al terminar, el cliente recibe un enlace por WhatsApp para calificar su experiencia.
- El dueño ve las calificaciones.

### R6. Factura electrónica al correo (más adelante)
- Solo para quien la pide. En Colombia requiere integrarse con la facturación de la DIAN: se evalúa aparte.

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
