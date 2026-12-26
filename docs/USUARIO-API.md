# La API con un usuario limitado (SEC-04)

La API entra a la base como `api_user`: lee y escribe filas, pero no puede crear, borrar ni vaciar tablas, cambiar permisos ni apagar RLS. El dueño (`neondb_owner`) queda para migraciones, copias y consultas tuyas.

## Activarlo en una rama de Neon (una sola vez)
1. Aplica `db/18-api-user.sql`. El usuario queda sin poder entrar (`NOLOGIN`).
2. Ponle una contraseña temporal al azar, que nadie ve (Neon no deja generar una si no tiene ninguna):
   ```sql
   DO $$ BEGIN EXECUTE format('ALTER ROLE api_user PASSWORD %L', 'Tmp-' || gen_random_uuid() || '-Zq9!'); END $$;
   ```
3. En Neon: elige la rama → **Roles** → `api_user` → **Reset password**. Copia la contraseña que muestra y guárdala en tu gestor. **No la pegues en un chat ni en un archivo del proyecto.**
4. Activa el acceso:
   ```sql
   ALTER ROLE api_user LOGIN;
   ```
5. En Neon → **Connect**: elige la rama y el rol `api_user`, y copia la cadena.
6. En Render → el servicio → **Environment**: **guarda primero el valor actual de `DATABASE_URL`** y pon la cadena nueva.
7. Comprueba `/health`, `/catalog`, entra al panel, crea y cancela una cita.

## Volver atrás
Pon otra vez en `DATABASE_URL` la cadena de `neondb_owner`. La migración no le quita nada al dueño.

## A tener en cuenta
- `npm run db:migrate` y `db:respaldo` usan la cadena del **dueño**, no la de `api_user`.
- Una tabla nueva con RLS necesita su política `api_all` (hay una prueba que lo exige).
- Cada rama de Neon tiene sus propios usuarios y contraseñas: `production` se activa aparte.
- Límite: quien explote la API todavía puede leer y cambiar datos; no puede destruir la estructura.
