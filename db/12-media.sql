-- Fase 5c del plan SaaS: fotos de barberos y servicios, y logo de la barbería, subidas desde el panel.
-- barbers.photo_url y services.image_url ya existen (db/03-whatsapp.sql); falta el logo.
-- Las imágenes viven en Neon Object Storage (o en una carpeta local en desarrollo): aquí solo va su URL.

ALTER TABLE shops ADD COLUMN logo_url TEXT CHECK (logo_url IS NULL OR char_length(logo_url) <= 500);

ALTER TABLE barbers  ADD CONSTRAINT barbers_photo_url_len  CHECK (photo_url IS NULL OR char_length(photo_url) <= 500);
ALTER TABLE services ADD CONSTRAINT services_image_url_len CHECK (image_url IS NULL OR char_length(image_url) <= 500);

-- app_user (withShop) puede cambiar el logo, como los demás datos de Ajustes.
GRANT UPDATE (logo_url) ON shops TO app_user;
