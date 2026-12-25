# Despliegue

Tres servicios con plan gratis, cada uno con lo que mejor hace:

| Pieza | Dónde | Notas del plan gratis |
|---|---|---|
| Base de datos (PostgreSQL) | **Neon** | Se apaga sola tras unos minutos sin uso y despierta en la siguiente consulta. Sin tarjeta. |
| API + webhook de WhatsApp | **Render** (Docker, `render.yaml`) | Se duerme tras 15 min sin tráfico; la primera petición después tarda ~1 min. |
| Web de reservas | **Vercel** (`web/vercel.json`) | Sitio estático. Las llamadas a `/api/*` se reenvían a Render (sin CORS). |

```
celular ──► Vercel (web) ──/api/*──► Render (API) ──► Neon (Postgres)
WhatsApp ──► Meta ──webhook──────────► Render (API) ──► Gemini
```

Orden: **Neon → Render → Vercel → conectar Render y Vercel → (después) Meta**.

---

## 1. Neon (base de datos)

1. Entra a **neon.com** → *Sign up* con tu cuenta de GitHub.
2. Crea un proyecto: nombre `barberia`, **Postgres 18** (o la más nueva que ofrezca; en local usamos la 18), región **AWS US East 2 (Ohio)** (la misma que Render en `render.yaml`).
3. En *Connect* copia la **cadena de conexión** (empieza por `postgres://` y termina en `?sslmode=require`). Es un secreto: no la pegues en el chat ni en el repositorio.
4. Crea las tablas desde tu PC:
   ```powershell
   $env:DATABASE_URL="<la cadena de Neon>"; npm run db:migrate
   Remove-Item Env:DATABASE_URL    # para que tu API local siga usando Docker
   ```
   Debe mostrar ✅ para `01-schema.sql`, `02-no-overlap.sql` y `03-whatsapp.sql`.
   El script lleva la cuenta en la tabla `schema_migrations`: si lo corres otra vez, no repite nada.

## 2. Render (API)

1. Entra a **render.com** → *Sign up* con GitHub.
2. *New* → **Blueprint** → elige el repositorio `barber-booking-agent` y la rama que vas a desplegar.
3. Render lee `render.yaml` y crea el servicio **filo-barber-api** (Docker, plan Free). Te pide los valores secretos:
   - `DATABASE_URL`: la cadena de Neon.
   - `GEMINI_API_KEY`: tu clave de Gemini.
   - `PUBLIC_WEB_URL`: déjalo vacío por ahora (lo llenas en el paso 4).
   - Los `WHATSAPP_*`: vacíos por ahora (paso 5).
4. Espera el primer despliegue (construye la imagen Docker, unos minutos).
5. Prueba: abre `https://<tu-servicio>.onrender.com/health` → debe responder `{"status":"ok"}`.
   Y `https://<tu-servicio>.onrender.com/catalog` → los barberos y servicios.

> Si Render le pone otro nombre al servicio (porque `filo-barber-api` ya existe), anota la dirección real: hay que ponerla en `web/vercel.json` (paso 4).

## 3. Vercel (web)

1. Entra a **vercel.com** → *Sign up* con GitHub.
2. *Add New* → **Project** → importa `barber-booking-agent`.
3. **Root Directory: `web`** (importante). Framework: Vite (lo detecta solo).
4. Variables de entorno: `VITE_USE_MOCKS` = `false`. (`VITE_THEME` y `VITE_WHATSAPP_NUMBER` son opcionales.)
5. *Deploy*.

`web/vercel.json` ya trae lo necesario:
- `installCommand`: instala la web **y** las dependencias de producción de la raíz, porque la web usa el contrato (`src/api/contract.ts`) y su `zod`.
- `rewrites`: `/api/*` → la API en Render, y cualquier otra ruta (ej. `/reservar`) → `index.html`.
- `x-vercel-enable-rewrite-caching: 0`: que Vercel nunca guarde en caché respuestas de la API (horarios y sesiones cambian).

## 4. Conectar Render y Vercel

1. En **Render** → tu servicio → *Environment* → `PUBLIC_WEB_URL` = la dirección de Vercel (ej. `https://barber-booking-agent.vercel.app`, sin `/` al final). Guarda: Render vuelve a desplegar.
2. Si la dirección de Render no es `https://filo-barber-api.onrender.com`, cámbiala en `web/vercel.json`, haz commit y push: Vercel vuelve a desplegar.
3. Prueba de punta a punta sin WhatsApp:
   ```powershell
   $env:DATABASE_URL="<la cadena de Neon>"; $env:PUBLIC_WEB_URL="https://<tu-web>.vercel.app"
   npx tsx scripts/new-session.ts 3001234567 "Mateo"
   Remove-Item Env:DATABASE_URL, Env:PUBLIC_WEB_URL
   ```
   Abre el enlace que imprime **en tu celular** y reserva. La primera carga puede tardar ~1 min si Render estaba dormido.

## 5. WhatsApp (cuando tengas la clave secreta de la app)

1. En **Render** → *Environment*: `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_VERIFY_TOKEN` (una palabra que inventas) y `WHATSAPP_APP_SECRET` (developers.facebook.com → tu app → Configuración de la app → Básica).
2. En **Meta** → tu app → WhatsApp → *Configuración* → Webhook:
   - URL: `https://<tu-servicio>.onrender.com/webhook/whatsapp`
   - Token de verificación: el mismo `WHATSAPP_VERIFY_TOKEN`.
   - *Verificar y guardar* → suscribirse a **messages**.
3. Escríbele "hola" al número desde tu celular.

> El token de prueba de Meta dura 24 h. Para algo estable, un token permanente con un *usuario del sistema* (ver `PLAN-WHATSAPP.md`).
> Con el plan Free de Render, si nadie escribió en 15 min, el primer mensaje tarda ~1 min en responderse (Meta reintenta si hace falta).

## 6. Demo pública del chat

Para que cualquiera pruebe el bot sin WhatsApp real (portafolio):

1. En **Render**, `WHATSAPP_SIMULATOR=demo` (ya viene en `render.yaml`). Opcional: `DEMO_AGENT_DAILY_TURNS` (por defecto 300).
2. En **Vercel**, `VITE_DEMO_CHAT_URL=/api/dev/whatsapp` y volver a desplegar: aparece el botón *Probar el chat de WhatsApp (demo)* cuando alguien entra sin enlace.
3. Prueba: abre `https://<tu-web>.vercel.app/api/dev/whatsapp` y escribe "hola".

Cada visitante recibe un celular inventado (`399…`) y solo ve su conversación. Hay límites de mensajes y un tope diario de Gemini; las citas de prueba se borran solas en un día. Si configuras el WhatsApp real (paso 5), la demo se apaga sola. Detalles en `BITACORA.md` → "Demo pública del chat".

## Qué NO se despliega

- El **simulador de desarrollo** (`WHATSAPP_SIMULATOR=true`): con `NODE_ENV=production` nunca se activa. La demo pública (`=demo`) es otro modo, con identidad por cookie y límites.
- `.env` y los secretos: viven solo en los paneles de Render y Vercel.

## Si algo falla

| Síntoma | Dónde mirar |
|---|---|
| `/health` da 500 | Render → *Logs*: casi siempre `DATABASE_URL` mal copiada o sin `?sslmode=require` |
| La web carga pero dice "Sin conexión" | La dirección de Render en `web/vercel.json`; Render dormido (espera 1 min y recarga) |
| Vercel falla al construir con "Cannot find module 'zod'" | Que la *Root Directory* sea `web` y que `installCommand` venga de `web/vercel.json` |
| `/reservar` da 404 en Vercel | El rewrite `/(.*)` → `/index.html` de `web/vercel.json` |

## 7. El SaaS (rama `develop`) aparte de la demo

Mientras el SaaS no reemplace la demo, hay dos versiones publicadas:

| | Demo (`main`) | SaaS (`develop`) |
|---|---|---|
| Web | https://filo-barber-psi.vercel.app | https://filo-barber-saas.vercel.app |
| API | Render `filo-barber-api-f5ml` | Render `filo-barber-saas-api` → https://filo-barber-saas-api.onrender.com |
| Base de datos | Neon `production` | Neon `develop` |
| WhatsApp | simulador público | número real de Meta (webhook `…/webhook/whatsapp`) |

- **Vercel**: es el mismo proyecto `filo-barber`. El dominio `filo-barber-saas.vercel.app` está asignado a la rama `develop`, así que cada merge a `develop` lo actualiza.
- **`web/vercel.json` en `develop`** apunta `/api` a la API del SaaS. Cuando `develop` pase a `main`, la demo pasará a usar esa API (es lo que se quiere cuando el SaaS reemplace la demo).
- **Render `filo-barber-saas-api`**: Docker, rama `develop`, plan free (duerme tras 15 min sin uso; el primer mensaje tarda ~1 min en despertarla).
- Variables del servicio (los secretos se pegan solo en el panel de Render):
  - Ya puestas: `NODE_ENV`, `WHATSAPP_SIMULATOR=false`, `WHATSAPP_API_VERSION`, `GEMINI_MODEL`, `AWS_REGION`, `AWS_ENDPOINT_URL_S3`, `MEDIA_BUCKET`, `PUBLIC_WEB_URL`.
  - Secretos: `DATABASE_URL` (Neon `develop`), `GEMINI_API_KEY`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_TOKEN_KEY` (botón *Generate* de Render), `MFA_KEY` (también con *Generate*; cifra el segundo paso de los dueños, ver `db/15-mfa.sql`), `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`.
- El webhook de Meta apunta a `https://filo-barber-saas-api.onrender.com/webhook/whatsapp` (ver `docs/WHATSAPP-META.md`).

## 8. Límite de peticiones y `TRUST_PROXY`

La API limita por IP y con un techo global las rutas caras (`/auth/*`, `/slots`, `/sessions/*`; ver `src/api/rate-limit.ts`). Para saber la IP del cliente cuenta los proxies desde la derecha del `X-Forwarded-For`: la variable **`TRUST_PROXY`** (por defecto `1`, el balanceador de Render).

- Medido en producción (22 dic 2026): por los rewrites de Vercel el `X-Forwarded-For` trae **4 entradas** (`cliente, dos saltos de Vercel, un salto de Cloudflare/Render`) y directo a Render trae **3**. Los saltos intermedios **cambian de una petición a otra**, así que con `TRUST_PROXY=1` o `2` cada petición caía en un contador distinto y el límite por IP nunca cortaba.
- Con **`TRUST_PROXY=4`** el servidor llega a la primera entrada, que es la IP real del cliente y es estable. Es el valor que usa `filo-barber-saas-api`.
- Cómo verificarlo: en el navegador (Vercel pone un desafío antibots que bloquea `curl`), 13 logins con correos inventados distintos contra `/api/auth/login`: del 1 al 10 dan 401 y desde el 11 dan 429. Desde otra red (datos del celular) el primer intento no debe dar 429.
- Si Vercel cambia el número de saltos hay que repetir la prueba. Directo a Render la primera entrada la puede inventar el cliente: ahí solo protege el techo global.
- El límite vive en memoria: se reinicia cuando Render duerme o reinicia el servicio.
