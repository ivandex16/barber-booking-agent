-- Defensa final contra citas cruzadas: aunque dos reservas lleguen al mismo tiempo
-- y las dos pasen hayCruce, Postgres no deja guardar la segunda (error 23P01).
-- Docker ejecuta este archivo después de 01-schema.sql (orden alfabético).

-- btree_gist deja mezclar en un mismo índice GiST un "=" sobre texto (barber_id)
-- con un "&&" (se solapan) sobre rangos de tiempo.
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- ---------------------------------------------------------------------------
-- TODO(ivan): restricción EXCLUDE
-- ---------------------------------------------------------------------------
-- Una EXCLUDE dice: "no puede haber DOS filas donde TODAS estas comparaciones den true".
-- Forma general:
--   ALTER TABLE tabla
--     ADD CONSTRAINT nombre
--     EXCLUDE USING gist (columna1 WITH operador1, expresion2 WITH operador2)
--     WHERE (condicion);
--
-- Lo que necesitas:
--   - nombre: appointments_no_overlap
--   - mismo barbero:       barber_id WITH =
--   - horarios que se cruzan: tstzrange(start_at, end_at) WITH &&
--       tstzrange(a, b) es el rango [a, b): incluye el inicio y NO el fin,
--       así 10:00-10:30 y 10:30-11:00 NO se solapan (igual que tu hayCruce).
--   - solo citas activas: WHERE (status = '...')
--
-- Pista para probar en psql: SELECT tstzrange('2026-12-01 10:00-05', '2026-12-01 10:30-05')
--                                && tstzrange('2026-12-01 10:30-05', '2026-12-01 11:00-05');  -- false
