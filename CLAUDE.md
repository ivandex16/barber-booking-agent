# Instrucciones para trabajar en este proyecto

SaaS de reservas para barberías (WhatsApp, web y panel). Node + TypeScript + Express + PostgreSQL con RLS; frontend en `web/`. Responde en español.

## Reglas
- Ramas desde `develop`; un PR por tema, con base `develop`, con título y descripción. Los merges los hace el dueño.
- **No tocar `main` ni Neon `production`:** de ahí vive la demo del portafolio.
- Migraciones: archivo nuevo en `db/`, aditivo. Preguntar antes de aplicarla; en Neon `develop` se anota en `schema_migrations` y va antes de desplegar el código.
- Toda tabla nueva de una barbería lleva `shop_id` y RLS, y permiso para `api_user` (ver `db/18-api-user.sql`).
- Nunca pegar secretos en el chat ni en capturas. Correos de prueba: `@example.invalid`.
- Decir qué se va a hacer antes de cambiar algo. Archivos con saltos CRLF.

## Permisos
**Puede sin preguntar:** leer código, editar archivos en su rama, correr pruebas y el Postgres local, hacer commit.

**Preguntar antes:** subir ramas (`push`), instalar dependencias, aplicar migraciones, cambiar variables de entorno o ajustes de Render, Vercel, Neon o Meta, y borrar archivos o ramas.

**Nunca:** hacer merge, `push --force`, tocar `main` o `production`, leer o mostrar el contenido de `.env`, enviar mensajes a clientes reales.

## Diseño (seguir el que ya existe)
- Web de reservas: `web/DESIGN.md` manda. Panel del dueño: referencia en `design/stitch/`.
- Colores, tamaños y radios solo con los tokens de `web/src/theme/themes.css`; debe verse bien en todos los temas.
- Reutilizar componentes: `web/src/panel/ui.tsx` en el panel y `web/src/components/` en la web. No crear variantes paralelas ni agregar librerías de interfaz.
- Móvil primero. Iconos solo de Lucide, sin emojis.
- Textos en español claro, sin tecnicismos.
- Antes de dar por lista una pantalla, mirarla en tamaño móvil y escritorio.
- Contratos y simulaciones (`web/src/mocks/`) se actualizan junto con la API.

## Comprobar
`npx tsc --noEmit`, `npm test` y `npm run build`. Las pruebas usan el Postgres local (`docker compose up -d`). Dos sesiones a la vez necesitan bases distintas (`TEST_DATABASE_URL`).

## Documentar
Después de cada tarea: `docs/BITACORA.md`, `docs/ESTUDIO.md` y `PLAN-SAAS.md`. Lo que sigue está en `docs/REQUISITOS.md`.
