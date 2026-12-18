-- Fase 5b del plan SaaS: datos de la barbería y su marca, editables desde el panel (Ajustes).
-- Antes vivían en el código de la web (config.ts) y en variables de entorno del bot (BARBERSHOP_*).
-- Son datos públicos (la web de reservas y el bot los muestran), por eso van en shops, que no tiene RLS.

ALTER TABLE shops
  ADD COLUMN address    TEXT CHECK (address IS NULL OR char_length(address) <= 160),
  ADD COLUMN maps_url   TEXT CHECK (maps_url IS NULL OR (maps_url ~ '^https://' AND char_length(maps_url) <= 500)),
  -- Teléfono de la barbería: celular (3xx…) o fijo nuevo de Colombia (60x…), 10 dígitos.
  ADD COLUMN phone      TEXT CHECK (phone IS NULL OR phone ~ '^(3|60)[0-9]{8,9}$' AND char_length(phone) = 10),
  ADD COLUMN whatsapp   TEXT CHECK (whatsapp IS NULL OR whatsapp ~ '^3[0-9]{9}$'),
  -- Usuarios de redes, sin @ ni enlace.
  ADD COLUMN instagram  TEXT CHECK (instagram IS NULL OR instagram ~ '^[A-Za-z0-9._]{1,30}$'),
  ADD COLUMN tiktok     TEXT CHECK (tiktok IS NULL OR tiktok ~ '^[A-Za-z0-9._]{2,24}$'),
  ADD COLUMN about      TEXT CHECK (about IS NULL OR char_length(about) <= 280),
  -- Horario en palabras ("Martes a sábado, 9 a. m. a 7 p. m. · Domingos con cita"). Vacío = se arma solo con los horarios de los barberos.
  ADD COLUMN hours_note TEXT CHECK (hours_note IS NULL OR char_length(hours_note) <= 120),
  -- Tema de colores de la web de reservas (los de web/src/theme/themes.css).
  ADD COLUMN theme      TEXT NOT NULL DEFAULT 'mafia' CHECK (theme IN ('mafia', 'oro', 'menta', 'electrico', 'clasico')),
  ADD CONSTRAINT shops_name_len CHECK (char_length(name) <= 60);

-- La demo: lo que antes decían las variables BARBERSHOP_* por defecto.
UPDATE shops SET address = 'Calle 30 # 8-15, Getsemaní, Cartagena (dirección ficticia)' WHERE slug = 'filo';

-- app_user (el que usa la API dentro de withShop) puede cambiar estos datos, no el slug ni el contador.
GRANT UPDATE (name, address, maps_url, phone, whatsapp, instagram, tiktok, about, hours_note, theme) ON shops TO app_user;
