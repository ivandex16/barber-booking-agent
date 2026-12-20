-- Fase 7a del plan SaaS: alta guiada de una barbería nueva.
-- setup_done_at vacío = la barbería se acaba de registrar y el panel la lleva al asistente de bienvenida
-- (datos, barberos, servicios y horario). Las que ya existían (la demo) se marcan como listas.

ALTER TABLE shops ADD COLUMN setup_done_at TIMESTAMPTZ;
UPDATE shops SET setup_done_at = created_at;

-- app_user (withShop) lo marca al terminar el asistente, en la misma transacción que crea barberos y servicios.
GRANT UPDATE (setup_done_at) ON shops TO app_user;
