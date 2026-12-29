-- R2, parte 9. Los permisos de la 05 y la 18 se concedieron sobre toda la tabla.
ALTER TABLE appointments
  ADD COLUMN offered_promotion_id UUID,
  ADD COLUMN offered_promotion_summary TEXT,
  ADD COLUMN offered_discount_cop INT,
  ADD CHECK (num_nonnulls(offered_promotion_id, offered_promotion_summary, offered_discount_cop) IN (0, 3)),
  ADD CHECK (offered_discount_cop BETWEEN 1 AND price_cop),
  ADD FOREIGN KEY (shop_id, offered_promotion_id) REFERENCES promotions (shop_id, id);
