-- SEC-10: una sesión del panel se cierra si pasan varios días sin usarla (el plazo está en auth.service.ts).
-- Aditiva: solo agrega una columna. Las sesiones ya abiertas cuentan como usadas al aplicarla.

ALTER TABLE owner_sessions ADD COLUMN last_seen_at TIMESTAMPTZ NOT NULL DEFAULT now();
