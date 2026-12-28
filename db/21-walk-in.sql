-- R1, parte 8. Cliente de paso: citas del panel sin celular. No cambia filas.
ALTER TABLE appointments ALTER COLUMN client_phone DROP NOT NULL;
