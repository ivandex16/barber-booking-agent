-- Fase 4 del plan SaaS: cada barbero tiene su horario y sus ausencias.
-- Antes: horario fijo para todos (9:00–19:00, en el código) + los días de cada barbero (barbers.work_days).
-- Ahora:
--   - barber_hours: tramos por día de la semana. Varios por día (ej. 9–12 y 14–19, con almuerzo en medio).
--   - barber_time_off: ausencias con fecha y hora (vacaciones, cita médica, "salgo temprano").
--   - barbers.active: un barbero desactivado ya no se ofrece, pero conserva su historial de citas.
-- Los días de trabajo (workDays) y el horario de la barbería ya no se guardan: se calculan de barber_hours.

ALTER TABLE barbers ADD COLUMN active BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE barber_hours (
  shop_id    UUID NOT NULL,
  barber_id  TEXT NOT NULL,
  weekday    SMALLINT NOT NULL CHECK (weekday BETWEEN 0 AND 6), -- 0 = domingo ... 6 = sábado
  start_min  SMALLINT NOT NULL,                                 -- minutos desde las 00:00 (9:30 = 570)
  end_min    SMALLINT NOT NULL,
  CHECK (start_min >= 0 AND end_min <= 1440 AND start_min < end_min),
  CHECK (start_min % 5 = 0 AND end_min % 5 = 0),
  PRIMARY KEY (shop_id, barber_id, weekday, start_min),
  FOREIGN KEY (shop_id, barber_id) REFERENCES barbers (shop_id, id) ON DELETE CASCADE,
  -- Dos tramos del mismo barbero el mismo día no pueden pisarse (9–13 y 12–15 no; 9–12 y 12–15 sí).
  CONSTRAINT barber_hours_no_overlap
    EXCLUDE USING gist (shop_id WITH =, barber_id WITH =, weekday WITH =, int4range(start_min, end_min) WITH &&)
);

-- Lo que había: cada día de work_days, de 9:00 a 19:00 (el horario fijo de antes). La demo queda igual.
INSERT INTO barber_hours (shop_id, barber_id, weekday, start_min, end_min)
SELECT b.shop_id, b.id, d, 540, 1140 FROM barbers b, unnest(b.work_days) AS d;

ALTER TABLE barbers DROP COLUMN work_days;

CREATE TABLE barber_time_off (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shop_id    UUID NOT NULL,
  barber_id  TEXT NOT NULL,
  start_at   TIMESTAMPTZ NOT NULL,
  end_at     TIMESTAMPTZ NOT NULL,
  reason     TEXT CHECK (reason IS NULL OR char_length(reason) <= 120),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (end_at > start_at),
  FOREIGN KEY (shop_id, barber_id) REFERENCES barbers (shop_id, id) ON DELETE CASCADE
);
CREATE INDEX barber_time_off_lookup_idx ON barber_time_off (shop_id, barber_id, start_at);

-- Igual que el resto de datos de una barbería: RLS (db/05-rls.sql).
GRANT SELECT, INSERT, UPDATE, DELETE ON barber_hours, barber_time_off TO app_user;
ALTER TABLE barber_hours    ENABLE ROW LEVEL SECURITY;
ALTER TABLE barber_time_off ENABLE ROW LEVEL SECURITY;
CREATE POLICY shop_isolation ON barber_hours
  USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());
CREATE POLICY shop_isolation ON barber_time_off
  USING (shop_id = current_shop_id()) WITH CHECK (shop_id = current_shop_id());
