-- R3, parte 1. Los permisos de la 22 se concedieron sobre toda la tabla.
ALTER TABLE appointment_charges
  ADD COLUMN manual_reason TEXT CHECK (char_length(manual_reason) BETWEEN 3 AND 120),
  ADD CHECK (manual_reason IS NULL OR promotion_id IS NULL),
  ADD CHECK (manual_reason IS NULL OR discount_cop > 0);
