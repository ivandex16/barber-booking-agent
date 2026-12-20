# WhatsApp con Meta: configuración paso a paso

Guía de todo lo que se configuró en Meta para que el bot de la barbería reciba y responda mensajes de WhatsApp de verdad (diciembre de 2026, panel nuevo de Meta "por casos de uso"). Sirve para repetirlo, para producción y para conectar la barbería de un cliente.

> 🔐 **Secretos:** el **token de acceso** y la **clave secreta de la app** (App Secret) nunca van en el chat, en capturas, en GitHub ni en `web/.env`. Solo en el `.env` de la raíz (que está en `.gitignore`), en el panel de Render o, el token, en el panel de la barbería (se guarda cifrado).

---

## 0. Chuleta: cada llave, de dónde sale y dónde va

Si solo vas a leer una parte, que sea esta. **Ninguno de estos valores va en el chat, en capturas ni en GitHub.**

| Valor | Qué es (en una línea) | De dónde lo sacas | Dónde lo pegas | ¿Vence? / cómo se renueva |
|---|---|---|---|---|
| **Phone number ID** | El "ID" del número de WhatsApp (solo números, no es secreto) | Meta → caso de uso WhatsApp → **Paso 1. Pruébalo** | Panel de la app → **Ajustes → WhatsApp** | No vence |
| **Token de acceso temporal** | Llave para enviar mensajes. Solo para probar | Meta → **Paso 1** → *Generar token* (se ve una sola vez) | Panel → Ajustes → WhatsApp | **Vence en pocas horas.** No usarlo en producción |
| **Token permanente** (usuario del sistema `filo-bot`) | La misma llave, pero que no vence | business.facebook.com → **Configuración → Usuarios del sistema → filo-bot → Generar token** (caducidad *Nunca*, permisos `whatsapp_business_messaging` y `whatsapp_business_management`) | Panel → Ajustes → WhatsApp → *Cambiar número o token* | No vence. Si se pierde o se filtra: generar otro y pegarlo en el panel |
| **App Secret** (clave secreta de la app) | Con ella Meta firma cada mensaje; la API comprueba la firma | Meta → **Configuración de la app → Básica → Clave secreta → Mostrar** | `WHATSAPP_APP_SECRET` en el `.env` local **y** en Render | No vence. Si se cambia en Meta, actualizarla en los dos sitios |
| **Verify token** | Un texto que **tú inventas**; Meta lo usa una vez para comprobar que el webhook es tuyo | Lo inventas (ej. `filo-webhook-2026-algo`) | `WHATSAPP_VERIFY_TOKEN` en `.env` y Render **y** en Meta → Paso 2 → *Token de verificación* | No vence. Tiene que ser **idéntico** en los tres sitios |
| **WHATSAPP_TOKEN_KEY** | Llave del servidor para cifrar los tokens que se pegan en el panel | La genera el servidor: en Render, botón **Generate**; en local ya está en el `.env` | `.env` local y Render (cada uno con la suya) | **Nunca la cambies:** si se pierde, hay que volver a pegar el token en el panel |
| **DATABASE_URL** (connection string) | Dirección de la base de datos con usuario y contraseña | Neon → rama **develop** → **Connect** → pestaña Postgres → formato *Connection string* | Render (servicio del SaaS). En local queda la de Docker | Empieza por `postgresql://` y termina en `?sslmode=require`. **Sin comillas, sin `psql`** |
| **AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY** | Llaves del almacenamiento de fotos (Neon Object Storage) | Neon → rama **develop** → **Connect → Storage → .env** | `.env` local y Render | No vencen. Se pueden rotar desde Neon |

### ¿Qué hago si…?

| Situación | Qué hacer |
|---|---|
| El bot dejó de responder de un día para otro | Casi siempre es el token: si era temporal, venció. Pon el **permanente** (fila de arriba) |
| Cambio la URL del webhook y no se activa "Verificar y guardar" | Borra los puntitos del **token de verificación** y escríbelo otra vez. Meta pide los dos campos de nuevo |
| Meta dice que no pudo validar el webhook | La API está dormida (Render gratis) o apagada. Abre `https://filo-barber-saas-api.onrender.com/health`, espera que responda y vuelve a intentar |
| Cambié de base de datos (Docker → Neon) | El número se conecta **por base de datos**: hay que volver a pegarlo en Ajustes → WhatsApp de esa versión |

---

## 1. Las piezas (qué es cada cosa)

| Pieza | Qué es | Dónde se ve | ¿Secreto? |
|---|---|---|---|
| **App de Meta** ("Filo barber") | El "programa" registrado en Meta que habla con la API de WhatsApp. ID: `1925734408591484` | developers.facebook.com → Mis apps | No |
| **Cuenta de WhatsApp Business** (WABA) | La cuenta que agrupa los números. "Identificador de la cuenta de mensajes" | Caso de uso → Paso 1 | No |
| **Número de teléfono** | El número que escribe y recibe. El de prueba: `+1 555 650 3353` | Caso de uso → Paso 1 | No |
| **Phone number ID** | El identificador de ese número para la API (solo números). El de prueba: `1632058353314048` | Caso de uso → Paso 1 | No |
| **Token de acceso** | La "llave" para enviar mensajes desde ese número. El temporal vence en **24 h** | Caso de uso → Paso 1 → Generar token (se muestra **una sola vez**) | **Sí** |
| **App Secret** (clave secreta de la app) | Con ella Meta **firma** cada mensaje que nos manda; la API verifica la firma | Configuración de la app → Básica → Mostrar | **Sí** |
| **Verify token** | Texto que inventamos; Meta lo repite una vez para comprobar que el webhook es nuestro | Lo inventas tú; va en `.env` y en Meta | Poco (pero no lo publiques) |
| **Webhook** | La dirección de nuestra API a la que Meta entrega los mensajes: `…/webhook/whatsapp` | Caso de uso → Paso 2 | No |

Cómo viaja un mensaje:

```
Cliente escribe "hola" ──► Meta ──(POST firmado)──► /webhook/whatsapp (nuestra API)
                                                        │  1. verifica la firma con el App Secret
                                                        │  2. lee metadata.phone_number_id → ¿de qué barbería es?
                                                        │  3. el bot de esa barbería responde
Cliente recibe la respuesta ◄── Meta ◄──(Graph API + token de ese número)──┘
```

---

## 2. Dónde está cada cosa en el panel nuevo de Meta

Meta reorganizó el panel por **casos de uso**. Los menús cambian seguido; esto es lo que había en diciembre de 2026:

1. **developers.facebook.com → Mis apps → Filo barber.**
2. Menú izquierdo → **Casos de uso** (ícono de lápiz) → "Conectarte con los clientes a través de WhatsApp" → **Personalizar**.
3. Adentro, el menú del caso de uso tiene:
   - **Paso 1. Pruébalo** → número de prueba, **Phone number ID**, **token de acceso**, lista **"Para"** (celulares de prueba).
   - **Paso 2: Configuración de producción** → **Configurar webhooks** (URL, verify token, campos) y números reales.
   - **Paso 3: Verificación del negocio** → para producción con clientes reales (fase 6b).
4. **Configuración de la app → Básica** (menú principal de la app) → **App Secret**, **URL de política de privacidad**, **categoría**, ícono.
5. **Publicar** (menú principal, debajo de "Pruebas") → requisitos y botón Publicar.

Atajos directos (cambia el ID si es otra app):

- Configuración de WhatsApp: `https://developers.facebook.com/apps/1925734408591484/whatsapp-business/wa-settings/`
- Publicar: `https://developers.facebook.com/apps/1925734408591484/go_live/`

---

## 3. Paso a paso (lo que hicimos)

### 3.1 Número de prueba, Phone number ID y token

1. Caso de uso de WhatsApp → **Paso 1. Pruébalo**.
2. Copia el **Phone number ID** (debajo del número de prueba).
3. **Generar token** → cópialo de una vez (Meta no lo vuelve a mostrar; si lo pierdes, generas otro).
4. En **"Para"**, agrega tu celular (+57…) y confírmalo con el código que llega por WhatsApp. El número de prueba **solo puede escribirle a máximo 5 celulares** de esa lista.
5. **Suscribir la cuenta de WhatsApp a la app** (una sola vez). Con el panel nuevo, Meta a veces no lo hace solo: el botón "Probar" del webhook funciona, pero los mensajes reales no llegan. En PowerShell, con un token válido:
   ```powershell
   $t = "PEGA_AQUI_EL_TOKEN"
   Invoke-RestMethod -Method Post -Uri "https://graph.facebook.com/v27.0/2034775957204042/subscribed_apps" -Headers @{ Authorization = "Bearer $t" }
   ```
   Debe responder `success : True`. (`2034775957204042` es el identificador de la cuenta de mensajes, en el Paso 1.) Para revisar si ya está suscrita, el mismo comando sin `-Method Post`: si sale vacío, falta.

### 3.2 Conectar el número en el panel de la barbería

1. Panel de la app → **Ajustes** → tarjeta **"WhatsApp de tu barbería"**.
2. Pega **Phone number ID** y **token** → **Conectar WhatsApp**.
3. La API le pregunta a Meta si sirven (`GET /<phone_number_id>`); si sí, guarda el token **cifrado** y muestra el número y el nombre verificado ("Test Number").

Requisito del servidor: `WHATSAPP_TOKEN_KEY` en `.env` (32+ caracteres, la llave para cifrar tokens). **No se cambia nunca**: si se pierde, cada barbería tiene que volver a pegar su token.

### 3.3 Variables del `.env` (raíz del proyecto)

```env
WHATSAPP_SIMULATOR=false          # true = simulador local; false = Meta real
WHATSAPP_VERIFY_TOKEN=un-texto-que-inventas
WHATSAPP_APP_SECRET=              # Configuración de la app → Básica → Clave secreta
WHATSAPP_API_VERSION=v27.0
WHATSAPP_TOKEN_KEY=               # llave para cifrar tokens (ya generada)
# Opcional: número de la demo para la barbería por defecto (si no está conectado en el panel)
WHATSAPP_PHONE_NUMBER_ID=
WHATSAPP_TOKEN=
```

Al arrancar la API (`$env:PORT=3002; npm run api`) debe decir:

```
WhatsApp: webhook de Meta en POST /webhook/whatsapp
```

Si dice **SIMULADOR** o **desactivado**, revisa `WHATSAPP_SIMULATOR`, `WHATSAPP_VERIFY_TOKEN` y `WHATSAPP_APP_SECRET`, y reinicia.

### 3.4 Exponer la API local con un túnel (solo para probar desde el PC)

Meta necesita una dirección en internet; `localhost` no le sirve.

```powershell
npx cloudflared tunnel --url http://localhost:3002
```

Da un link `https://algo.trycloudflare.com`. Gratis, sin cuenta, **cambia cada vez** que se abre (hay que actualizarlo en Meta) y muere al cerrar la terminal.

Prueba rápida: `https://algo.trycloudflare.com/webhook/whatsapp` en el navegador debe responder **Forbidden** (existe, pero solo le responde a Meta).

Para probar hacen falta **tres terminales**: API (`npm run api`), web (`npm run dev` en `web`) y túnel.

### 3.5 Configurar el webhook

1. Caso de uso → **Paso 2: Configuración de producción** → **Configurar webhooks**.
2. **URL de devolución de llamada:** `https://algo.trycloudflare.com/webhook/whatsapp`
3. **Token de verificación:** el `WHATSAPP_VERIFY_TOKEN` del `.env`. Si ya había uno guardado (se ve como ●●●●), **bórralo y escríbelo otra vez**: Meta no activa el botón si solo cambias la URL.
4. **Verificar y guardar** → en la terminal de la API aparece `[webhook] verificado por Meta`.
5. **Campos del webhook** → **`messages`** → **Suscritos** (sin esto no llega ningún mensaje).
6. Botón **Probar** de `messages`: manda un mensaje de ejemplo. En la terminal sale una línea nueva y luego "número que no es de ninguna barbería (123456123): ignorado" — **eso es correcto** (el número de prueba de Meta es inventado). Confirma que el camino Meta → túnel → API funciona.

### 3.6 Publicar la app

Mientras la app está **sin publicar**, Meta solo entrega los webhooks de prueba del panel, **no los mensajes reales** (por eso el primer "hola" no llegaba).

1. **Configuración de la app → Básica:**
   - **URL de la política de privacidad:** `https://filo-barber-psi.vercel.app/privacidad.html` (archivo `web/public/privacidad.html`, PR #43, en `main` porque Vercel publica `main`).
   - **Categoría:** "Negocios y páginas".
   - **Guardar cambios.**
2. **Publicar** → botón **Publicar**. No cuesta nada.

### 3.7 Probar

Desde el celular de la lista "Para", escribe **"hola"** a `+1 555 650 3353` (o abre `https://wa.me/15556503353`).

En la terminal de la API: `[webhook] text de 57321…` y en el celular, el saludo de la barbería con los botones.

> El enlace de reserva que manda el bot apunta a `PUBLIC_WEB_URL` (`http://localhost:5173` en local): **no abre en el celular**. Para probar en local, usa el chat (el agente agenda por mensajes).

---

## 4. Problemas comunes

| Síntoma | Causa | Solución |
|---|---|---|
| "Verificar y guardar" falla ("no se pudo validar") | La API o el túnel no están corriendo, el link cambió o el verify token no es igual | Revisa las 3 terminales; copia el token exacto, sin comillas |
| Verificado, pero el "hola" no aparece en la terminal | `messages` no está suscrito, o la app no está publicada | 3.5 punto 5 y 3.6 |
| Terminal: `[webhook] firma inválida: rechazado` | `WHATSAPP_APP_SECRET` no es el de esta app | Cópialo de nuevo (Configuración de la app → Básica) y reinicia la API |
| Terminal: `número que no es de ninguna barbería (…)` con TU número | El Phone number ID no está conectado en el panel (o se desconectó) | Ajustes → WhatsApp → Conectar |
| Llega a la terminal pero no responde; error 401 / "token" | El token temporal venció (24 h) | Genera otro en el Paso 1 → Ajustes → **Cambiar número o token** |
| Error de Meta "recipient not in allowed list" (131030) | Tu celular no está en la lista "Para" | Agrégalo en el Paso 1 |
| Panel: "el servidor todavía no está listo" (503) | Falta `WHATSAPP_TOKEN_KEY` | Agrégala al `.env` / Render y reinicia |
| Panel: "Meta no aceptó ese Phone number ID o ese token" | Copiado incompleto o token vencido | Genera otro y pégalo entero |
| Web local con errores `ECONNREFUSED` | La API está apagada | `$env:PORT=3002; npm run api` |

---

## 5. Producción: el SaaS publicado

### 5.1 Dónde vive cada cosa

| | Demo (`main`) | SaaS (`develop`) |
|---|---|---|
| Web | https://filo-barber-psi.vercel.app | https://filo-barber-saas.vercel.app (panel en `/panel/entrar`) |
| API | Render `filo-barber-api-f5ml` | Render `filo-barber-saas-api` → https://filo-barber-saas-api.onrender.com |
| Base de datos | Neon `production` | Neon `develop` |
| WhatsApp | simulador público | número de Meta, webhook `https://filo-barber-saas-api.onrender.com/webhook/whatsapp` |

Detalles del despliegue en `docs/DESPLIEGUE.md`, sección 7.

### 5.2 Variables del servicio de Render del SaaS

En https://dashboard.render.com → `filo-barber-saas-api` → **Environment** (los secretos se pegan ahí, nunca en el chat):

`NODE_ENV=production`, `WHATSAPP_SIMULATOR=false`, `WHATSAPP_API_VERSION=v27.0`, `GEMINI_MODEL`, `PUBLIC_WEB_URL=https://filo-barber-saas.vercel.app`, `AWS_REGION`, `AWS_ENDPOINT_URL_S3`, `MEDIA_BUCKET=media` y los secretos de la chuleta (sección 0): `DATABASE_URL`, `GEMINI_API_KEY`, `WHATSAPP_VERIFY_TOKEN`, `WHATSAPP_APP_SECRET`, `WHATSAPP_TOKEN_KEY`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY`.

Después de cambiar una variable: **Save, rebuild and deploy**. En los logs debe salir `WhatsApp: webhook de Meta en POST /webhook/whatsapp`. Si sale `ECONNREFUSED 127.0.0.1:5432`, el `DATABASE_URL` está mal copiado (comillas, `psql`, espacios).

### 5.3 Crear el usuario dueño en una base nueva

Una base nueva (como Neon `develop`) no tiene dueños; las barberías que vienen de antes (Filo) no se pueden "reclamar" desde la web, a propósito. Se crea desde tu PC, apuntando un momento a esa base (PowerShell, una línea a la vez):

```powershell
$env:DATABASE_URL="PEGA_AQUI_LA_CONNECTION_STRING"
$env:OWNER_PASSWORD="una-clave-de-10-o-mas"
npx tsx --env-file-if-exists=.env scripts/create-owner.ts --shop filo --email tu@correo.com --name "Tu Nombre"
Remove-Item Env:DATABASE_URL; Remove-Item Env:OWNER_PASSWORD
```

### 5.4 Pasar de pruebas a producción (checklist)

1. [x] Token permanente del usuario del sistema `filo-bot`.
2. [x] Servicio del SaaS en Render + web en Vercel.
3. [ ] Conectar el número en el panel del SaaS (Ajustes → WhatsApp) con el token permanente.
4. [ ] Webhook de Meta apuntando a Render (no al túnel).
5. [ ] **Número real de una barbería** (no el de prueba): Paso 2 → agregar número (no puede estar en uso en la app de WhatsApp del celular) → verificación del negocio (Paso 3).
6. [ ] **Fase 6b:** registro con un botón (Embedded Signup) para que cada barbería conecte su número sin copiar IDs ni tokens. Requiere ser *Tech Provider* en Meta.
7. [ ] **Fase 6c:** login del dueño con código por WhatsApp (plantilla de autenticación, cobrada por mensaje).

> **Render gratis duerme** tras 15 minutos sin uso. El primer mensaje después de un rato tarda ~1 minuto: Meta lo reintenta y llega. Para que nunca duerma, el plan *Starter* de Render (de pago).

---

## 6. Dónde está en el código

| Qué | Archivo |
|---|---|
| Webhook (verificación, firma, un solo proceso por mensaje) | `src/whatsapp/webhook.ts`, `signature.ts`, `inbound.ts` |
| Qué barbería atiende cada número y un bot por número | `src/whatsapp/setup.ts` |
| Números guardados, token cifrado, verificación con Meta | `src/whatsapp/numbers.ts`, `src/api/secrets.ts` |
| Rutas del panel (`GET/PUT/DELETE …/whatsapp`) | `src/api/whatsapp.service.ts`, `src/api/panel.routes.ts` |
| Tarjeta del panel | `web/src/panel/WhatsAppCard.tsx` |
| Tabla | `db/13-shop-whatsapp.sql` |
