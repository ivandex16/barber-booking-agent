-- Defensa final contra citas cruzadas: aunque dos reservas lleguen al mismo tiempo
-- y las dos pasen hayCruce, Postgres no deja guardar la segunda (error 23P01).
-- Docker ejecuta este archivo después de 01-schema.sql (orden alfabético).

-- btree_gist deja mezclar en un mismo índice GiST un "=" sobre texto (barber_id)
-- con un "&&" (se solapan) sobre rangos de tiempo.
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- "No puede haber dos citas ACTIVAS donde el barbero sea igual (=) Y los horarios se solapen (&&)."
-- Postgres compara cada cita nueva contra las existentes. tstzrange(a, b) es [a, b):
-- 10:00-10:30 y 10:30-11:00 no se solapan, igual que en hayCruce.
ALTER TABLE appointments
    ADD CONSTRAINT appointments_no_overlap
    EXCLUDE USING gist ( barber_id WITH =, tstzrange(start_at, end_at)
    WITH &&)
    WHERE ( status = 'booked');
