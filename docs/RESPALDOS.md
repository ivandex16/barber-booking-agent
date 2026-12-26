# Copias de seguridad y recuperación (SEC-07)

Neon solo permite volver **6 horas** atrás en el plan gratis. Para lo demás están estas copias.

## Lo que necesitas guardado aparte
En un gestor de contraseñas: la **clave de la copia**, `MFA_KEY` y `WHATSAPP_TOKEN_KEY`. Sin la primera no se abre la copia; sin las otras dos, los segundos pasos y los tokens de WhatsApp restaurados no se pueden leer.

## Sacar una copia (cada semana y antes de una migración)
Con Docker Desktop abierto, en PowerShell, desde la carpeta del proyecto:

```powershell
docker compose up -d db
$env:DATABASE_URL = Read-Host -MaskInput "Cadena de conexion de Neon"
npm run db:respaldo
```

La cadena está en Neon → el proyecto → **Connect**: elige la rama (`production` para la demo, `develop` para el SaaS). Se pega en la terminal, **nunca en un chat ni en un archivo del proyecto**.

La copia queda cifrada en `C:\Users\<tu usuario>\respaldos-filo`. Sube una a otro lugar (un disco externo o tu nube): va cifrada.

## Comprobar que sirve
Una copia que no se ha restaurado no cuenta.

```powershell
npm.cmd run db:probar-copia -- --archivo "C:\Users\<tu usuario>\respaldos-filo\filo-….bak"
```

La restaura en tu base local, compara las filas tabla por tabla y la borra. Debe terminar con **"La copia se restaura y están todas las filas."**

**En Windows usa `npm.cmd`** cuando el comando lleve `--`: PowerShell se lo come con `npm` y sale `Unknown cli flag`.

Son normales 2 errores ignorados de `pg_restore` sobre `cloud_admin` y `neon_superuser`: son permisos propios de Neon que tu base local no tiene.

Al terminar, quita la cadena de Neon de esa terminal: `Remove-Item Env:DATABASE_URL`.

## Recuperación real
1. **No borres nada** de la base dañada: sirve para saber qué pasó.
2. Si el daño tiene menos de 6 horas, usa primero la restauración de Neon (**Restore** en la consola): pierdes menos datos.
3. Si no: en Neon crea una **base nueva y vacía** en la misma rama (**Databases → New database**, por ejemplo `recuperada`).
4. Restaura en ella:

```powershell
$env:DATABASE_URL_DESTINO = Read-Host -MaskInput "Cadena de conexion de la base NUEVA"
npm.cmd run db:restaurar -- --archivo "ruta de la copia"
```

5. En Render cambia `DATABASE_URL` por la de la base nueva. No cambies `MFA_KEY` ni `WHATSAPP_TOKEN_KEY`.
6. Comprueba `/health`, `/catalog` y entra al panel.
7. Anota en `BITACORA.md` qué pasó y qué datos quedaron fuera (lo creado después de la copia).

## Lo que no cubre
- Las fotos y logos subidos (Neon Object Storage).
- Las variables de entorno de Render y Vercel.
- Copias automáticas: hoy se sacan a mano.
