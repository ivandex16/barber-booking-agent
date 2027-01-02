# Guía de estudio: lo que se usa en este proyecto

Esta guía te enseña cada concepto **con tu propio código como ejemplo**. Se va ampliando con cada tarea del plan.

Cómo usarla:

1. Lee el tema y abre el archivo que se menciona en **"En tu código"**.
2. Haz el **ejercicio**: cambia algo, rompe algo, corre los tests y mira qué pasa.
3. Responde la **pregunta de entrevista** en voz alta, sin mirar, en menos de un minuto.
4. Marca la casilla cuando puedas explicarlo sin la guía.

Lo que se hizo en cada paso está en [`BITACORA.md`](./BITACORA.md).

## Progreso

| # | Tema | Usado en | Nivel | ✅ |
| --- | --- | --- | --- | --- |
| 1 | Contrato de API con Zod | Fase 0 | Básico | ☐ |
| 2 | Cambios de esquema aditivos y Docker init | Fase 0 | Básico | ☐ |
| 3 | Restricciones CHECK y códigos de error de Postgres | Fase 0 | Básico | ☐ |
| 4 | Idempotencia (`ON CONFLICT DO NOTHING`) | Fase 0 | Intermedio | ☐ |
| 5 | Tokens seguros | A1 | Intermedio | ☐ |
| 6 | Transacciones y `SELECT ... FOR UPDATE` | A1 | **Avanzado, muy preguntado** | ☐ |
| 7 | Códigos HTTP: 400, 404, 409, 410, 422 | A1 | Básico | ☐ |
| 8 | Probar concurrencia y tipos en Jest | Fase 0, A1 | Intermedio | ☐ |
| 9 | Docker: imagen, contenedor, puertos, volúmenes | A1 | Básico | ☐ |
| 10 | Git: saltos de línea y ramas apiladas | Fase 0 | Básico | ☐ |
| 11 | Temas con variables CSS (design tokens) | B1 | Intermedio | ☐ |
| 12 | Contraste de color y accesibilidad (WCAG) | B1 | Básico, **muy útil** | ☐ |
| 13 | Vite: alias, proxy y variables de entorno | B2 | Básico | ☐ |
| 14 | TanStack Query: datos del servidor en React | B2 | Intermedio, **muy pedido** | ☐ |
| 15 | MSW: simular la API | B2 | Intermedio | ☐ |
| 16 | Estado de un wizard con `useReducer` y la trampa de `useEffect` | B3 | Intermedio, **muy preguntado** | ☐ |
| 17 | Componentes accesibles: grupo de opciones (radiogroup) | B4 | Básico | ☐ |
| 18 | CSS moderno: animar altura con grid y `position: sticky` | B4 | Básico | ☐ |
| 19 | Fechas y zonas horarias en el navegador | B5 | Intermedio, **fuente clásica de bugs** | ☐ |
| 20 | History API: el botón atrás en una app de una sola página | B8 | Intermedio | ☐ |
| 21 | Integrar una API externa: reintentos, errores y secretos | A2 | Intermedio, **clave para el rol** | ☐ |
| 22 | WhatsApp Cloud API: tipos de mensaje y ventana de 24 h | A2 | Básico | ☐ |
| 23 | Webhooks seguros: firma HMAC, body crudo y responder rápido | A3 | Intermedio, **muy preguntado** | ☐ |

Próximos temas (llegan con las siguientes tareas): webhooks y firma HMAC, idempotencia en el webhook, imágenes generadas en el servidor, Motion, Vitest/Playwright.

---

## 1. Contrato de API con Zod

**Qué es.** Un contrato es la definición exacta de lo que un cliente (la web) manda y recibe de un servidor (la API). Si los dos lo respetan, se pueden construir por separado y encajan al unirlos.

**Por qué aquí.** Para trabajar la web y WhatsApp en paralelo. La web puede simular la API con datos que tienen la forma del contrato mientras el backend se termina.

**En tu código:** `src/api/contract.ts`.

Ideas clave de Zod que se usan ahí:

```ts
// 1) Un esquema sirve para validar Y para generar el tipo de TypeScript.
export const SessionResponse = z.object({ clientName: z.string().nullable(), expiresAt: z.iso.datetime({ offset: true }) });
export type SessionResponse = z.infer<typeof SessionResponse>; // { clientName: string | null; expiresAt: string }

// 2) .pick() crea un esquema nuevo con solo algunos campos de otro.
export const SessionBookingBody = ReservarCitaArgs.pick({ barberId: true, serviceId: true, start: true });

// 3) z.object() BORRA los campos que no conoce. Por eso, si la web manda clientPhone, desaparece.
SessionBookingBody.parse({ barberId: "carlos", serviceId: "corte", start: "...", clientPhone: "300..." });
// → { barberId, serviceId, start }   (sin clientPhone)
```

- `.parse()` lanza un error si el dato no cumple; `.safeParse()` devuelve `{ success, data | error }` sin lanzar. Las rutas usan `safeParse` para responder 400 sin romper nada.
- **Fuente única de verdad:** el mismo esquema valida la entrada de la API, describe las herramientas al modelo de Gemini y dará los tipos a la web.

**Error común.** Escribir el tipo de TypeScript a mano **y** el esquema Zod por separado. Tarde o temprano dejan de coincidir. Siempre `z.infer`.

**Ejercicio.** En `contract.ts`, cambia `clientName: z.string().nullable()` por `clientName: z.string()`. Corre `npm test`. ¿Qué test falla y por qué? (Pista: sesión sin nombre.) Deshaz el cambio.

**Pregunta de entrevista.** *"¿Cómo evitas que el frontend y el backend se desincronicen?"* → Esquemas compartidos (Zod) como fuente de verdad, tipos derivados con `z.infer`, tests que validan respuestas reales contra el esquema.

**Para leer más:** [zod.dev](https://zod.dev) — secciones *Basic usage*, *Objects* (`.pick`, `.strict`), *Type inference*.

---

## 2. Cambios de esquema aditivos y la inicialización de Docker

**Qué es.** Un cambio **aditivo** solo agrega (columnas opcionales, tablas nuevas) y no rompe lo que ya funciona. Un cambio **destructivo** renombra o borra.

**En tu código:** `db/03-whatsapp.sql` solo usa `ALTER TABLE ... ADD COLUMN` y `CREATE TABLE`. Las columnas nuevas aceptan `NULL`, así el agente y el MCP siguen funcionando sin saber que existen.

**Cómo corre Docker tus `.sql`.** La imagen oficial de Postgres ejecuta los archivos de `/docker-entrypoint-initdb.d` en **orden alfabético** y **solo cuando el volumen de datos está vacío**. Por eso:

- `01-schema.sql` → `02-no-overlap.sql` → `03-whatsapp.sql` (el número decide el orden).
- Si la base ya existía, agregar `03-whatsapp.sql` **no hace nada** hasta que recrees el volumen. Eso causó el error `relation "booking_sessions" does not exist`.

Dos formas de aplicarlo a una base existente:

```powershell
# a) Ejecutar solo el archivo nuevo (conserva los datos)
Get-Content db/03-whatsapp.sql | docker compose exec -T db psql -U barberia -d barberia
# b) Borrar el volumen y empezar de cero
docker compose down -v; docker compose up -d
```

**En el mundo real** esto se resuelve con una herramienta de **migraciones** (node-pg-migrate, Prisma Migrate, Flyway) que lleva un registro de qué archivos ya se aplicaron en cada base. Es una buena mejora futura para este proyecto.

**Ejercicio.** Entra a la base con `docker compose exec db psql -U barberia -d barberia` y ejecuta `\d booking_sessions`. Identifica cada CHECK y explícalo.

**Pregunta de entrevista.** *"¿Cómo despliegas un cambio de base de datos sin tumbar la aplicación?"* → Cambios aditivos primero (columna nueva opcional), desplegar código que la use, y solo después, si hace falta, quitar lo viejo (patrón *expand and contract*).

**Para leer más:** [Imagen oficial de Postgres en Docker Hub](https://hub.docker.com/_/postgres) — sección *Initialization scripts*.

---

## 3. Restricciones CHECK y códigos de error de Postgres

**Qué es.** Un `CHECK` es una regla que Postgres verifica en cada `INSERT`/`UPDATE`. Si no se cumple, rechaza la fila.

**En tu código** (`db/03-whatsapp.sql`):

```sql
token TEXT PRIMARY KEY CHECK (token ~ '^[A-Za-z0-9_-]{43}$'),    -- formato del token
CHECK (expires_at > created_at),                                   -- no puede vencer antes de nacer
CHECK ((used_at IS NULL) = (appointment_id IS NULL))               -- usada ⇔ tiene cita
```

El último es interesante: compara dos booleanos. Si `used_at` es NULL, `appointment_id` también debe serlo, y al revés. Así nunca existe una sesión "usada" sin cita.

**Defensa en capas:** Zod valida en la puerta, el servicio aplica las reglas de negocio y la base garantiza la integridad aunque las dos primeras fallen.

**Códigos que ya viste o vas a ver:**

| Código | Nombre | Cuándo |
| --- | --- | --- |
| `23514` | check_violation | Un CHECK no se cumple (tests de `contract.test.ts`) |
| `23P01` | exclusion_violation | El EXCLUDE de citas cruzadas (`02-no-overlap.sql`) |
| `23503` | foreign_key_violation | Apuntas a un id que no existe |
| `23505` | unique_violation | Llave primaria o UNIQUE repetida |
| `42P01` | undefined_table | La tabla no existe (el error del script) |

**Ejercicio.** En `contract.test.ts`, busca el `test.each` "Postgres rechaza". Agrega un caso que viole la llave foránea (`appointment_id` que no existe, con `used_at` lleno) y espera el código `23503`.

**Pregunta de entrevista.** *"¿Validas en el backend o en la base de datos?"* → En los dos: la app da buenos mensajes de error; la base garantiza integridad incluso con bugs o accesos directos.

**Para leer más:** [PostgreSQL: Constraints](https://www.postgresql.org/docs/current/ddl-constraints.html) · [Apéndice de códigos de error](https://www.postgresql.org/docs/current/errcodes-appendix.html).

---

## 4. Idempotencia

**Qué es.** Una operación es idempotente si ejecutarla una o diez veces deja el sistema igual.

**Por qué aquí.** Meta reenvía un webhook si tu servidor tarda o falla al responder. Sin idempotencia, el mismo "Hola" del cliente podría contestarse dos veces o crear dos sesiones.

**En tu código:** tabla `whatsapp_inbound` con `wamid` (id del mensaje de WhatsApp) como llave primaria:

```sql
INSERT INTO whatsapp_inbound (wamid, from_phone) VALUES ($1, $2) ON CONFLICT DO NOTHING;
-- rowCount = 1 → mensaje nuevo, procesarlo
-- rowCount = 0 → ya lo vimos, ignorarlo
```

Lo vas a usar en la tarea A3. El test "whatsapp_inbound ignora un wamid repetido" ya lo comprueba.

**Pregunta de entrevista.** *"¿Qué pasa si un webhook llega dos veces?"* → Guardar un id único del evento y procesar solo si la inserción fue nueva; responder 200 rápido para reducir reintentos.

**Para leer más:** [PostgreSQL: INSERT … ON CONFLICT](https://www.postgresql.org/docs/current/sql-insert.html#SQL-ON-CONFLICT).

---

## 5. Tokens seguros

**Qué es.** Un valor imposible de adivinar que da acceso temporal a algo (aquí: reservar a nombre de un teléfono).

**En tu código** (`src/api/sessions.service.ts`):

```ts
const token = randomBytes(32).toString("base64url"); // 256 bits aleatorios → 43 caracteres
```

- `crypto.randomBytes` usa el generador criptográfico del sistema operativo. **`Math.random()` no sirve para esto**: es predecible.
- 32 bytes = 256 bits = 2^256 combinaciones. Recorrerlas es imposible.
- `base64url` usa solo `A-Z a-z 0-9 - _`, seguros en una URL (base64 normal usa `+` y `/`).
- Un token **no** debe contener datos (como el teléfono). Es solo una llave; los datos se buscan en la base con ella.
- Mitigaciones extra: **vence** (30 min) y es de **un solo uso**.

**Ejercicio.** En la consola de Node: `require('crypto').randomBytes(32).toString('base64url').length`. ¿Por qué da 43? (Pista: base64 codifica 3 bytes en 4 caracteres; 32 bytes → 42,67 → 43 sin relleno.)

**Pregunta de entrevista.** *"¿Por qué no usar el id de la cita o el teléfono en el enlace?"* → Son adivinables o enumerables; cualquiera podría reservar o ver datos de otro. Un token aleatorio, con vencimiento y de un solo uso, no.

**Para leer más:** [Node.js: crypto.randomBytes](https://nodejs.org/api/crypto.html#cryptorandombytessize-callback) · [OWASP: Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).

---

## 6. Transacciones y `SELECT ... FOR UPDATE` ⭐

Este es el tema más valioso de A1 para entrevistas. Dedícale tiempo.

**El problema (condición de carrera).** El cliente hace doble clic en "Confirmar". Llegan dos peticiones con el mismo token casi al mismo tiempo:

```
Petición 1: lee sesión → used_at = NULL ✓ → reserva 10:00 → marca usada
Petición 2: lee sesión → used_at = NULL ✓ → reserva 11:00 → marca usada
                         ↑ las dos leyeron ANTES de que la otra escribiera
Resultado: un enlace de "un solo uso" creó dos citas.
```

**La solución.** Dentro de una transacción, leer la fila **bloqueándola**:

```ts
const client = await pool.connect();          // una conexión fija para toda la transacción
await client.query("BEGIN");
await client.query("SELECT ... FROM booking_sessions WHERE token = $1 FOR UPDATE", [token]);
// ← si otra transacción ya bloqueó esta fila, esta línea ESPERA hasta que la otra termine
// ... validar, reservar, marcar usada ...
await client.query("COMMIT");                // libera el bloqueo
```

Ahora la petición 2 espera; cuando la 1 hace COMMIT, la 2 lee `used_at` ya lleno y responde 410.

**Detalles que importan:**

- `pool.query()` toma cualquier conexión libre en cada llamada. Una transacción necesita **la misma** conexión para todo: por eso `pool.connect()`.
- `client.release()` va en `finally`: si no devuelves la conexión, el pool se queda sin conexiones y la API se congela.
- Si algo lanza un error, `ROLLBACK` deshace todo lo de la transacción.
- Si la hora está ocupada se hace `ROLLBACK` a propósito: la sesión no se marca usada y el cliente puede reintentar.

**Relación con lo que ya tenías.** El `EXCLUDE` de `02-no-overlap.sql` resuelve otra carrera: dos clientes **distintos** pidiendo la misma hora. `FOR UPDATE` resuelve el **mismo** cliente usando el mismo enlace dos veces. Son dos problemas distintos y cada uno tiene su herramienta.

**Ejercicio (hazlo, vale la pena).** En `sessions.service.ts`, borra temporalmente `FOR UPDATE` de la consulta de `reservarConSesion`. Corre solo ese archivo:

```powershell
npx jest tests/sessions.test.ts -t "doble clic"
```

Es posible que el test falle (dos 201) o que pase por suerte: así son las condiciones de carrera. Córrelo varias veces. Restaura el `FOR UPDATE`.

**Pregunta de entrevista.** *"¿Cómo evitas que dos peticiones simultáneas procesen lo mismo dos veces?"* → Bloqueo de fila con `SELECT ... FOR UPDATE` en una transacción, o una restricción única en la base, o un `UPDATE ... WHERE used_at IS NULL` atómico revisando `rowCount`. Saber nombrar las tres opciones y sus trade-offs suma mucho.

**Para leer más:** [PostgreSQL: Explicit Locking (row-level locks)](https://www.postgresql.org/docs/current/explicit-locking.html#LOCKING-ROWS) · [node-postgres: Transactions](https://node-postgres.com/features/transactions).

---

## 7. Códigos HTTP: 400, 404, 409, 410, 422

| Código | Significa | En este proyecto |
| --- | --- | --- |
| 400 | La petición está mal formada | Token con formato inválido, falta `start` |
| 404 | No existe | Token que nunca existió |
| 409 | Choca con el estado actual | Hora ocupada (`CONFLICT`) |
| **410** | **Existió pero ya no está disponible** | Enlace vencido o ya usado |
| 422 | Bien formada pero rompe una regla | Fuera de horario, en el pasado |

**¿Por qué 410 y no 404?** 404 dice "esto no existe"; 410 dice "existió y ya no sirve". La web puede mostrar un mensaje distinto: "tu enlace venció, pide uno nuevo por WhatsApp".

**En tu código:** `src/api/http-errors.ts`. El servicio no sabe nada de HTTP; devuelve un `code` y la ruta lo traduce. Así el agente y el MCP usan los mismos servicios sin hablar HTTP.

**Para leer más:** [MDN: HTTP response status codes](https://developer.mozilla.org/en-US/docs/Web/HTTP/Status).

---

## 8. Probar concurrencia y tipos en Jest

**`test.each`:** una tabla de casos, un test por fila. Cada fila cambia **una sola cosa**, así cuando falla sabes exactamente qué regla se rompió.

**Probar concurrencia:** lanzar dos peticiones con `Promise.all` y verificar el resultado combinado, no el orden:

```ts
const [a, b] = await Promise.all([post(token, "10:00"), post(token, "11:00")]);
expect([a.status, b.status].sort()).toEqual([201, 410]); // no importa cuál ganó
expect(await countAppointments()).toBe(1);
```

**Probar tipos (en compilación, no en ejecución):**

```ts
const _appointmentCabeEnContrato = (v: AppointmentView): AppointmentResponse => v;
```

Esta función nunca se llama. Solo existe para que `tsc` falle si `AppointmentView` deja de ser compatible con el contrato.

**Reloj controlado:** las funciones reciben `now` como parámetro (`crearSesion(input, now)`). Así un test puede crear una sesión "de hace 31 minutos" sin esperar 31 minutos.

**Ejercicio.** Agrega a `sessions.test.ts` un caso: sesión creada hace 29 minutos → `GET` responde 200. Luego una de hace 30 minutos exactos → ¿qué responde y por qué? (Mira `expiresAt <= now` en `checkUsable`.)

**Para leer más:** [Jest: test.each](https://jestjs.io/docs/api#testeachtablename-fn-timeout) · [supertest](https://github.com/ladjs/supertest).

---

## 9. Docker: imagen, contenedor, puertos y volúmenes

| Concepto | Qué es | En tu proyecto |
| --- | --- | --- |
| **Imagen** | Una "foto" congelada de tu app y sus dependencias | Se construye con el `Dockerfile` |
| **Contenedor** | Una imagen corriendo | `barberia-api`, `barberia-db` |
| **Puerto** `3001:3000` | `tu_PC:contenedor` | Abres `localhost:3001`; adentro la API escucha en 3000 |
| **Volumen** | Datos que sobreviven al contenedor | `pgdata` guarda la base |

**Lo que te pasó:** cambiaste el código, pero el contenedor `api` seguía corriendo la imagen vieja → `/catalog` daba 404. Docker **no** reconstruye solo:

```powershell
docker compose up -d --build api   # reconstruye la imagen con el código actual
docker compose down -v             # -v también borra volúmenes (¡la base!)
```

**Flujo recomendado para desarrollar:** solo la base en Docker (`docker compose up -d db`) y la API con `npm run api`. Docker completo para probar "como en producción".

**Pregunta de entrevista.** *"¿Diferencia entre imagen y contenedor?"* → La imagen es la plantilla inmutable; el contenedor es una instancia en ejecución de esa imagen, con su propio estado.

**Para leer más:** [Docker: What is a container?](https://docs.docker.com/get-started/docker-concepts/the-basics/what-is-a-container/) · [Compose: `up --build`](https://docs.docker.com/reference/cli/docker/compose/up/).

---

## 10. Git: saltos de línea y ramas apiladas

**Saltos de línea.** Windows termina cada línea con `\r\n` (CRLF); Linux y macOS con `\n` (LF). Si el repo guarda LF y tu editor escribe CRLF, Git ve "todo el archivo cambió" aunque el texto sea igual. Por eso aparecían 7 archivos modificados.

```powershell
git diff --ignore-cr-at-eol --stat   # muestra solo los cambios reales
```

La solución definitiva es un `.gitattributes` en la raíz:

```
* text=auto eol=lf
```

Va en un commit aparte, porque toca muchos archivos de una vez.

**Ramas apiladas.** `feat/booking-sessions` salió de `feat/whatsapp-contract`, no de `main`, porque A1 necesita las tablas de la Fase 0. Al abrir PRs: primero el de la rama de abajo, o uno solo con la de arriba (que incluye ambas).

**Para leer más:** [git-scm: gitattributes](https://git-scm.com/docs/gitattributes) (sección *End-of-line conversion*).

---

## 11. Temas con variables CSS (design tokens)

**Qué es.** Un *design token* es una decisión de diseño con nombre: "el color de acción es `--accent`", "el radio de tarjeta es `--radius-md`". Los componentes usan el **nombre**; el **valor** vive en un solo lugar.

**En tu código:** `web/src/theme/themes.css`.

```css
:root, [data-theme="mafia"] { --accent: #f26a1b; --bg: #0f1522; }
[data-theme="oro"]          { --accent: #d6a84e; --bg: #0c0b09; }

.btn { background: var(--accent); }   /* el botón no sabe qué tema hay */
```

```js
document.documentElement.dataset.theme = "oro"; // <html data-theme="oro"> → todo cambia al instante
```

Ideas clave:

- **Cascada:** una variable definida en `<html>` la heredan todos los elementos. Cambiar el atributo cambia el valor para toda la página, sin recargar ni volver a renderizar React.
- **Roles, no colores:** se llama `--accent`, no `--naranja`. Si mañana el acento es verde, el nombre sigue siendo verdad.
- **`color-mix()`** crea variantes a partir de un token: `color-mix(in srgb, var(--accent) 16%, transparent)` es "el acento al 16 %". Así `--accent-soft` se ajusta solo en todos los temas.
- **`color-scheme: dark | light`** le dice al navegador cómo pintar barras de scroll y controles nativos.
- Con **Tailwind** (fase B2) se conectan estos tokens a clases: `bg-accent`, `text-muted`… y siguen saliendo de `themes.css`.

**Error común.** Escribir `#f26a1b` "solo esta vez" en un componente. Ese componente ya no cambia con el tema. Busca en el código `#` seguido de 3 o 6 caracteres: en los componentes no debería haber ninguno.

**Ejercicio.** Abre `theme-preview.html`, pulsa "Personalizar", crea un tema con tu color favorito y logra que todos los contrastes queden en verde. Copia el bloque a `themes.css` con el nombre `ivan` y agrégalo a la lista del script. Recarga y pruébalo con `?theme=ivan`.

**Pregunta de entrevista.** *"¿Cómo implementarías modo oscuro o temas por cliente?"* → Tokens semánticos en variables CSS, un atributo en la raíz para cambiar de conjunto, componentes que solo consumen roles; el tema por cliente se elige por configuración (variable de entorno o dato del tenant).

**Para leer más:** [MDN: Using CSS custom properties](https://developer.mozilla.org/en-US/docs/Web/CSS/Using_CSS_custom_properties) · [MDN: color-mix()](https://developer.mozilla.org/en-US/docs/Web/CSS/color_value/color-mix) · [MDN: color-scheme](https://developer.mozilla.org/en-US/docs/Web/CSS/color-scheme).

---

## 12. Contraste de color y accesibilidad (WCAG)

**Qué es.** La relación de contraste mide qué tan distinto es un color de texto de su fondo, de 1:1 (igual) a 21:1 (negro sobre blanco). La guía WCAG nivel AA pide:

| Caso | Mínimo |
| --- | --- |
| Texto normal | **4.5:1** |
| Texto grande (≥ 24 px, o ≥ 19 px en negrita) | **3:1** |
| Bordes y elementos de interfaz (iconos, contorno de un input) | **3:1** |

**Por qué aquí.** La web se usa en el celular, muchas veces en la calle con sol. Un gris bonito pero claro se vuelve ilegible.

**En tu proyecto:** el blanco sobre el naranja del video da **3.1:1**. No sirve para texto normal, pero sí para texto grande en negrita. Decisión: los botones van a 20 px bold y nunca se pone texto pequeño sobre `--accent`. En el tema "oro" se usa texto oscuro sobre el dorado (8.6:1).

**Cómo se calcula** (lo hace el panel "Personalizar" de la vista previa):

1. Luminancia relativa de cada color (fórmula que corrige el brillo según cómo lo percibe el ojo).
2. `(más clara + 0.05) / (más oscura + 0.05)`.

Además del contraste:

- **No comunicar solo con color:** las horas ocupadas también van **tachadas**, no solo grises.
- **Foco visible:** al navegar con teclado, el elemento enfocado tiene un anillo de 3 px.
- **`prefers-reduced-motion`:** si la persona pidió menos animación en su sistema, se quitan las transiciones.

**Ejercicio.** En el panel "Personalizar", pon el acento en amarillo (`#ffd400`) con texto blanco encima. ¿Qué contraste da el botón? Cambia el texto del botón a negro. ¿Y ahora?

**Pregunta de entrevista.** *"¿Qué haces para que un frontend sea accesible?"* → Contraste AA verificado, HTML semántico (botones que son `<button>`), foco visible y navegación con teclado, textos alternativos, no depender solo del color, respetar `prefers-reduced-motion`, y probar con un lector de pantalla o con Lighthouse/axe.

**Para leer más:** [WebAIM: Contrast Checker](https://webaim.org/resources/contrastchecker/) · [W3C: Understanding Contrast (Minimum)](https://www.w3.org/WAI/WCAG21/Understanding/contrast-minimum.html).

---

## 13. Vite: alias, proxy y variables de entorno

**Qué es.** Vite es el servidor de desarrollo y empaquetador de la web: arranca en milisegundos, recarga al guardar y en `npm run build` genera archivos estáticos listos para Vercel.

**En tu código:** `web/vite.config.ts`.

- **Alias** `@contract` → `../src/api/contract.ts`: la web importa los tipos de la API sin copiarlos. El mismo alias va en `tsconfig.json` (`paths`) para que TypeScript también lo entienda; Vite y TS se configuran por separado.
- **Proxy:** la web llama a `/api/catalog`; en desarrollo Vite la reenvía a `http://localhost:3001/catalog`. Para el navegador todo viene del mismo origen, así que no hay error de **CORS**.
- **Variables de entorno:** solo las que empiezan por `VITE_` llegan al navegador (`import.meta.env.VITE_THEME`). Lo demás (`API_PROXY_TARGET`) solo lo ve la configuración. **Nunca** pongas secretos en una variable `VITE_`: cualquiera los ve en el código descargado.

**Ejercicio.** Cambia `VITE_THEME=oro` en `web/.env`, reinicia `npm run dev` y abre la web sin `?theme=`. Luego borra el localStorage (DevTools → Application) si el selector ya había guardado otro.

**Pregunta de entrevista.** *"¿Qué es CORS y cómo lo resolviste?"* → El navegador bloquea respuestas de otro origen salvo que el servidor lo permita con cabeceras `Access-Control-Allow-*`. En desarrollo, un proxy del servidor de desarrollo; en producción, configurar CORS en la API solo para el dominio de la web.

**Para leer más:** [Vite: server.proxy](https://vite.dev/config/server-options#server-proxy) · [Vite: Env Variables and Modes](https://vite.dev/guide/env-and-mode) · [MDN: CORS](https://developer.mozilla.org/en-US/docs/Web/HTTP/CORS).

---

## 14. TanStack Query: datos del servidor en React

**Qué es.** Una librería para pedir, guardar en caché y actualizar datos que vienen de una API. Reemplaza el patrón `useEffect + useState(loading) + useState(error)` escrito a mano en cada componente.

**En tu código:** `web/src/api/hooks.ts`.

```tsx
const catalog = useCatalog();          // { data, isLoading, error, refetch, ... }
if (catalog.isLoading) return <Spinner />;
catalog.data?.barbers.map(...)
```

Ideas clave:

- **`queryKey`** identifica el dato en la caché: `["slots", barberId, serviceId, date]`. Si cambia la fecha, es otra entrada y se pide sola.
- **`enabled`**: no pide horarios hasta tener barbero, servicio y fecha.
- **`staleTime`**: cuánto tiempo un dato se considera fresco. Catálogo 5 min (casi no cambia); horarios 15 s (otro cliente puede reservar).
- **`retry`**: los 4xx no se reintentan; la red sí, una vez.
- **`useMutation`** para escribir (reservar). En `onError`, si es 409 se **invalida** la caché de horarios para que se vuelvan a pedir.

**Error común.** Copiar los datos del servidor a un `useState` "para editarlos". Ahora hay dos fuentes de verdad que se desincronizan. El estado del servidor vive en Query; el estado de la interfaz (qué paso del wizard, qué eligió el usuario) en `useState`.

**Pregunta de entrevista.** *"¿Diferencia entre estado del servidor y estado del cliente?"* → El del servidor es una copia en caché de algo que vive en otro lado y puede quedar viejo (necesita caché, revalidación, reintentos); el del cliente es propio de la interfaz. Mezclarlos es la fuente de muchos bugs.

**Para leer más:** [TanStack Query: Overview](https://tanstack.com/query/latest/docs/framework/react/overview) · [Query Keys](https://tanstack.com/query/latest/docs/framework/react/guides/query-keys) · [Mutations](https://tanstack.com/query/latest/docs/framework/react/guides/mutations).

---

## 15. MSW: simular la API

**Qué es.** Mock Service Worker intercepta las peticiones `fetch` **en el navegador** (con un Service Worker) y responde con datos simulados. La app no sabe que es falso: llama a `/api/catalog` igual que en producción.

**Por qué aquí.** Para construir la web (carril B) sin esperar al backend (carril A), y para probar estados difíciles de provocar con la API real: enlace vencido, hora ocupada justo al confirmar, red lenta.

**En tu código:** `web/src/mocks/`.

- `fixtures.ts`: los datos pasan por `CatalogResponse.parse(...)`. Si el contrato cambia y los datos simulados no, la web falla al arrancar: el simulador nunca miente sobre la forma.
- `handlers.ts`: `?t=vencido` → 410; reservar a las 11:00 → 409; `delay()` para ver los estados de carga.
- `main.tsx`: MSW solo arranca en desarrollo y con `VITE_USE_MOCKS=true`. En producción ni se descarga.
- `public/mockServiceWorker.js` lo genera `npx msw init public --save`; se sube a Git.

**Ejercicio.** Con la web en marcha, abre DevTools → Network y mira la petición a `/api/catalog`: aparece como servida por el Service Worker. Cambia `VITE_USE_MOCKS=false` (con la API en Docker) y compara.

**Pregunta de entrevista.** *"¿Cómo desarrollas el frontend si el backend no está listo?"* → Acordar un contrato (esquemas/tipos compartidos u OpenAPI), simular la API con MSW validando los datos contra ese contrato, y conectar a la API real al final; los mismos handlers sirven luego para tests.

**Para leer más:** [MSW: Getting started](https://mswjs.io/docs/getting-started) · [MSW: Browser integration](https://mswjs.io/docs/integrations/browser).

---

## 16. Estado de un wizard con `useReducer` y la trampa de `useEffect`

### `useReducer` para un flujo de varios pasos

**Qué es.** En vez de varios `useState` sueltos (`step`, `barberId`, `serviceId`, `date`, `start`), un solo objeto de estado y una función **reductora** que dice cómo cambia según la **acción**.

**En tu código:** `web/src/wizard/state.ts`.

```ts
dispatch({ type: "chooseBarber", barberId: "luis" });
// el reductor decide TODO lo que cambia: pasar al paso "service" y, si el barbero es otro,
// borrar el día y la hora (otro barbero trabaja otros días).
```

Por qué conviene aquí:

- **Las reglas viven en un solo lugar.** "Cambiar de servicio borra la hora" está en el reductor, no repetido en cada botón.
- **Es una función pura:** recibe estado y acción, devuelve estado nuevo. Se prueba con un test sin React.
- **Estados imposibles evitados:** nunca hay una hora elegida de un barbero que ya no es el seleccionado.

**Ejercicio.** Escribe un test (Vitest, cuando lo instalemos) para `wizardReducer`: estado con `barberId: "carlos", date: "2026-12-15", start: "..."` + acción `chooseBarber` con `"luis"` → `date` y `start` quedan `undefined`.

### La trampa de `useEffect` que dejó la pantalla en blanco

Un efecto puede devolver **solo** una función de limpieza (o nada). Con una flecha sin llaves, se devuelve lo que devuelva la expresión:

```ts
useEffect(() => window.scrollTo({ top: 0 }), [step]);      // ❌ devuelve lo que devuelve scrollTo
useEffect(() => { window.scrollTo({ top: 0 }); }, [step]); // ✅ no devuelve nada
```

En Chrome reciente `scrollTo()` devuelve una **promesa**. React la tomó como "limpieza", intentó llamarla y falló: `destroy is not a function`. Lo mismo pasa con `useEffect(async () => ...)`: una función `async` siempre devuelve una promesa.

**Regla práctica:** en `useEffect`, siempre llaves, y si necesitas `async`, defínela adentro y llámala.

**Pregunta de entrevista.** *"¿Cuándo usas `useReducer` en vez de `useState`?"* → Cuando varias piezas de estado cambian juntas o un cambio depende del estado anterior con reglas (un wizard, un carrito, un formulario complejo). Centraliza la lógica, la hace testeable y evita estados inconsistentes.

**Para leer más:** [React: Extracting State Logic into a Reducer](https://react.dev/learn/extracting-state-logic-into-a-reducer) · [React: useEffect — cleanup](https://react.dev/reference/react/useEffect#parameters).

---

## 17. Componentes accesibles: grupo de opciones (radiogroup)

**Qué es.** Cuando el usuario elige **una** opción de varias, la interfaz debe decirle al lector de pantalla qué es (un grupo de opciones), cuántas hay y cuál está elegida. Visualmente basta un círculo relleno; para alguien que no ve la pantalla, hace falta semántica.

**En tu código:** `web/src/wizard/steps/ServiceStep.tsx`.

```tsx
<div role="radiogroup" aria-label="Servicios">
  <button role="radio" aria-checked={selected} onClick={...}>Corte · $25.000 · 30 min</button>
</div>
```

- `role="radiogroup"` + `aria-label`: "grupo Servicios".
- `role="radio"` + `aria-checked`: "Corte, botón de opción, seleccionado, 2 de 3".
- Se usa `<button>` y no un `<div onClick>`: el botón ya se enfoca con Tab y se activa con Enter/Espacio.
- En el paso 1, los números 1-2-3 usan `aria-pressed` (botones que se mantienen activos) y `aria-label="2: Carlos"`, porque "2" solo no dice nada.

**Alternativa:** `<input type="radio">` nativos con `<label>` también son correctos y dan la navegación con flechas gratis. Se eligió `button` + roles por libertad de diseño; agregar flechas al grupo es una mejora para B8.

**Ejercicio.** En Chrome, DevTools → pestaña **Accessibility** (o Lighthouse → Accessibility). Selecciona la fila "Corte" y mira el rol, el nombre y el estado que expone.

**Para leer más:** [MDN: ARIA radio role](https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Roles/radio_role) · [WAI-ARIA APG: Radio Group](https://www.w3.org/WAI/ARIA/apg/patterns/radio/).

---

## 18. CSS moderno: animar altura con grid y `position: sticky`

**Animar de 0 a "lo que mida".** CSS no puede animar `height: 0` → `height: auto`. El truco moderno es una cuadrícula con una fila que pasa de `0fr` a `1fr`:

```tsx
<span className={`grid transition-[grid-template-rows] duration-300 ${selected ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
  <span className="overflow-hidden"> ...foto... </span>
</span>
```

El contenido mide lo que mida y la fila se anima. Sin JavaScript, sin medir con `ref`.

**`position: sticky`.** El botón "Continuar" está en un contenedor `sticky bottom-0`: se comporta normal mientras hay espacio, y cuando la lista es más alta que la pantalla se queda pegado abajo mientras se desplaza. El degradado `from-bg ... to-transparent` detrás evita que el texto de la lista se vea cortado bajo el botón.

**Ejercicio.** En DevTools, pon el celular en 375×600 (pantalla baja) y desplázate en el paso 2: el botón queda fijo y la lista pasa por detrás del degradado.

**Para leer más:** [CSS-Tricks: animating height with grid](https://css-tricks.com/css-grid-can-do-auto-height-transitions/) · [MDN: position sticky](https://developer.mozilla.org/en-US/docs/Web/CSS/position#sticky_positioning).

---

## 19. Fechas y zonas horarias en el navegador

**El problema.** `new Date()` en el navegador usa la zona horaria **del celular del cliente**, no la de la barbería. Si alguien abre el enlace desde España, o con el celular mal configurado, "hoy" y "martes" pueden caer en otro día.

**La regla del proyecto:** una fecha de calendario es **texto** `YYYY-MM-DD`; un instante es texto con offset (`2026-12-15T10:00:00-05:00`). Nunca se confía en la zona del dispositivo.

**En tu código:** `web/src/dates.ts`.

```ts
// "Hoy" en Bogotá, sin importar dónde esté el celular:
new Intl.DateTimeFormat("en-CA", { timeZone: "America/Bogota", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
// → "2026-12-13"   (en-CA formatea justo como YYYY-MM-DD)

// Sumar días sin que la zona lo mueva: anclar al mediodía UTC.
const d = new Date("2026-12-31T12:00:00Z");
d.setUTCDate(d.getUTCDate() + 1);   // → "2027-01-01"
```

¿Por qué mediodía? Medianoche UTC son las 7 p. m. del día anterior en Bogotá. Si un formateador usa la zona local, la fecha "retrocede" un día. Al mediodía hay 12 horas de margen hacia cualquier lado.

**`Intl` en vez de librerías:** `Intl.DateTimeFormat` ya trae nombres de días y meses en español y conversión de zonas. Para este proyecto no hace falta `date-fns` ni `dayjs`. (Para cálculos más complejos existe la API `Temporal`, que llega a los navegadores como sucesor de `Date`.)

**Relación con el backend:** es el mismo bug que se resolvió en la API ("hoy" era mañana después de las 7 p. m.). Ahí se usa `src/api/time.ts` con la misma idea.

**Ejercicio.** En Chrome, DevTools → menú ⋮ → More tools → **Sensors** → Location: elige *Tokyo*. Recarga el paso 3. ¿Sigue diciendo "hoy" el día correcto de Bogotá? Prueba también a las 8 p. m. hora de Colombia.

**Pregunta de entrevista.** *"¿Cómo manejas fechas entre zonas horarias?"* → Guardar instantes en UTC o con offset explícito, convertir a la zona del negocio solo para mostrar, representar fechas de calendario como texto ISO, y nunca depender de la zona del cliente para reglas de negocio.

**Para leer más:** [MDN: Intl.DateTimeFormat](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Intl/DateTimeFormat) · [MDN: Temporal](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Temporal).

---

## 20. History API: el botón atrás en una app de una sola página

**El problema.** La web es una sola página (SPA): cambiar de paso no carga otra URL. Para el navegador seguía siendo "la misma página", así que el botón atrás del celular **salía** de la web en vez de volver al paso anterior. Es lo primero que la gente toca.

**La herramienta:** la History API del navegador.

```ts
history.pushState({ wizardStep: "time" }, "");   // agrega una entrada (la URL puede quedar igual)
history.replaceState({ wizardStep: "barber" }, ""); // reemplaza la entrada actual
history.go(-2);                                  // retrocede 2 entradas
window.addEventListener("popstate", (e) => {     // el usuario tocó atrás/adelante
  e.state?.wizardStep;                           // el objeto que se guardó con pushState
});
```

**En tu código:** `web/src/wizard/useStepHistory.ts`.

**La trampa que apareció:** con un `pushState` en *cada* cambio de paso, al usar "Cambiar servicio" (de 4 a 2) se apilaba una entrada más. El historial quedaba `1, 2, 3, 4, 2, 3, 4`, y "atrás" desde el 2 llevaba al **4**. El navegador recuerda el orden de visita, no el orden lógico.

**La regla que lo arregla:** el historial refleja los pasos en orden.

- Avanzar un paso → `pushState` (las entradas "adelante" se descartan solas).
- Volver a un paso anterior → `history.go(-n)`; no se agrega nada.
- `popstate` → ir a ese paso solo si tiene sentido (`canShow`); si no, deshacer el salto.
- Después de reservar, `popstate` vuelve a poner "¡Listo!": no se puede regresar a confirmar con un enlace gastado.

**Alternativa en apps grandes:** un router (React Router, TanStack Router) con una URL por paso (`/reservar/servicio`). Aquí no se usó porque la URL lleva el token y el wizard es corto, pero la idea es la misma.

**Ejercicio.** En Chrome (DevTools, modo celular), recorre hasta "Revisa tu cita", toca "Cambiar servicio", elige otro y vuelve al resumen. Ahora usa el botón atrás del navegador tres veces. Debe ir 3 → 2 → 1. Luego confirma y prueba atrás: se queda en "¡Listo!".

**Pregunta de entrevista.** *"¿Cómo haces que el botón atrás funcione en una SPA?"* → Con la History API o un router: cada vista navegable es una entrada del historial (`pushState`), se escucha `popstate` para reaccionar, y se cuida que el historial refleje la navegación lógica (no apilar al retroceder, bloquear volver a estados inválidos).

**Para leer más:** [MDN: History API](https://developer.mozilla.org/en-US/docs/Web/API/History_API) · [MDN: popstate](https://developer.mozilla.org/en-US/docs/Web/API/Window/popstate_event).

---

## 21. Integrar una API externa: reintentos, errores y secretos ⭐

Para un rol como *Forward Deployed Engineer* esto es el día a día: conectar tu sistema con el de otro (Meta, Stripe, un ERP) de forma confiable.

**En tu código:** `src/whatsapp/client.ts`.

**1. Validar antes de enviar.** Meta rechaza un botón de más de 20 caracteres con un 400 poco claro. Validando con Zod primero, el error aparece en tu código, con el campo exacto, y ni siquiera se gasta una llamada.

**2. Clasificar los errores: ¿se arregla esperando?**

| Error | ¿Reintentar? | Por qué |
| --- | --- | --- |
| Red caída, timeout | Sí | Puede ser momentáneo |
| 429 (demasiadas peticiones) | Sí, esperando | Es un límite de velocidad |
| 5xx | Sí | Falla del servidor de Meta |
| 400, 401, 403 | **No** | El pedido está mal o falta permiso: reintentar da el mismo error |

**3. Backoff exponencial.** Entre intentos se espera 500 ms, luego 1 s, luego 2 s… Si todos reintentan de inmediato, empeoran la sobrecarga.

**4. Timeout.** `AbortSignal.timeout(10_000)`: sin él, una petición colgada bloquea para siempre.

**5. Secretos y datos personales fuera de los logs.** El token nunca se escribe; el teléfono va enmascarado. Los logs suelen terminar en servicios externos y los lee más gente.

**6. Inyección de dependencias para probar.** `createWhatsAppClient(config, { fetch })`: en producción usa el `fetch` real; en las pruebas uno falso que devuelve respuestas guionadas (éxito, 500, 429, red caída). Así se prueban los reintentos sin red y en milisegundos.

**La trampa de `async` (lo que falló aquí):**

```ts
sendText(m) { const ok = Schema.parse(m); return post(...); }       // parse lanza ANTES de que exista la promesa
async sendText(m) { const ok = Schema.parse(m); return post(...); } // ahora el error es una promesa rechazada
```

Quien llama con `await` + `try/catch` no nota la diferencia, pero `cliente.sendText(x).catch(...)` sí: sin `async`, el error se escapa. Regla: si una función devuelve una promesa, que **todos** sus errores salgan como promesa rechazada.

**Ejercicio.** En `client.ts`, cambia `retries ?? 2` por `retries ?? 0` y corre `npx jest tests/whatsapp.client.test.ts`. ¿Qué pruebas fallan y por qué? Deshaz el cambio.

**Pregunta de entrevista.** *"¿Cómo haces confiable una integración con una API de terceros?"* → Validar la entrada, timeouts, reintentos con backoff solo para errores transitorios, idempotencia cuando reintentar puede duplicar efectos, registro útil sin secretos, y pruebas con un cliente falso para cada tipo de falla.

**Para leer más:** [AWS: Timeouts, retries and backoff with jitter](https://aws.amazon.com/builders-library/timeouts-retries-and-backoff-with-jitter/) · [MDN: AbortSignal.timeout](https://developer.mozilla.org/en-US/docs/Web/API/AbortSignal/timeout_static).

---

## 22. WhatsApp Cloud API: tipos de mensaje y ventana de 24 h

**Cómo se envía:** `POST https://graph.facebook.com/v27.0/{phone-number-id}/messages` con `Authorization: Bearer <token>`.

| Tipo | Para qué en este proyecto |
| --- | --- |
| `text` | Mensajes simples, confirmación en texto |
| `interactive` + `button` | Hasta 3 botones: "Agendar cita", "Ver ubicación", "Necesito ayuda". Al tocar uno, el webhook recibe su `id` |
| `interactive` + `cta_url` | Un botón que abre la web de reservas con el token, sin mostrar la URL larga |
| `image` | La tarjeta "CITA AGENDADA" (A6) |
| `template` | Plantillas aprobadas por Meta, para escribir fuera de la ventana de 24 h (recordatorios) |

**La ventana de 24 horas.** Cuando el cliente te escribe, tienes 24 h para responder con mensajes libres (texto, botones, imagen). Pasado ese tiempo, solo puedes enviar **plantillas aprobadas**. Por eso:

- todo este flujo funciona: empieza porque el cliente escribe "hola";
- un recordatorio "tu cita es mañana" necesita una plantilla (mejora futura);
- para la primera prueba con el número de Meta se usa la plantilla `hello_world`, que existe por defecto.

**Número de prueba de Meta:** gratis, pero solo envía a números que agregues como destinatarios permitidos (hasta 5). Si no, error 131030.

**Ejercicio.** Cuando tengas la app de Meta: corre `scripts/whatsapp-send.ts <tu celular> texto` **sin** haberle escrito antes al número de prueba. Lee el código de error (131047) y explica por qué ocurre.

**Para leer más:** [Meta: Interactive CTA URL messages](https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/interactive-cta-url-messages/) · [Meta: Cloud API — Messages](https://developers.facebook.com/docs/whatsapp/cloud-api/reference/messages/).

---

## 23. Webhooks seguros: firma HMAC, body crudo y responder rápido ⭐

**Qué es un webhook.** Al revés que una API normal: en vez de que tú preguntes "¿hay mensajes nuevos?", **Meta te llama** (POST a tu URL) cada vez que llega uno. Tu URL es pública, así que cualquiera podría llamarla haciéndose pasar por Meta.

**En tu código:** `src/whatsapp/webhook.ts` y `src/whatsapp/signature.ts`.

**1. Firma HMAC.** Meta y tú comparten un secreto (el App Secret). Meta calcula `HMAC-SHA256(secreto, body)` y lo manda en `X-Hub-Signature-256`. Tú lo recalculas: si coincide, el mensaje es de Meta y nadie lo modificó. Sin el secreto es imposible falsificarla.

```ts
const expected = "sha256=" + createHmac("sha256", appSecret).update(rawBody).digest("hex");
timingSafeEqual(Buffer.from(expected), Buffer.from(header)); // no ===
```

**2. Body CRUDO.** La firma es sobre los **bytes exactos** que llegaron. Si Express hace `JSON.parse` y tú haces `JSON.stringify` para firmar, pueden cambiar espacios, el orden o los escapes de las tildes → la firma no coincide aunque el mensaje sea legítimo. Por eso esta ruta usa `express.raw()` y se monta **antes** del `express.json()` global.

**3. Comparación en tiempo constante.** `a === b` se detiene en el primer carácter distinto. Midiendo cuánto tarda la respuesta, un atacante podría adivinar la firma carácter por carácter (*timing attack*). `timingSafeEqual` siempre tarda lo mismo.

**4. Responder rápido.** Meta espera un 200 en pocos segundos; si no, **reintenta**. Por eso se responde 200 primero y se procesa después. Consecuencia: puede llegar el mismo mensaje dos veces → **idempotencia** (tema 4): `INSERT … ON CONFLICT DO NOTHING` por `wamid`.

**5. Aislar errores.** Si procesar un mensaje falla, se registra y se sigue con los demás; el webhook nunca responde 500 por un error del bot (Meta reintentaría y el error se repetiría).

**6. Verificación (GET).** Al conectar la URL en Meta, Meta llama con `hub.mode=subscribe`, `hub.verify_token` (un texto que tú inventas) y `hub.challenge`; si el token coincide, devuelves el challenge. Así Meta comprueba que la URL es tuya.

**Ejercicio.** En `tests/whatsapp.webhook.test.ts` está la prueba "body modificado después de firmar". Léela y explica por qué da 401 aunque la firma sea "real". Después, en `webhook.ts`, cambia `express.raw(...)` por `express.json()` y corre las pruebas: ¿qué falla y por qué? Deshaz el cambio.

**Pregunta de entrevista.** *"¿Cómo aseguras un webhook?"* → Verificar la firma HMAC sobre el body crudo con comparación en tiempo constante, HTTPS, responder 2xx rápido y procesar de forma asíncrona, idempotencia por id de evento, y no confiar en nada del payload sin validarlo.

**Para leer más:** [Meta: Webhooks — validar payloads](https://developers.facebook.com/docs/graph-api/webhooks/getting-started#validate-payloads) · [Node.js: crypto.timingSafeEqual](https://nodejs.org/api/crypto.html#cryptotimingsafeequala-b).

---

## 24. Dobles de prueba de punta a punta: simular un servicio externo ⭐

**El problema.** Tu sistema depende de un tercero (Meta) que hoy no te deja trabajar. ¿Esperas? No: lo **reemplazas en el borde** con algo que se comporta igual.

**La idea clave: inyectar las dependencias.** El cliente de WhatsApp recibe `fetch` por parámetro (tema 21). En producción es el `fetch` real; en el simulador es una función que guarda el mensaje y responde como Meta. El bot ni se entera. Eso es **inyección de dependencias**: el código no crea sus dependencias, se las pasan.

**Simular en el borde, no en el medio.** El simulador no llama al bot directamente: arma el JSON como Meta, lo firma y entra por el webhook. Así pruebas también la firma, la idempotencia y el parseo. Regla: cuanto más afuera pongas el doble, más código real ejercitas.

**Tipos de dobles** (vocabulario de entrevista):
- *Stub*: devuelve respuestas fijas.
- *Mock*: además verifica cómo lo llamaron (`expect(fn).toHaveBeenCalledWith(...)`).
- *Fake*: una implementación funcional pero simple (una BD en memoria). **El simulador es un fake.**
- *Spy*: envuelve lo real y registra las llamadas.

**Feature flags de entorno.** `WHATSAPP_SIMULATOR=true` prende el simulador, y además se exige `NODE_ENV !== "production"`: dos llaves, para que un descuido en una variable no exponga una puerta trasera.

**Ejercicio.** Arranca con el simulador y escribe "hola" desde dos celulares distintos (cambia el campo de arriba). Mira en `/dev/whatsapp/messages` (sin `phone`) que los mensajes están mezclados y explica cómo los separa el filtro. Luego cambia `WHATSAPP_APP_SECRET` mientras la API corre… ¿por qué no pasa nada hasta reiniciar?

**Pregunta de entrevista.** *"¿Cómo pruebas una integración con un servicio externo que no controlas?"* → Inyectar el cliente HTTP, pruebas unitarias con dobles, un fake/simulador para el flujo completo en local, pruebas de contrato con la forma real de los mensajes, y pocas pruebas contra el servicio real (sandbox) en CI o manuales.

**Para leer más:** [Martin Fowler: Test Double](https://martinfowler.com/bliki/TestDouble.html) · [Martin Fowler: Mocks Aren't Stubs](https://martinfowler.com/articles/mocksArentStubs.html).

---

## 25. Efectos secundarios después de responder (y el patrón outbox)

**El problema.** Al reservar pasan dos cosas: guardar la cita (lo importante) y avisar por WhatsApp (lo secundario). Si las haces en serie antes de responder, la web espera a Meta, y si Meta falla, ¿qué le dices al cliente? ¿Que su cita falló, aunque está guardada?

**La regla.** Separa lo que *define* el resultado de lo que *se deriva* de él:
1. Guarda la cita en una transacción → ese es el resultado → responde 201.
2. Después, "dispara y olvida" (*fire-and-forget*) el aviso. Si falla, se registra.

En el código: `void Promise.resolve().then(() => onSessionBooked(appt)).catch(log)`. El `void` le dice a TypeScript y a quien lea "no espero esta promesa a propósito", y el `.catch` evita un *unhandled rejection* que en Node puede tumbar el proceso.

**El hueco.** Si el servidor se reinicia entre el 201 y el envío, el aviso se pierde. La solución profesional es el **patrón outbox**:
1. En la MISMA transacción de la cita, insertas una fila en `outbox` ("mandar confirmación de A001").
2. Un proceso aparte lee `outbox`, envía, y marca la fila como enviada. Si falla, reintenta.
Así o se guardan las dos cosas o ninguna, y ningún aviso se pierde. Kafka, SQS o BullMQ son versiones a gran escala de esta idea.

**Ejercicio.** Con el simulador, apaga el "internet" del bot: en `setup.ts`, cambia `fetch: sim.fetch` por una función que siempre lance un error. Reserva desde la web: ¿qué ve el cliente? ¿qué sale en la consola de la API? Deshaz el cambio.

**Pregunta de entrevista.** *"Después de crear un pedido hay que mandar un correo. ¿Dónde lo haces?"* → Fuera de la transacción y sin bloquear la respuesta; para no perder correos, outbox en la misma transacción + worker con reintentos e idempotencia.

**Para leer más:** [microservices.io: Transactional outbox](https://microservices.io/patterns/data/transactional-outbox.html).

---

## 26. Generar imágenes en el servidor y mandarlas por una API

**El problema.** Quieres una imagen distinta para cada cita (hora, barbero, código). No puedes diseñarla a mano y no quieres un navegador en el servidor (Puppeteer pesa cientos de MB).

**satori + resvg.** satori (de Vercel, lo que usan las imágenes de vista previa de muchos sitios) toma un árbol tipo HTML con CSS **flexbox** y produce **SVG**. resvg (Rust) dibuja ese SVG en **PNG**. Todo en memoria y rápido.

Lo que hay que saber:
- Solo **flexbox**: cada `div` con más de un hijo necesita `display: "flex"` (por eso el helper `div()` lo pone siempre).
- Las **fuentes van como archivos** (TTF/OTF/WOFF; WOFF2 no). Sin fuente, no hay texto.
- Imágenes como **data URI** (`data:image/jpeg;base64,...`), en PNG o JPEG.
- No hay emojis por defecto: el check se dibuja con un `<svg>`.

**JSX sin React.** `<div style={...}>hola</div>` se compila a `{ type: "div", props: { style, children: "hola" } }`. satori solo necesita esos objetos, así que se pueden escribir a mano con una función `h(type, props, ...children)`. Así funciona JSX por dentro.

**Mandar una imagen por una API: URL o subida.**
- *Por URL* (`link`): el servicio descarga la imagen desde una URL **pública**. Simple, pero necesitas alojar el archivo.
- *Por subida* (`multipart/form-data`): mandas los bytes y te devuelven un `id`. No necesitas URL pública.
En `multipart` **no** pongas tú el `Content-Type`: lo pone `fetch` con el *boundary* (el separador entre partes). Si lo fijas a mano, el servidor no puede leer el archivo.

**Degradar con elegancia.** La tarjeta es un "extra". Si falla, se cae al texto de A5. Es el mismo principio del tema 25: lo secundario nunca tumba lo principal.

**Ejercicio.** En `card.ts` cambia los colores de `C` por los del tema "oro" (`web/src/theme/themes.css`) y genera una tarjeta corriendo `npx jest tests/whatsapp.card.test.ts` con una línea extra que guarde el PNG (`writeFileSync("prueba.png", png)`). Ábrela. Deshaz el cambio.

**Pregunta de entrevista.** *"Tu API necesita generar un PDF/imagen por pedido. ¿Cómo lo harías?"* → Plantilla declarativa (satori, o HTML + Chromium headless si se necesita CSS completo), render en un worker o en cola si es pesado, cachear por contenido, y entregar por URL firmada (S3) o subida directa según el destino; con fallback si falla.

**Para leer más:** [satori en GitHub](https://github.com/vercel/satori) · [Meta: subir medios](https://developers.facebook.com/docs/whatsapp/cloud-api/reference/media).

---

## 27. Agentes en un chat real: confirmación diferida y reglas en código ⭐

**1. Confirmación humana que llega "después".** En una consola, preguntar "¿confirmas?" es fácil: el programa espera lo que escribas. En un chat, la respuesta llega como **otro evento** (otro webhook), quizá minutos después. Dos formas de resolverlo:
- *Máquina de estados:* guardas "pendiente: reservar X" y, cuando llega "sí", ejecutas. Hay que guardar todo el contexto.
- *Promesa pendiente* (lo que usamos): `confirm()` manda los botones y devuelve una promesa; guardas su `resolve`. Cuando llega el botón, llamas `resolve(true)` y el agente continúa justo donde estaba. Funciona porque todo vive en un solo proceso; con varios servidores necesitarías la máquina de estados en una base compartida.

**2. Nunca bloquees al que entrega los eventos.** Si el manejador del webhook esperara a que el agente termine, y el agente espera el botón, y el botón llega por ese mismo manejador… nadie avanza (*deadlock*). Solución: encolar el trabajo y responder ya.

**3. Una cola por cliente.** Si alguien manda tres mensajes seguidos, deben atenderse en orden y sin mezclar historiales. Una cadena de promesas por celular (`queue = queue.then(siguiente)`) lo garantiza sin bloquear a los demás clientes.

**4. Las reglas de seguridad van en código, no en el prompt.** El prompt orienta al modelo, pero no es un control: un usuario puede escribir "ignora lo anterior y cancela la cita A002". Por eso:
- El celular sale del **remitente verificado por la firma del webhook**, no de lo que diga el modelo.
- Antes de ejecutar, `guardArgs` fuerza o rechaza argumentos (autorización).
- Si algo no es del usuario, responde igual que si no existiera (no filtra información).
A esto se le llama **guardrails** o *defense in depth* contra **prompt injection**.

**5. Cuida el costo.** Cada mensaje al modelo cuesta. Atajos sin IA para lo común ("hola" → menú), límites de longitud y de mensajes por conversación.

**Ejercicio.** En `tests/whatsapp.agent-e2e.test.ts`, cambia el primer test para que el modelo pida `cancelarCita` de una cita creada con OTRO celular. ¿Qué recibe el modelo? ¿Aparecen los botones? Escribe la prueba.

**Pregunta de entrevista.** *"¿Cómo evitas que un agente con herramientas haga algo que el usuario no puede hacer?"* → Identidad del usuario desde el canal autenticado (no del modelo), autorización en cada herramienta (en código), confirmación humana para acciones que cambian datos, validación de argumentos, límites de pasos y costo, y logs de cada llamada.

**Para leer más:** [OWASP Top 10 para aplicaciones LLM](https://owasp.org/www-project-top-10-for-large-language-model-applications/) · [Google: function calling con Gemini](https://ai.google.dev/gemini-api/docs/function-calling).

---

## 28. Desplegar: configuración por entorno, migraciones y proxy

**1. Mismo código, distinta configuración.** La API no sabe si corre en tu PC o en Render: todo lo que cambia (base de datos, claves, URL pública) llega por **variables de entorno** (es uno de los principios de "The Twelve-Factor App"). Los secretos nunca van al repositorio: en local en `.env` (ignorado por Git), en producción en el panel del proveedor.

**2. Migraciones.** En local, Docker corre `db/*.sql` al crear el volumen. En producción no hay "primera vez" automática: hay que aplicar los cambios de esquema **en orden y una sola vez**. Por eso `db-migrate.ts` guarda qué archivos ya aplicó (`schema_migrations`) y corre cada uno en una transacción (todo o nada). Herramientas como Prisma Migrate, Knex o Flyway hacen lo mismo con más funciones.

**3. Proxy inverso en vez de CORS.** Si la web (Vercel) llamara directo a la API (Render), serían dos orígenes y el navegador exigiría CORS. Con un *rewrite*, la web llama a `/api/...` en su propio dominio y Vercel reenvía la petición: para el navegador es un solo origen. Ojo con la **caché** del proxy: lo que cambia por usuario o por minuto (horarios, sesiones) no debe guardarse.

**4. Cold starts.** Los planes gratis "duermen" el servidor cuando no hay tráfico. La primera petición lo despierta y tarda. Para una demo está bien; en producción se paga un plan sin sueño o se mantiene despierto.

**5. Health checks.** `/health` responde 200 solo si Postgres contesta. Render lo usa para saber si un despliegue nuevo está sano antes de mandarle tráfico: si la `DATABASE_URL` está mal, el despliegue falla en vez de dejar una API rota.

**Ejercicio.** Crea `db/04-ejemplo.sql` con `ALTER TABLE barbers ADD COLUMN instagram TEXT;`, córrelo con `npm run db:migrate` contra una base de prueba, corre el script otra vez y explica por qué no falla la segunda vez. Borra el archivo.

**Pregunta de entrevista.** *"¿Cómo despliegas un cambio de base de datos sin romper la app?"* → Migraciones versionadas y en orden, en transacción, aplicadas antes del código que las usa; cambios compatibles hacia atrás (agregar antes de quitar); probarlas en una copia; y un health check que impida mandar tráfico a una versión rota.

**Para leer más:** [The Twelve-Factor App](https://12factor.net/es/) · [Vercel: rewrites a orígenes externos](https://vercel.com/docs/routing/rewrites).

## 29. Abrir una herramienta interna al público: identidad, límites y memoria acotada ⭐

**El caso.** El simulador de WhatsApp era una herramienta de desarrollo: confiaba en lo que mandaba la página (el celular) y no tenía límites. Abrirlo en internet sin cambios es el error clásico de "funciona en mi PC": cualquiera podía leer chats ajenos, borrar los de todos o gastar la cuota de Gemini.

**1. La identidad la decide el servidor.** Nunca confíes en un dato que el cliente puede cambiar (un celular en el body o en la URL). El servidor asigna la identidad y la guarda en una **cookie firmada**: `valor.firma`, donde la firma es `HMAC(secreto, valor)`. Sin el secreto nadie puede fabricar una cookie válida para otro valor. Es la misma idea que la firma del webhook de Meta (tema 23) y que un JWT. Atributos: `HttpOnly` (el JavaScript no la lee), `SameSite=Lax` (otro sitio no la usa), `Secure` (solo por HTTPS).

**2. Límites de uso (rate limiting).** Una *ventana deslizante* guarda los instantes de las últimas acciones de cada visitante; si en la ventana ya hay `N`, se responde **429 Too Many Requests** con `Retry-After`. Además, un **presupuesto global** (turnos de Gemini por día) protege el costo aunque lleguen muchos visitantes distintos. Al agotarse, se **degrada con gracia**: el bot ofrece la página en vez de fallar.

**3. Memoria acotada.** Todo lo que crece con el tráfico (conversaciones, imágenes, contadores) necesita un tope y una regla para olvidar: por inactividad (TTL) y por cantidad (desalojar al más viejo, como una caché LRU). Un `Map` de JavaScript recuerda el orden de inserción: si se reinserta al usarlo, el primero siempre es el más viejo.

**4. Datos de prueba que se limpian solos.** Marca los datos de la demo (celulares `399…`) para poder borrarlos con seguridad y sin tocar los reales.

**Ejercicio.** En `tests/whatsapp.demo.test.ts`, agrega un caso: un visitante con una cookie válida de un número que ya fue desalojado vuelve a escribir. ¿Qué pasa con su historial? ¿Y con su límite de mensajes? Explica por qué está bien.

**Pregunta de entrevista.** *"¿Cómo expones una demo con IA en internet sin que te cueste una fortuna?"* → Identidad del lado del servidor (cookie firmada o sesión), límite por usuario (429), presupuesto global con degradación (sin IA cuando se acaba), entradas cortas, memoria acotada y datos de prueba que se limpian solos.

**Para leer más:** [MDN: Set-Cookie](https://developer.mozilla.org/es/docs/Web/HTTP/Headers/Set-Cookie) · [MDN: 429 Too Many Requests](https://developer.mozilla.org/es/docs/Web/HTTP/Status/429).

## 30. Multi-tenant: varias empresas en una misma base ⭐

**El problema.** Un SaaS atiende a muchos clientes (aquí, barberías) con el mismo código. Cada uno debe ver **solo lo suyo**. Hay tres formas clásicas:

| Modelo | Cómo | A favor | En contra |
|---|---|---|---|
| Una base por cliente | `barberia_filo`, `barberia_norte`… | Aislamiento total | Caro, y cada migración se corre N veces |
| Un esquema por cliente | `filo.barbers`, `norte.barbers` | Aislamiento bueno | Igual de difícil de migrar; Postgres sufre con miles de esquemas |
| **Tablas compartidas con `shop_id`** | Una columna en cada tabla | Barato y una sola migración | Hay que filtrar SIEMPRE (si se olvida, se filtran datos) |

Elegimos el tercero y lo blindamos en capas:

1. **Código:** cada función recibe `shopId` y cada consulta lleva `WHERE shop_id = $1`.
2. **Llaves compuestas** `(shop_id, id)`: la base impide que una cita apunte al barbero de otra barbería, aunque el código se equivoque.
3. **Row Level Security** (siguiente rama): la base filtra sola según la barbería de la transacción.

**Detalles que muestran experiencia**

- **Ids legibles por cliente** (`A001` en cada barbería) con un contador por fila y un trigger, en vez de una secuencia global: el `UPDATE ... RETURNING` bloquea la fila de la barbería, así dos inserciones simultáneas no repiten número.
- **Las restricciones también son por cliente:** el `EXCLUDE` anti-cruce incluye `shop_id`; sin eso, el `carlos` de una barbería bloquearía la agenda del `carlos` de otra.
- **Migrar sin romper:** agregar la columna como opcional → llenarla → volverla `NOT NULL`. Así la migración funciona con datos que ya existen.
- **Validación dinámica:** un `z.enum(['carlos', ...])` fijo no sirve cuando cada cliente tiene sus datos: Zod valida la forma y la base dice si existe.

**Ejercicio.** En `tests/shops.test.ts`, agrega una prueba: un cliente de Norte con el mismo celular que uno de Filo pregunta "mis citas" por la API con `?shop=norte`. ¿Qué debe ver?

**Pregunta de entrevista.** *"¿Cómo diseñarías una base de datos para un SaaS con muchos clientes?"* → Comparar los tres modelos, elegir tablas compartidas por costo y operación, y explicar las capas de protección: `tenant_id` en toda consulta, llaves compuestas, RLS en la base, y pruebas con dos clientes en cada funcionalidad.

**Para leer más:** [AWS: Multi-tenant SaaS partitioning models for PostgreSQL](https://docs.aws.amazon.com/prescriptive-guidance/latest/saas-multitenant-managed-postgresql/partitioning-models.html) · [PostgreSQL: Row Security Policies](https://www.postgresql.org/docs/current/ddl-rowsecurity.html).

## 31. Row Level Security: que la base de datos también proteja ⭐

**La idea.** Con muchas empresas en las mismas tablas (tema 30), el peligro es un `WHERE shop_id = …` olvidado. Row Level Security (RLS) hace que **Postgres mismo** filtre las filas según una política, aunque la consulta no lo pida.

```sql
ALTER TABLE barbers ENABLE ROW LEVEL SECURITY;
CREATE POLICY shop_isolation ON barbers
  USING (shop_id = current_shop_id())       -- qué filas se ven / se pueden cambiar o borrar
  WITH CHECK (shop_id = current_shop_id()); -- qué filas se pueden escribir
```

**Las trampas (las que preguntan en entrevistas)**

1. **El dueño de la tabla y los roles con `BYPASSRLS` se saltan las políticas.** En Neon, el usuario que te dan tiene `BYPASSRLS`. Por eso la API cambia a un rol sin privilegios (`app_user`) en cada transacción.
2. **¿Cómo sabe Postgres la empresa en curso?** Con una variable de la transacción: `set_config('app.shop_id', '…', true)`. El `true` la hace local a la transacción.
3. **Poolers (PgBouncer):** en modo transacción, cada transacción puede ir a otra conexión. Por eso rol y variable van con `LOCAL`: nacen y mueren con la transacción. Con `SET` de sesión, la barbería de una petición podría "pegarse" a la de otra.
4. **Fallar cerrado:** si la variable no está, la política compara con NULL y no devuelve nada. Mejor una lista vacía que los datos de todos.
5. **No es la única barrera:** el código sigue filtrando por `shop_id` y las llaves compuestas impiden mezclar datos. RLS es la red de seguridad, no el diseño principal.

**Probarlo bien:** escribe a propósito consultas *sin* el `WHERE` y comprueba que solo ven su empresa (`tests/rls.test.ts`). Y agrega una prueba de arquitectura que falle si alguien usa el Pool directo donde no debe.

**Ejercicio.** En `tests/rls.test.ts`, agrega una prueba: dentro de `withShop(NORTE)`, `SELECT` de una cita de Filo **por su id** (`WHERE id = 'A001'`). ¿Qué devuelve y por qué no da error?

**Pregunta de entrevista.** *"Usas RLS en Postgres y aun así un usuario vio datos de otro cliente. ¿Qué revisarías?"* → Que la API no se conecte con el dueño de las tablas o con un rol con `BYPASSRLS`; que la variable de la empresa sea local a la transacción (pooler); que la política tenga `WITH CHECK` además de `USING`; que no haya funciones `SECURITY DEFINER` que lean sin filtro; y que las tablas nuevas también tengan RLS.

**Para leer más:** [PostgreSQL: Row Security Policies](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) · [Neon: Row-Level Security](https://neon.com/docs/guides/row-level-security).

## 32. Login seguro: contraseñas, sesiones y "olvidé mi contraseña" ⭐

**1. Contraseñas: nunca cifradas, siempre "hasheadas" con un algoritmo lento.** Un hash rápido (SHA-256) se prueba a miles de millones por segundo con una GPU. scrypt, bcrypt o Argon2 son lentos y gastan memoria a propósito. Cada contraseña lleva su **sal** (bytes al azar), así dos personas con la misma contraseña tienen hashes distintos y no sirven tablas precalculadas. Guardar los parámetros dentro del hash (`scrypt$N$r$p$sal$hash`) permite subirlos con el tiempo.

**2. Sesiones con cookie, no tokens en localStorage.** La cookie `HttpOnly` no la puede leer el JavaScript (si hay un XSS, no se roba la sesión); `Secure` solo viaja por HTTPS; `SameSite=Lax` no se manda en un POST desde otro sitio (protege de CSRF). En la base se guarda el **hash** del token: si alguien copia la base, no puede entrar. Y cerrar sesión **borra** la sesión del servidor (con un JWT sin estado eso no se puede sin una lista negra).

**3. No regalar información:**
- Login: el mismo mensaje y **el mismo tiempo** si el correo no existe o la contraseña está mal (se calcula un scrypt contra un hash falso).
- "Olvidé mi contraseña": la misma respuesta exista o no la cuenta.

**4. Frenar a quien adivina:** límite de intentos por cuenta (429 + `Retry-After`). Pasado el límite, ni la contraseña correcta entra: si entrara, el atacante sabría que acertó.

**5. "Olvidé mi contraseña" bien hecho:** token al azar de un solo uso, que vence pronto (1 h), guardado como hash; al usarlo se cierran **todas** las sesiones (si alguien te robó una, la pierde).

**Ejercicio.** Agrega a `tests/auth.test.ts` una prueba: un dueño con dos sesiones abiertas (dos `request.agent`) cierra sesión en una. ¿La otra sigue activa? ¿Debería?

**Pregunta de entrevista.** *"¿Cookies o JWT en localStorage para la sesión de una app web?"* → Cookie `HttpOnly` + `Secure` + `SameSite` con sesión en el servidor: el JavaScript no puede robarla, se puede revocar al instante (logout, cambio de contraseña) y el servidor guarda solo su hash. El JWT en localStorage queda expuesto a XSS y no se puede revocar sin estado extra. JWT tiene sentido entre servicios o en APIs para terceros.

**Para leer más:** [OWASP: Password Storage Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html) · [OWASP: Session Management Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html).

## 33. Una app, dos mundos: rutas, sesión y caché en el frontend

**1. Router con tipos.** Con TanStack Router las rutas se declaran en código y TypeScript las conoce: `navigate({ to: "/panel/$slug/agenda", params: { slug } })` falla al compilar si la ruta no existe o falta un parámetro. `validateSearch` valida los `?parámetros` con Zod, igual que la API valida sus entradas.

**2. El estado que importa va en la URL.** El día y la vista de la agenda (`?dia=2026-12-15&vista=semana`) no viven en un `useState`: así funcionan el botón atrás, recargar la página y compartir el enlace.

**3. La web no maneja la sesión.** La cookie es `httpOnly`: el JavaScript no la ve. La web solo pregunta `/auth/me`: si responde 401, manda a `/panel/entrar?next=…` y después de entrar vuelve a donde estaba.

**4. Caché y seguridad.** TanStack Query guarda respuestas en memoria. Al cerrar sesión hay que borrarla (`queryClient.clear()`), o el siguiente que use ese navegador vería la agenda del anterior. Después de crear o cancelar, se invalida la agenda para pedirla de nuevo (`invalidateQueries`), y se refresca sola cada minuto porque otros canales (WhatsApp, la web) también crean citas.

**5. Las reglas viven en el servidor.** El panel no decide si una hora está libre: le pide al servidor las horas libres (`/slots`) y el servidor vuelve a revisar todo al guardar. El frontend valida para dar errores rápidos, no para proteger.

**Ejercicio.** En la vista del día, agrega un aviso cuando una cita `booked` ya terminó hace más de 15 minutos y nadie marcó "no vino" (pista: compara `minutesOf(a.end)` con `nowMinutesInBogota()`).

**Pregunta de entrevista.** *"¿Dónde guardas el estado en una app React: useState, contexto, URL o caché del servidor?"* → Lo que viene del servidor, en una caché de servidor (TanStack Query) con invalidación; lo que define "qué estoy viendo" y debe sobrevivir a recargar o compartirse, en la URL; lo que es efímero de un componente (un modal abierto), en `useState`; contexto solo para lo global que no viene del servidor (tema).

**Para leer más:** [TanStack Router: Search params](https://tanstack.com/router/latest/docs/framework/react/guide/search-params) · [TanStack Query: Query invalidation](https://tanstack.com/query/latest/docs/framework/react/guides/query-invalidation).

## 34. Horarios: rangos, restas y restricciones en la base ⭐

**1. Modelar un horario.** Un horario no es "días de trabajo + hora de abrir y cerrar": hay pausas, días distintos y ausencias. Se guarda como **tramos** (`weekday`, `start_min`, `end_min`): minutos desde las 00:00 son fáciles de comparar y no dependen de la zona horaria. Las ausencias sí son fechas reales (`timestamptz`), porque pasan una vez.

**2. Disponibilidad = resta.** Horas libres = tramos del día − ausencias − citas. Se recorre cada tramo de 10 en 10 minutos y una hora sirve si el servicio cabe **completo** en el tramo y no toca ni ausencias ni citas. Dos rangos `[a,b)` y `[c,d)` se cruzan si `a < d && c < b` (la misma fórmula de los cruces de citas).

**3. Que la base cuide la regla.** `EXCLUDE USING gist (... int4range(start_min, end_min) WITH &&)` hace imposible guardar dos tramos pisados, aunque el código tenga un error. Los rangos `[)` dejan que 9–12 y 12–15 convivan.

**4. Derivar en vez de duplicar.** Los "días de trabajo" y el horario de la barbería se calculan de los tramos (`array_agg`, mínimo y máximo). Si se guardaran aparte, tarde o temprano dirían algo distinto.

**5. No borrar por debajo del usuario.** Cambiar un horario puede dejar citas por fuera. En vez de cancelarlas solas o bloquear el cambio, la API lo guarda y devuelve los `conflicts`: decide el dueño, que conoce a sus clientes. Desactivar un barbero sí se bloquea (409) mientras tenga citas, porque dejaría reservas sin nadie que las atienda.

**Ejercicio.** Agrega "feriados de la barbería" (`shop_closures`): una fecha en que nadie trabaja. ¿Dónde entra en la resta y qué prueba escribirías primero?

**Pregunta de entrevista.** *"¿Cómo evitas reservas dobles o datos que se pisan cuando hay varias peticiones a la vez?"* → Validar en el código da buenos mensajes, pero la garantía es una restricción en la base (`EXCLUDE`/`UNIQUE`): si dos peticiones llegan juntas, una falla aunque las dos hayan pasado la validación.

**Para leer más:** [PostgreSQL: Range types y exclusion constraints](https://www.postgresql.org/docs/current/rangetypes.html#RANGETYPES-CONSTRAINT).

## 35. Formularios de estructuras anidadas: estado local, validación y resultado del servidor

**1. Copia local, no edición directa.** El editor de horario trabaja sobre una copia (`useState(() => toWeek(barber.hours))`) y solo al guardar la manda. Así el dueño puede probar, deshacer y cancelar sin tocar nada. "¿Hay cambios?" se responde comparando la copia con lo que vino del servidor (`dirty`), y el botón Guardar se apaga si no los hay.

**2. Actualizar sin mutar.** React compara por referencia: si cambias `week[2].push(...)` sobre el mismo objeto, no se repinta. La función `update` clona la semana, aplica el cambio y llama `setWeek` con el objeto nuevo.

**3. Transformar en los bordes.** La API habla en lista plana (`[{weekday, start, end}]`); la pantalla piensa en "un día con sus tramos". `toWeek`/`fromWeek` convierten en la entrada y en la salida, y el resto del componente usa la forma cómoda.

**4. Validar dos veces, con motivos distintos.** La web valida (`weekProblem`) para dar el error en el momento y en palabras del dueño ("Martes: dos tramos se pisan"). El servidor vuelve a validar (Zod + `EXCLUDE`) porque es quien protege los datos.

**5. La respuesta del servidor también informa.** Guardar devuelve `conflicts`: citas que quedaron por fuera. La interfaz no las oculta ni las cancela; las muestra con un "Llamar". Una buena API no solo dice "OK", dice qué consecuencias tuvo.

**Ejercicio.** Agrega "Deshacer cambios" en el editor de horario: vuelve la copia local a lo que vino del servidor. ¿Qué valor usas y por qué no hace falta pedir nada a la API?

**Pregunta de entrevista.** *"¿Formularios controlados o no controlados en React? ¿Cuándo usarías una librería como React Hook Form?"* → Controlados (estado en React) cuando la pantalla reacciona a lo que se escribe (avisos en vivo, campos que aparecen, `dirty`). Para formularios grandes con muchos campos y validación por esquema, una librería evita repintar todo en cada tecla y ordena errores por campo; con pocos campos, `useState` es más simple.

**Para leer más:** [React: Updating objects in state](https://react.dev/learn/updating-objects-in-state) · [React: Updating arrays in state](https://react.dev/learn/updating-arrays-in-state).

## 36. De un diseño generado a componentes: tokens, no copiar y pegar

**1. El HTML de una herramienta es referencia, no código.** Stitch entrega páginas estáticas con Tailwind por CDN y datos inventados. Copiarlas dejaría 22 archivos repetidos y sin lógica. Lo que se toma es el **sistema**: colores con su rol, tipografías, radios, espacios y los patrones (menú lateral, tarjetas de cifras, tabla por barbero).

**2. Tokens primero.** Los colores viven en variables CSS (`--accent`, `--accent-container`…) y Tailwind las convierte en clases (`bg-accent-container`). Cambiar el dorado es cambiar una línea, y el panel no hereda por accidente el tema de la reserva: se fija con `data-theme="oro"`.

**3. Pocos componentes, muchas pantallas.** `Button`, `Badge`, `Card`, `Sheet`, `Toggle`… se escriben una vez en `ui.tsx`. Si mañana el diseño cambia los bordes, se cambia ahí y cambian todas las pantallas.

**4. Un solo componente, dos formas.** La misma `Sheet` es hoja desde abajo en el celular y panel lateral en computador (clases `lg:`). El menú lateral y las pestañas de abajo salen del mismo arreglo `SECTIONS`.

**5. Derivar en vez de pedir.** Los números del Inicio salen de la agenda que ya se pedía (`metrics.ts`). Antes de crear un endpoint, pregunta si el dato ya llega.

**Ejercicio.** Agrega en el Inicio "Barbero con más citas esta semana" usando solo `agenda.appointments`. ¿Dónde va la función y cómo la pruebas sin React?

**Pregunta de entrevista.** *"¿Cómo mantienes consistente la interfaz cuando crece?"* → Un sistema de diseño en tokens (colores, tipografía, espacios) y una capa de componentes base; las pantallas solo combinan componentes. Nada de colores escritos a mano en las pantallas.

**Para leer más:** [Tailwind CSS: Theme variables](https://tailwindcss.com/docs/theme) · [Lucide React](https://lucide.dev/guide/packages/lucide-react).

## 37. Relaciones muchos a muchos y datos que no deben cambiar hacia atrás ⭐

**1. Tabla intermedia.** "Un barbero hace varios servicios y un servicio lo hacen varios barberos" es muchos a muchos: no cabe en una columna. Se usa una tabla con las dos llaves (`barber_services`: barbero + servicio) y su llave primaria es la pareja, así no se repite. Borrar un barbero o un servicio borra sus filas (`ON DELETE CASCADE`).

**2. Reemplazar la lista completa.** Para guardar "quién hace este servicio" se borra lo que había y se inserta la lista nueva, en una sola transacción. Es más simple que calcular qué se agregó y qué se quitó, y nunca queda a medias.

**3. Snapshot del precio.** Una cita es un hecho del pasado: se cobró lo que valía ese día. Si el precio se lee siempre del servicio, subirlo "cambia" la plata de citas viejas y los reportes mienten. Por eso la cita guarda su propio `price_cop`. Lo mismo pasa con la hora de fin: cambiar la duración no mueve citas ya hechas.

**4. Desactivar en vez de borrar.** Borrar un servicio rompería las citas que lo usan (o se las llevaría con él). Con `active = false` deja de ofrecerse y el historial sigue completo. Igual que con los barberos.

**5. Una regla, un lugar.** "El barbero tiene que hacer el servicio" vive en una sola función (`barberYServicio`) que usan listar horas y reservar. La web, WhatsApp, el MCP y el panel pasan por ahí.

**Ejercicio.** Agrega un precio distinto por barbero (el corte con el barbero senior vale más). ¿Dónde guardarías ese precio y qué cambia en el trigger que copia el precio a la cita?

**Pregunta de entrevista.** *"¿Por qué duplicar el precio en la tabla de pedidos si ya está en productos?"* → Porque son datos distintos: el precio del producto es el de hoy; el del pedido es el que se cobró. Normalizar no significa perder historia.

**Para leer más:** [PostgreSQL: Foreign keys y ON DELETE](https://www.postgresql.org/docs/current/ddl-constraints.html#DDL-CONSTRAINTS-FK).

## 38. Configuración por cliente: del código a la base de datos

**1. Lo que cambia por cliente no va en el código.** Un `config.ts` o una variable de entorno sirven para una sola barbería. En un SaaS cada barbería edita sus datos sin que nadie despliegue nada: van en la base, junto a la barbería (`shops`).

**2. Valores por defecto inteligentes.** El horario en palabras es opcional: si el dueño no lo escribe, se calcula con los horarios de los barberos. Así nunca queda vacío y no se contradice con la agenda.

**3. Permisos por columna.** `GRANT UPDATE (name, address, …) ON shops` deja que la API cambie los datos públicos pero no el `slug` (que está en los enlaces) ni el contador de citas. La base protege lo que el código podría olvidar.

**4. El contexto viaja con la petición.** La web de reservas no adivina la barbería: la sesión del enlace la dice, y desde ahí todas las llamadas llevan `?shop=`. Un dato global ("la barbería por defecto") es justo el tipo de atajo que rompe un sistema multi-tenant.

**5. Leer en caliente con respaldo.** El bot pide el perfil en cada mensaje (`ShopSource` puede ser una función) y, si la base falla, usa las variables de entorno. Los cambios se ven al instante y un fallo no deja al bot mudo.

**Ejercicio.** Agrega "días festivos cerrados" a Ajustes: una lista de fechas. ¿Dónde se guarda, cómo cambia el horario en palabras y qué regla de reserva hay que tocar?

**Pregunta de entrevista.** *"¿Cómo manejas configuración distinta para cada cliente de un SaaS?"* → Lo que es del cliente (marca, datos, preferencias) en la base, por tenant, editable desde la app; lo que es del despliegue (llaves, URLs de servicios) en variables de entorno. Y valores por defecto para que un cliente nuevo funcione sin llenar nada.

**Para leer más:** [PostgreSQL: GRANT por columnas](https://www.postgresql.org/docs/current/sql-grant.html).


## 39. Subir archivos: almacenamiento de objetos, URLs públicas y validar lo que llega ⭐

**1. Los archivos no van en la base.** La base guarda la **URL**; la imagen va a un almacenamiento de objetos (S3, R2, Neon Object Storage). Es más barato, no infla los respaldos y se sirve directo al navegador.

**2. S3 es un idioma, no un proveedor.** Neon, Cloudflare R2, MinIO y AWS hablan la misma API. Cada petición va firmada (Signature V4: HMAC encadenado con fecha, región y servicio). Por eso se puede firmar a mano en vez de instalar el SDK, y probarlo con el ejemplo publicado por AWS.

**3. Una interfaz, varios guardados.** `Storage { put, remove }` con tres versiones: S3 (producción), disco (desarrollo) y memoria (pruebas). El resto del código no sabe cuál está usando: inyección de dependencias sin framework.

**4. Nunca confíes en el Content-Type.** Cualquiera manda `image/jpeg` con un script adentro. Se miran los primeros bytes ("número mágico": `FF D8 FF` = JPEG, `89 50 4E 47` = PNG). Y límite de tamaño en el servidor (413), aunque la web ya achique.

**5. Nombres únicos en vez de sobrescribir.** `luis-a3f9c1.jpg` y luego `luis-77b2e0.jpg`: como la URL cambia, se puede cachear "para siempre" (`immutable`) sin que nadie vea la foto vieja. Orden seguro: subir la nueva → guardar la URL → borrar la vieja. Si algo falla en el medio, queda un archivo huérfano, nunca una barbería sin foto.

**6. Trabajo en el cliente.** Achicar en el navegador (canvas) ahorra datos al usuario y evita librerías nativas en el servidor (`sharp`).

**Ejercicio.** Escribe un script que liste los archivos del bucket que ninguna fila de la base usa (huérfanos) y los borre.

**Pregunta de entrevista.** *"¿Cómo implementarías la subida de fotos de perfil?"* → Almacenamiento de objetos con URL pública (o URLs firmadas si son privadas), validación de tipo por contenido y de tamaño en el servidor, nombres únicos para la caché, borrar la anterior, y redimensionar antes (cliente o un worker).

**Para leer más:** [AWS: Signature Version 4](https://docs.aws.amazon.com/AmazonS3/latest/API/sig-v4-header-based-auth.html) · [Lista de firmas de archivos](https://en.wikipedia.org/wiki/List_of_file_signatures).

## 40. Multi-tenant en integraciones externas: enrutar por identificador y guardar secretos de clientes ⭐

**1. Un webhook, muchos clientes.** Meta manda todos los mensajes a la misma URL. Lo que dice de quién es cada uno es un dato del mensaje (`phone_number_id`). La primera tarea del webhook es resolver el tenant con ese dato y, desde ahí, todo corre "como" esa barbería.

**2. Cuándo NO usar RLS.** La tabla de números se consulta antes de saber la barbería, así que RLS (que filtra por la barbería actual) no aplica. La protección es otra: ningún permiso para el rol de la app y un solo módulo que la lee.

**3. Secretos de los clientes: cifrado en la aplicación.** Un token de Meta en texto plano en la base es un riesgo si se filtra un respaldo. AES-256-GCM cifra y además autentica: si cambian un byte, descifrar falla. La llave vive fuera de la base (variable de entorno). IV aleatorio por cada cifrado.

**4. Validar contra el proveedor antes de guardar.** Un token mal copiado se descubre al guardarlo (GET al número en la Graph API), no cuando un cliente escribe y nadie le responde.

**5. Instancias por tenant, creadas al vuelo.** Un bot por número, en caché por (barbería, número, huella del token): si cambia el token, la clave cambia y se arma uno nuevo. Al cambiar números se vacía la caché.

**Ejercicio.** Agrega un endpoint "enviar mensaje de prueba" que mande un texto al celular del dueño desde el número conectado.

**Pregunta de entrevista.** *"¿Cómo guardarías credenciales de terceros que te dan tus clientes?"* → Cifradas en la aplicación con una llave fuera de la base (o un gestor de secretos / KMS), nunca devueltas al cliente, validadas al guardarlas, con rotación posible y registro de quién las cambió.

**Para leer más:** [Node.js crypto: AES-GCM](https://nodejs.org/api/crypto.html#class-cipher) · [Meta: webhooks de WhatsApp](https://developers.facebook.com/docs/whatsapp/cloud-api/webhooks).

## 41. Onboarding: llevar a un usuario nuevo al "momento de valor" ⭐

**1. El problema del lienzo vacío.** Un producto que arranca vacío pide demasiadas decisiones a alguien que aún no sabe usarlo. El asistente pide lo mínimo para el primer resultado útil (recibir una cita) y deja el resto para después.

**2. Buenos valores por defecto.** Servicios comunes ya escritos con precios típicos, el dueño ya puesto como primer barbero, martes a sábado de 9 a 7. Editar es más fácil que inventar.

**3. Un solo envío, todo o nada.** Si el asistente guardara paso por paso, cerrar la pestaña a la mitad dejaría barberos sin servicios. Se junta todo en el navegador y la API lo guarda en una transacción: o queda la barbería completa, o nada.

**4. Validar con el mismo esquema en los dos lados.** `SetupBody` (Zod) se usa en la web para mostrar el error en el paso correcto, y en la API para no confiar en el navegador.

**5. Una bandera de estado, no adivinar.** `setup_done_at` dice si falta el asistente. Mejor que deducirlo ("¿tiene barberos?"): una barbería puede borrar todos sus barberos y no por eso es nueva.

**6. Siempre una salida.** "Lo configuro después" respeta a quien prefiere explorar solo.

**Ejercicio.** Mide en cuántos minutos llega un usuario nuevo a su primera cita agendada (guarda la hora del registro y la de la primera cita) y muéstralo en un panel interno.

**Pregunta de entrevista.** *"¿Cómo diseñarías el onboarding de un SaaS?"* → Identificar el primer momento de valor, pedir solo lo necesario para llegar ahí, valores por defecto editables, guardar de forma atómica, permitir saltarlo, y medir cuántos lo terminan.

**Para leer más:** [Nielsen Norman Group: Onboarding](https://www.nngroup.com/articles/mobile-app-onboarding/).

---

## 42. Autorización por ruta: la superficie expuesta es la que cuenta ⭐

**1. Rutas viejas que nadie usa siguen abiertas.** `POST /appointments/:id/cancel` nació para probar la API con `curl`. Al pasar a producción nadie la llamaba, pero seguía ahí, sin sesión: quien adivinara `A001` cancelaba la cita de otro. Una ruta que ya no se usa no es "inofensiva": es superficie de ataque sin dueño.

**2. IDOR / BOLA.** Es cuando el servidor acepta un identificador (`A001`, un celular) y actúa sin comprobar que quien pregunta tiene derecho a ese recurso. Es el riesgo n.º 1 de la lista OWASP API Security Top 10. Ids consecutivos lo hacen trivial de explotar; ids aleatorios ayudan, pero **no sustituyen** la comprobación.

**3. Cómo se decide quién puede qué.** Cada ruta debe caer en una de tres: pública de solo lectura (catálogo, horarios), autorizada por un secreto de un solo uso (el enlace de sesión) o autorizada por una sesión de usuario (`requireOwner` + `requireShop`). Si no encaja en ninguna, se borra.

**4. Pruebas negativas.** No basta probar que el dueño puede cancelar; hay que probar que un anónimo **no** puede y que la cita queda intacta (`tests/api.test.ts`). Esa prueba es la que avisa si alguien reabre la ruta por error.

**5. Reducir antes que proteger.** Lo más barato y seguro fue borrar código. Antes de añadir autenticación a algo, pregunta si hace falta que exista.

**Ejercicio.** Lista todas las rutas de tu API y marca, para cada una, quién puede llamarla (nadie, cualquiera, quien tiene un token, un usuario con sesión). Busca las que no sabes explicar.

**Pregunta de entrevista.** *"¿Qué es un IDOR y cómo lo previenes?"* → Acceso a un recurso por su id sin verificar que pertenece al usuario; se previene autorizando en el servidor cada acceso (dueño del recurso o tenant), no confiando en que el id sea difícil de adivinar, y con pruebas negativas.

**Para leer más:** [OWASP API1:2023 Broken Object Level Authorization](https://owasp.org/API-Security/editions/2023/en/0xa1-broken-object-level-authorization/).
## 43. Límite de peticiones: proteger los recursos que se gastan ⭐

**1. No es solo contra "hackers": es contra tu propia factura y tu memoria.** Cada login hace scrypt: 32 MB y 100 ms a propósito. Es lo que lo hace seguro contra contraseñas robadas, y a la vez lo que permite tumbar el servidor con pocas peticiones. Una función cara necesita un freno.

**2. Dos capas.** Por IP frena al cliente que repite. Pero la IP se puede falsear (cabecera `X-Forwarded-For`) o rotar. Por eso hay también un techo global por grupo de rutas: aunque llegue de mil IP, el total no pasa del límite.

**3. Ventana deslizante.** Guardas la hora de cada intento y cuentas los de los últimos N minutos. Es más justa que "cada hora en punto" y es corta de escribir.

**4. Confiar solo en tus proxies.** `req.ip` sale del `X-Forwarded-For` contando desde la derecha; cada proxy tuyo agrega una IP al final. Lo que un cliente escriba a la izquierda no debe creerse. `trust proxy = N` es "confío en los N de la derecha".

**4b. Mídelo, no lo supongas.** Contar "N proxies desde la derecha" depende de cuántos y cuáles saltos hay de verdad, y los intermedios pueden cambiar entre peticiones (aquí: nodos de Vercel y Cloudflare). La prueba que lo delató: el décimo primer intento no dio 429. Un log temporal con hashes de cada entrada del `X-Forwarded-For` mostró cuál se mantenía fija (la primera, la IP real). Aprendizaje: un control de seguridad sin prueba en el entorno real no está verificado.

**5. Concurrencia acotada.** El límite por minuto no basta si 20 peticiones llegan al mismo segundo. Un semáforo (máximo 2 scrypt a la vez, el resto en fila) acota la memoria pico sin rechazar a nadie.

**6. Limpiar lo que se acumula.** Cada contador y cada fila de fallos que nunca se borra es una fuga de memoria con permiso: barre los vencidos.

**7. Honestidad sobre los límites.** En memoria se pierde al reiniciar y no se comparte entre instancias. Para una sola instancia está bien; si escalas, va a la base o a Redis.

**Ejercicio.** Con 6 `curl` en paralelo contra `/auth/login` en tu entorno local (límite bajado a 3), comprueba que los últimos reciben 429 y que `Retry-After` baja con el tiempo.

**Pregunta de entrevista.** *"¿Cómo evitarías que alguien tumbe tu API con peticiones de login?"* → Límite por IP y por cuenta, techo global en las rutas caras, tope de concurrencia en el hash, respuestas 429 con `Retry-After`, y ojo con confiar en `X-Forwarded-For`.

**Para leer más:** [OWASP API4:2023 Unrestricted Resource Consumption](https://owasp.org/API-Security/editions/2023/en/0xa4-unrestricted-resource-consumption/).

## 44. Bloqueo de cuentas sin regalarle el candado al atacante ⭐

**1. Bloquear por cuenta es un arma.** Si 5 fallos cierran la cuenta de `ana@x.com` para todo el mundo, cualquiera puede dejar fuera a Ana sin saber su contraseña. Defender tu sistema no puede darle un botón de "apagar a este usuario" a un tercero.

**2. Bloquea al que se equivoca, no a la víctima.** Cuenta los fallos por pareja (correo, IP): el atacante se encierra a sí mismo y la víctima, desde otra red, sigue entrando.

**3. Un techo por cuenta, alto.** Para quien rota IP: pasado un número grande de fallos de todas las IP juntas, se cierra ese correo. Con la pareja bastan 5; con el techo, 30 (más que un humano torpe, poco para un script).

**4. Siempre una salida.** El enlace de "olvidé mi contraseña" llega al correo del dueño, que el atacante no controla: restablecer limpia los fallos. Un bloqueo sin salida es un daño permanente.

**5. El MFA hace que el bloqueo deje de ser la única defensa.** Con un segundo factor, adivinar la contraseña no basta y el bloqueo se puede relajar (SEC-03b).

**6. Cuidado con los datos que metes en una clave.** Guardar `correo + separador + IP` en una columna de texto evita una migración, pero si el separador puede venir del usuario, alguien puede fabricar claves ajenas. Se rechaza el separador en la entrada.

**Ejercicio.** Con dos "IP" distintas (cabecera `X-Forwarded-For` en las pruebas) bloquea una y comprueba que la otra sigue entrando; luego manda 30 fallos desde 30 IP y comprueba el techo.

**Pregunta de entrevista.** *"Si bloqueas la cuenta tras N intentos, ¿qué ataque abres?"* → Denegación de servicio de cuenta: un tercero puede bloquear a cualquiera. Se mitiga bloqueando por (cuenta, origen), con techo alto por cuenta, salida por correo y MFA.

**Para leer más:** [OWASP Authentication Cheat Sheet: Account Lockout](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html).

## 45. Verificación en dos pasos (TOTP): qué protege y qué no ⭐

**1. Qué es TOTP.** Servidor y celular comparten un secreto. Cada 30 segundos ambos calculan `HMAC(secreto, número de paso)` y se quedan con 6 dígitos. No viaja nada por SMS ni internet.

**2. La contraseña no crea sesión.** Con MFA, acertarla solo da un *reto* de corta vida y un solo uso. La cookie sale después del código. Si creas la sesión antes "y luego pides el código", el segundo paso es decoración.

**3. Un código de 6 dígitos se adivina si no lo frenas.** Límite de intentos por cuenta e IP, igual que con la contraseña.

**4. No aceptar dos veces.** Guarda el último paso usado y exige uno mayor, con un `UPDATE ... WHERE last_step < $nuevo` atómico.

**5. Planear la pérdida.** Códigos de recuperación de un solo uso, guardados con hash. Y decidir qué pasa si también se pierden.

**6. Que no sea la puerta de atrás.** Activar y desactivar piden la contraseña; restablecerla por correo no apaga el MFA.

**7. Lo que no cubre.** Robo de una sesión ya abierta, ni una página falsa que retransmita el código en vivo. Para eso están las passkeys.

**Ejercicio.** Calcula a mano (con el código de `src/api/totp.ts`) el código para el segundo 59 del RFC 6238 y comprueba que da `287082`.

**Pregunta de entrevista.** *"¿Cómo implementarías 2FA sin dejar huecos?"* → Reto intermedio en vez de sesión, límite de intentos, anti-repetición, secreto cifrado, códigos de recuperación y reglas claras para activar, desactivar y recuperar.

**Para leer más:** [RFC 6238](https://www.rfc-editor.org/rfc/rfc6238), [OWASP Multifactor Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html).

## 46. La pantalla de 2FA: un 401 no siempre es "sesión vencida" ⭐

**1. Distinguir los 401 por código, no por número.** "No hay sesión" (`UNAUTHENTICATED`) manda al login. "Código malo" (`MFA_INVALID_CODE`) o "reto vencido" (`MFA_CHALLENGE_EXPIRED`) también son 401, pero sacar al usuario por escribir mal un dígito es un error de UX y de lógica.

**2. Un 429 trae cuánto esperar.** La cabecera `Retry-After` llega en segundos (o como fecha HTTP). Léela en el cliente HTTP, una sola vez, y deja el botón desactivado con la cuenta regresiva en vez de dejar que la persona siga chocando.

**3. Los secretos no se cachean.** El secreto del QR, el reto y los códigos de recuperación no van a localStorage, a la URL, a los logs ni a un toast. En TanStack Query: mutaciones con `gcTime: 0` y `reset()` al cerrar.

**4. El QR se genera en el navegador.** Mandar el `otpauth://` a un servicio de QR externo le regala el secreto a un tercero.

**5. Un modal que no se cierra por accidente.** Si lo que muestra no se puede volver a ver (los códigos de recuperación), clic fuera y Escape solo piden confirmar.

**6. Lógica pura aparte.** Llevar las decisiones (qué error va a qué campo, cuándo reiniciar) a un módulo sin React permite probarlas sin navegador.

**Ejercicio.** En `web/src/panel/mfa.ts`, ¿qué devuelve `mfaErrorView` para un 401 `MFA_INVALID_CODE` al desactivar? ¿Por qué el mensaje es distinto que en el login?

**Pregunta de entrevista.** *"Tu frontend redirige al login con cualquier 401. ¿Qué problema tiene?"* → Mezcla autenticación (no hay sesión) con validación (dato incorrecto). Decide por el código de error del cuerpo.

**Para leer más:** [MDN: Retry-After](https://developer.mozilla.org/es/docs/Web/HTTP/Reference/Headers/Retry-After), [OWASP Multifactor Authentication Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Multifactor_Authentication_Cheat_Sheet.html).

## 47. Topes de gasto: contar antes de llamar a lo que cuesta ⭐

**La idea.** Cada mensaje de texto libre puede volverse varias llamadas pagas a Gemini. Si quien escribe decide cuántas veces pasa, decide tu factura. El tope se revisa **antes** de llamar.

**Tres niveles.** Por celular (una persona no acapara), por barbería (un inquilino no gasta lo de todos) y global (el techo de tu bolsillo). Se cuentan en una sola transacción: o suman los tres o ninguno.

**Dónde vive el contador.** En memoria es fácil, pero un reinicio lo pone en cero y en un plan gratis el servidor se duerme. Aquí está en Postgres, y `INSERT ... ON CONFLICT DO UPDATE ... WHERE count < tope` cuenta y decide en un paso, sin carreras entre dos mensajes simultáneos.

**Fallar cerrado.** Si no se puede contar, no se llama a la IA y se ofrece la página. El cliente sigue pudiendo reservar.

**Pregunta de entrevista.** *"¿Por qué no basta con un límite por conversación?"* → Porque la conversación es algo que el propio usuario puede reiniciar. El límite debe colgar de algo que no controle.

**Para leer más:** [OWASP API4:2023, consumo sin restricciones](https://owasp.org/API-Security/editions/2023/en/0xa4-unrestricted-resource-consumption/).

## 48. Cabeceras de seguridad: decirle al navegador qué no debe hacer ⭐

**La idea.** El servidor manda reglas con la página y el navegador las cumple. La principal es la CSP: una lista de dónde puede venir cada cosa. Si alguien inyecta `<script src="https://otro.sitio/robo.js">`, no se ejecuta.

**Clickjacking.** Ponen tu panel invisible dentro de su página y haces clic en "borrar" creyendo tocar otra cosa. `frame-ancestors 'none'` lo impide.

**Empezar estricto y probar.** `script-src 'self'` sin `'unsafe-inline'`: si algo legítimo se rompe, se ve en la consola y se permite solo eso.

**Lo que no hace.** No arregla un fallo en tu código: reduce lo que puede hacer quien lo encuentre.

**Pregunta de entrevista.** *"¿Qué pasa si pones `'unsafe-inline'` en `script-src`?"* → La CSP deja de frenar el ataque más común, el script inyectado en la propia página.

**Para leer más:** [MDN: Content-Security-Policy](https://developer.mozilla.org/es/docs/Web/HTTP/Guides/CSP), [OWASP Secure Headers](https://owasp.org/www-project-secure-headers/).

## 49. Dependencias: el código que no escribiste también es tuyo ⭐

**La idea.** Instalas 10 paquetes y llegan cientos. Un fallo en cualquiera viaja con tu aplicación.

**Leer `npm audit` con criterio.** Dos preguntas: ¿llega a producción o solo se usa al programar? (`--omit=dev`) y ¿tu código usa la parte afectada? No todo lo rojo urge igual.

**`--force` no es un arreglo gratis.** Puede cambiar una versión mayor y romper cosas.

**Automatizar.** El CI frena lo grave y Dependabot propone las actualizaciones; tú revisas y mergeas.

**Pregunta de entrevista.** *"`npm audit` muestra 19 vulnerabilidades. ¿Qué haces?"* → Separo producción de desarrollo, priorizo por gravedad y alcance, arreglo lo compatible y documento lo que dejo.

**Para leer más:** [npm audit](https://docs.npmjs.com/cli/commands/npm-audit), [Dependabot](https://docs.github.com/es/code-security/dependabot).

## 50. Retención de datos: lo que no guardas no se puede filtrar ⭐

**La idea.** Cada dato personal tiene una razón para existir y una fecha en que deja de tenerla. La Ley 1581 pide usarlo solo para lo que se recogió y atender a quien pide borrarlo.

**El plazo sale de la necesidad.** El registro de mensajes existe para no procesar dos veces un reenvío; Meta reintenta hasta 7 días, así que 8 bastan.

**Borrar o anonimizar.** La cita es historial del negocio: se le quita el nombre y el celular, y queda la hora y el servicio.

**Simulacro primero.** Un borrado no tiene deshacer: el comando muestra qué haría y pide `--confirmar`.

**Pregunta de entrevista.** *"Un usuario pide borrar sus datos, ¿qué haces con sus facturas o citas?"* → Anonimizo lo que el negocio debe conservar, borro el resto y explico el plazo en la política.

**Para leer más:** [SIC: protección de datos personales](https://www.sic.gov.co/tema/proteccion-de-datos-personales).

## 51. Copias de seguridad: solo cuenta la que has restaurado ⭐

**La idea.** Volver atrás en el proveedor sirve para el error de hace una hora, no para el que descubres el lunes.

**Cifrada.** La copia contiene todos los datos personales. Con AES-GCM, sin la clave no se lee y un archivo alterado se rechaza.

**Probar la restauración.** Un archivo que existe no es un archivo que sirve. Se restaura y se cuentan las filas.

**Las claves van aparte.** La copia guarda secretos cifrados; sin `MFA_KEY` no se pueden leer.

**Pregunta de entrevista.** *"¿Qué son RPO y RTO?"* → Cuántos datos aceptas perder (el tiempo desde la última copia) y cuánto tardas en volver a funcionar.

**Para leer más:** [pg_dump](https://www.postgresql.org/docs/current/app-pgdump.html).

## 52. Registro de auditoría: saber qué pasó ⭐

**La idea.** Un log técnico dice que algo falló; uno de auditoría dice quién hizo qué y cuándo.

**Qué no va.** Secretos ni datos de más: un registro con contraseñas es otra fuga.

**No debe romper nada.** Si anotar falla, se avisa en el log y la acción sigue.

**Tiene plazo.** La IP es un dato personal: se guarda lo necesario y se borra.

**Pregunta de entrevista.** *"¿Qué limita un registro guardado en la misma base?"* → Quien controle la base puede alterarlo; para evitarlo se envía también a un sistema aparte.

## 53. Mínimo privilegio en la base ⭐

**La idea.** El programa entra con los permisos que necesita para trabajar, no con los de quien construyó la base.

**Dueño y API son distintos.** El dueño migra y respalda; la API solo lee y escribe.

**La trampa.** El dueño se salta RLS. Al cambiar de usuario, una consulta global no falla: devuelve cero filas. Por eso las pruebas corren con el usuario limitado.

**Pregunta de entrevista.** *"¿Esto evita una inyección SQL?"* → No la evita; limita el daño. Se evita con consultas con parámetros.

**Para leer más:** [Roles en Neon](https://neon.com/docs/manage/roles).

## 54. Tiempos límite y registros: fallar a tiempo y sin datos ⭐

**La idea.** Todo lo que se espera de afuera (la base, un modelo, otra API) necesita un plazo. Sin él, una demora ajena se vuelve tu caída.

**Cortar de verdad.** Se avisa que se cancele (`AbortSignal`) y además se deja de esperar (`Promise.race`).

**Los errores sueltos tumban Node.** Un `EventEmitter` que emite `error` sin quien lo atienda detiene el proceso; el Pool de `pg` es uno.

**Registrar no es copiar.** Un log dice qué pasó, no con qué datos: es otra base de datos que casi nadie limpia.

**Pregunta de entrevista.** *"¿Por qué no basta un timeout en la consulta?"* → La conexión puede quedar ocupada; hay que descartarla.

## 55. Sesiones: dos relojes ⭐

**La idea.** Una sesión vence por dos motivos: cumplió su plazo máximo, o lleva demasiado sin usarse.

**Por qué los dos.** El de inactividad cubre el equipo que quedó abierto; el máximo cubre la cookie robada que alguien sigue usando.

**Sin escribir de más.** El último uso se guarda cada hora, no en cada petición.

**Orden al desplegar.** Primero la columna, después el código que la lee.

**Pregunta de entrevista.** *"¿Basta con que la cookie venza en el navegador?"* → No: el plazo lo tiene que hacer cumplir el servidor.

## 56. Cómo conservar el final de un mensaje con límite de longitud

En `src/whatsapp/assistant.ts`, `confirmBody` prepara primero el final del mensaje según la herramienta. Para una reserva con enlace incluye el aviso y «¿Confirmas?». Para una cancelación solo incluye la pregunta.

Si el final ocupa 120 caracteres, quedan 904 de los 1024 para el resumen. Recortar el resumen antes de unir las dos partes evita perder el enlace o la pregunta. La prueba con un resumen largo comprueba tanto el límite como el texto final.

## 57. Una ficha por celular y barbería, incluso con reservas simultáneas

En `db/20-clients.sql`, dos reservas pueden intentar crear la misma ficha a la vez. La restricción `UNIQUE (shop_id, phone)` permite una sola fila y `ON CONFLICT … DO UPDATE RETURNING id` devuelve el mismo identificador a ambas citas. Cada cita conserva el nombre con el que se reservó.

RLS limita qué fichas puede ver la barbería. La clave foránea `(shop_id, client_id)` impide enlazar una cita con una ficha ajena. En `tests/rls.test.ts` se intenta el cruce con un `UPDATE` porque el trigger recalcula el enlace en cada `INSERT`.

En `insertAppointment`, el registro de autorización comparte la transacción de la cita. Si falla la reserva, el cambio se revierte. La condición `consent_at IS NULL` conserva la primera autorización cuando el cliente vuelve.

En `deleteOldDemoData`, borrar una cita antigua no basta para decidir si se puede eliminar la ficha de la demo. Después del borrado, `NOT EXISTS` comprueba si queda alguna cita con el mismo `shop_id` y `client_id`. Una sola cita reciente conserva la ficha. El filtro por prefijo protege las fichas ajenas a la demo incluso cuando no tienen citas.

## 58. Última visita y total de visitas en una consulta

En `searchClients` de `src/api/db.ts`, `LEFT JOIN LATERAL` permite que la consulta de citas use la barbería y el id de cada ficha. Se conserva la ficha aunque nunca haya tenido visitas. Dentro de la consulta, `count(*) OVER ()` cuenta las visitas antes de que `LIMIT 1` elija la más reciente.

Por ejemplo, con 55 citas pasadas, una cancelada y una marcada «No vino», hay 53 visitas. El detalle muestra las 50 citas pasadas más recientes, incluidas las canceladas y las ausencias. Por eso contar las filas visibles daría un resultado incorrecto.

Al buscar nombres, se separan las letras de las tildes con NFD. Los parámetros SQL separan los datos de la consulta. Además hay que escapar `%`, `_` y la barra invertida para que `LIKE` los busque literalmente.

## 59. Buscar sin perder de vista los resultados

En `useClientSearch`, cada tecla cancela el temporizador anterior. Tras 300 ms sin escribir, el texto pasa a la clave de consulta junto con la barbería. Así, si se escribe «José» de corrido, se hace una sola búsqueda al terminar.

Mientras llega la respuesta, `placeholderData` permite mostrar la lista anterior solo si corresponde a la misma barbería. Al cambiar de local también se reinicia el campo de búsqueda. Cuando cambia una cita, `useAgendaAction` invalida tanto la ficha como las listas porque pueden cambiar el historial, la última visita y el total.

## 60. Distinguir entre conservar y quitar un cumpleaños

Hecha por Codex y revisada por Claude.

Al corregir solo el nombre, `ClientSheet` envía `{ "name": "Ana María Ruiz" }`. La API conserva el cumpleaños al faltar ese campo. Al elegir «Sin cumpleaños» en una ficha que tenía fecha, se envía `{ "birthday": null }` para quitarla. En una ficha anterior sin autorización, guardar el cumpleaños por primera vez requiere incluir `consent: true`.

El contrato valida el día y el mes juntos. Admite el 29 de febrero porque la ficha guarda el cumpleaños sin año. Si se selecciona el 31 de febrero, el panel muestra el error junto a los selectores antes de enviar la petición.

## 61. Mantener el nombre escrito al cambiar de celular

Hecha por Codex y revisada por Claude.

En «Nueva cita», el nombre sugerido se obtiene de la ficha del celular actual. El formulario guarda por separado lo que escribe el usuario. Por ejemplo, si la ficha sugiere «José Peña» y se borra un dígito, desaparece la sugerencia. Si antes se escribió «José Luis», se conserva ese texto.

La consulta usa la barbería y el celular completo como clave. Si llega tarde la respuesta de otro número, pertenece a otra consulta. Una búsqueda sin coincidencia permite mostrar «Cliente nuevo». Si la petición falla, se avisa que se puede agendar igual.

La autorización sí depende del número. Cambiarlo desmarca la casilla para evitar que el permiso de una persona se guarde en la ficha de otra. Solo se envía `consent: true` cuando la casilla está visible y marcada.

## 62. Agendar sin crear una ficha

Hecha por Codex y revisada por Claude.

Una cita necesita barbero, servicio y hora para ocupar un turno. En el panel se puede elegir «De paso» y dejar vacío el nombre. La API usa «Cliente de paso» y guarda el celular como `NULL`. Al faltar el celular, el disparador deja `client_id` vacío. Dos personas que llegan sin dar datos pueden compartir esa etiqueta sin compartir una ficha.

`PanelBookingBody` distingue las dos modalidades con `walkIn`. Cuando vale `true`, enviar un celular o una autorización da error 400. El formulario mantiene los datos de contacto separados del nombre opcional. Así se puede cambiar de opción sin enviar por accidente el celular de la ficha anterior.

La sesión web obtiene el celular de `booking_sessions`, donde sigue siendo obligatorio. Las dos modalidades del panel comparten las reglas de horario y cruces con la reserva web.

## 63. Cómo caben las citas cortas en la agenda

Hecha por Codex y revisada por Claude.

A 1,2 px por minuto, un turno de 20 minutos ocupa 24 px. Si la tarjeta empieza 1 px después del inicio y termina 1 px antes del final, mide 22 px. Un mínimo de 28 px hacía que dos tarjetas seguidas se superpusieran 4 px.

En `DayView` las dos líneas necesitan 40 px al sumar la hora (14 px), el nombre y el servicio (16 px), el relleno vertical (8 px) y los bordes (2 px). Una línea sin relleno vertical necesita 18 px. Con esos límites, los turnos de 20 y 30 minutos muestran una línea y el de 50 minutos muestra dos. En el de 10 minutos caben los dígitos de la hora de inicio. Al pulsar la tarjeta se abre el detalle completo.

## 64. Cómo se evita cobrar y cancelar la misma cita

Hecha por Codex y revisada por Claude.

El estado de la cita indica si ocupa el turno, se canceló o el cliente no vino. El cobro responde a otra pregunta, cuánto se recibió y cuándo. Por eso una cita cobrada sigue en `booked` y tiene una fila en `appointment_charges`. El precio se copia de la reserva, aunque el servicio ya cueste otra cosa. Si el dueño anula el cobro, se borra esa fila y la cita conserva su horario. La ficha pierde una visita y mantiene la cita en el historial.

La clave primaria impide dos cobros para la misma cita, pero por sí sola no impide que alguien la cancele mientras otra persona cobra. Cobrar, cancelar, marcar «No vino» y anular el cobro toman el mismo bloqueo con `SELECT … FOR UPDATE` sobre la cita, que existe incluso antes del primer cobro.

Si dos personas pulsan «Cobrar», la segunda espera hasta que termine la primera transacción. Después del bloqueo, una consulta nueva lee la cita y su cobro. En el nivel de aislamiento habitual de Postgres, esa consulta ya ve el cobro recién confirmado y puede responder 409. Si ganó una cancelación, verá el estado actualizado y rechazará el cobro.

El Inicio usa dos fechas de Bogotá. Una cita del domingo que se cobra el lunes aporta al ingreso esperado del domingo y al dinero cobrado el lunes. Si el domingo quedó fuera de la semana consultada, la API envía el importe y la hora del cobro por separado, sin mover la cita en la agenda.

## 65. Cómo se valida una promoción y por qué se conserva

Hecha por Codex y revisada por Claude.

Para saber si el número 0 es válido hace falta mirar otro campo. En cumpleaños significa «solo el día del cumpleaños». En una promoción de visitas queda fuera del rango de 2 a 50. El contrato usa `superRefine` para revisar juntos esos campos y señalar cuál corregir. El formulario podrá mostrar el mensaje al lado de la casilla correspondiente.

Postgres repite las reglas con `CHECK` para que también se cumplan al escribir directamente en la tabla. Hay un detalle importante. Si falta la cantidad de visitas, `NULL BETWEEN 2 AND 50` da un resultado desconocido, que un `CHECK` por sí solo acepta. Por eso las comprobaciones de condición y premio usan `IS TRUE`. Cuando el valor debe faltar, como en «primera visita», la regla pide expresamente `IS NULL`.

Las promociones se apagan y pueden reactivarse. Un cobro conserva el id y el resumen que tenía la promoción al cobrar, aunque el dueño cambie su nombre o sus reglas. La clave foránea incluye la barbería y evita enlazar una promoción ajena. Como la migración 18 concede permiso de borrado por defecto a `api_user`, la 23 se lo retira explícitamente para esta tabla.

El límite de 100 incluye activas, pausadas y apagadas. Si dos solicitudes intentan crear la última promoción, ambas tienen que bloquear primero la misma fila de la barbería. La segunda cuenta después de que termine la primera y recibe un conflicto si ya se ocupó el último lugar.

## 66. Cuándo pasa una cita a «Por cobrar»

Hecha por Codex y revisada por Claude.

Una cita de 9:00 a 9:20 permite cobrar desde las 9:00. Si a las 9:15 sigue sin cobro, se muestra «Reservada» porque el turno continúa. A las 9:20 pasa a «Por cobrar». Si ya se cobró, aparece «Cobrada» incluso antes de terminar. Una cancelación o un «No vino» tienen prioridad.

La función `estadoVisual` recibe la cita y la hora como argumentos. Así se puede comprobar el minuto exacto del cambio sin esperar en una prueba. La línea roja de la agenda y las etiquetas leen un mismo reloj que se actualiza al comenzar cada minuto y al volver a la pestaña. El estado guardado de la cita se mantiene intacto.

## 67. Cómo se construye la frase de una promoción

Hecha por Codex y revisada por Claude.

Un campo vacío y un cero significan cosas distintas. En Cumpleaños, cero días limita la promoción al día del cumpleaños. Si falta el número, hay que pedirlo. Por eso la hoja conserva lo escrito como texto y `promotionForm.ts` convierte el vacío en `null` y «0» en el número 0 antes de llamar a `PromotionBody.safeParse`.

La misma distinción sirve para los servicios. «Todos» se guarda como `null`. Al pulsar «Elegir», la lista empieza vacía y el contrato pide seleccionar algún servicio. El primer elemento de `issue.path` identifica el campo donde se muestra el mensaje. Al salir de «Al completar visitas» se limpian los campos de sellos para evitar errores en controles ocultos.

Cuando los datos son válidos, la hoja llama a `promotionSummary` con el cuerpo ya normalizado y los nombres del catálogo. La API usa esa misma función al leer las promociones. Así se puede comprobar qué dirá una promoción antes de guardarla. Las plantillas solo rellenan la hoja.

La conversión y las plantillas se prueban en la raíz sin cargar React. El módulo comparte los días de la semana con Barberos y ambos llegan al contrato por una ruta relativa, que también entiende TypeScript fuera de Vite.

## 68. Por qué el motor de promociones es una función pura

Hecha por Codex y revisada por Claude.

Decidir si una promoción aplica depende de muchos datos: la cita, la ficha, sus visitas cobradas y las reglas de cada promoción. Si el cálculo consultara la base, cada prueba necesitaría crear barberías, citas y cobros. Por eso se separa en dos piezas. `promotionsFor` solo recibe datos y devuelve resultados. El servicio `promocionesDeCita` hace las consultas y le pasa lo necesario. Así, casos difíciles como el 29 de febrero, un cumpleaños que cruza el fin de año o una anticipación de justo 24 horas se prueban en milisegundos y sin base de datos.

Los sellos no se guardan, se cuentan. El motor ordena las visitas por fecha de cobro y las recorre una por una. Un canje de esa promoción vuelve la tarjeta a cero. Una visita de un servicio que no suma se salta. Según la opción elegida, cada sello vence por separado o toda la tarjeta vence a los N meses del primero. Recorrer en orden permite que una misma función atienda las dos formas de vencer sin contadores guardados que puedan desajustarse.

Para fechas como «el 31 de enero más un mes», el motor representa cada día de Bogotá como medianoche UTC y ajusta al último día del mes: el 31 de enero más un mes da el 28 de febrero. Las opciones que todavía no se guardan en la base llegan como campos opcionales con un valor por defecto. Así, la parte que las guarde no tendrá que cambiar el motor.

La autorización se respeta en las dos piezas. El servicio no consulta el historial de un cliente sin autorización, y el motor descarta las promociones personales si la ficha no la tiene. Si una de las dos falla, la otra sigue protegiendo los datos.

## 69. Cómo se agregan opciones sin romper lo que ya existe

Hecha por Codex y revisada por Claude.

Cuando el dueño pidió elegir sus propias reglas de promoción, ya había promociones guardadas y un panel que no conocía las opciones nuevas. Para no romper nada, cada capa recibe la opción con un valor por defecto igual al comportamiento anterior. En la base es `DEFAULT` en cada columna nueva, así que las filas existentes no cambian. En el contrato es `.default(...)` de Zod, así que un cliente que no manda la opción sigue funcionando.

Las reglas de coherencia se escriben dos veces, en el contrato y en la base. Por ejemplo, «los sellos vencen todos juntos» exige un plazo en meses. El contrato da un mensaje claro para cada campo del formulario, y el `CHECK` de la base impide guardar un dato incoherente aunque alguien llame a la API sin pasar por el panel.

En el formulario, una opción que deja de aplicar vuelve sola a su valor por defecto. Si el dueño cambia una promoción de sellos a cumpleaños, `patchForm` borra las opciones de sellos. Así no se envía una combinación que la API rechazaría y que el dueño no puede ver porque el control ya no aparece.

## 70. Por qué el servidor vuelve a calcular el descuento al cobrar

Hecha por Codex y revisada por Claude.

El panel muestra las promociones de una cita, pero entre la consulta y el cobro pueden pasar cosas: el dueño pausa la promoción, otro barbero usa el último cupo o el cliente cobra otra cita. Por eso el panel solo manda el id de la promoción elegida, nunca el descuento. El servidor vuelve a llamar al mismo motor y, si la promoción ya no aparece, responde 409 sin cobrar.

Para que dos cobros no tomen a la vez el último uso, la transacción bloquea primero la cita y después la fila de la promoción con `SELECT … FOR UPDATE`. El segundo cobro espera a que termine el primero. Cuando sigue, su consulta de usos ya ve el cobro nuevo, porque en PostgreSQL cada sentencia ve lo confirmado hasta ese momento (`READ COMMITTED`).

El cobro guarda una copia de la frase de la promoción. Si el dueño cambia después la promoción, el cobro conserva lo que se aplicó ese día. Es la misma idea que guardar el precio de la cita al reservar.

En la revisión apareció un caso con dos citas seguidas: corte a las 10:00 y barba a las 10:30, ambas cobradas a las 10:40. El historial contaba solo los cobros anteriores a la hora de inicio de cada cita, así que la barba no veía el canje del corte y volvía a ofrecer el premio. La regla correcta es contar todos los cobros que ya existen, menos el de la propia cita: una cita no se puede cobrar antes de empezar, así que cualquier cobro existente ocurrió antes que este.

## 71. Una sola cuenta de sellos para la ficha y el cobro

Hecha por Codex y revisada por Claude.

La ficha del cliente dice cuántos sellos lleva, y al cobrar el panel decide si ya ganó el premio. Si cada pantalla contara a su manera, la ficha podría decir «lleva 6 de 6» y el cobro no ofrecer el premio. Por eso el conteo vive en una sola función, `stampCount`, que usan las dos: la de la ficha (`clientProgress`) y la del cobro (`promotionsFor`). Con la consulta de visitas pasa lo mismo: es una sola función, `chargedVisits`. La ficha la llama sin excluir ninguna cita; el cobro excluye la que se está cobrando.

Las dos funciones son puras: reciben la ficha, las visitas, las promociones y la fecha, y devuelven un resultado sin tocar la base. Así se prueban con fechas fijas, por ejemplo un sello que vence a medianoche en Bogotá o un cumpleaños el 29 de febrero, sin preparar datos en PostgreSQL.

La privacidad se decide antes de leer: sin autorización del cliente o con las promociones apagadas, el servicio devuelve una lista vacía y ni siquiera consulta los cobros. Una prueba espía las consultas a la base para confirmarlo. No basta con ocultar el dato en la pantalla.

En la revisión apareció un detalle de texto: una tarjeta que vencía el 1 de diciembre del año siguiente se leía como vencida el 29 de diciembre. Las fechas de otro año ahora llevan el año. Un número correcto también tiene que leerse bien.

## 72. Contar clientes nuevos sin guardar un dato nuevo

Hecha por Codex y revisada por Claude.

Para saber si una promoción trajo clientes nuevos no hace falta una columna «primera visita». Basta con preguntar, para cada cobro con la promoción, si existe un cobro anterior del mismo cliente. Si no existe, ese cobro fue su primera visita. En SQL es un `NOT EXISTS` dentro de un `count(*) FILTER (...)`, y todo cabe en una sola consulta agrupada por promoción.

Calcularlo al consultar tiene una ventaja: si se anula el primer cobro, el siguiente pasa a ser la primera visita sin tocar ningún dato. Una columna guardada habría quedado mal.

Dos detalles evitan errores sutiles. El primero: dos cobros pueden tener la misma hora exacta, así que se compara el par `(charged_at, appointment_id)` y el id desempata. El segundo: los días del periodo son de Bogotá, no de UTC. `'2026-01-20'::date::timestamp AT TIME ZONE 'America/Bogota'` da la medianoche de Bogotá, y el periodo termina antes de la medianoche del día siguiente a `to`. Así, un cobro a las 23:59 cuenta en su día y uno a las 00:00 cuenta en el siguiente.

## 73. Guardar la promesa del precio

Hecha por Codex y revisada por Claude.

Si la web le muestra al cliente «Corte · $20.000», eso es una promesa. Pero la promoción puede cambiar entre la reserva y el cobro: el dueño la edita, la pausa, se agota el cupo o apaga el interruptor. Si al cobrar solo se mirara la promoción de ese momento, el cliente llegaría y le cobrarían otra cosa. Por eso la reserva guarda en la cita la promoción, la frase y el descuento mostrados (migración 25). Un `CHECK` con `num_nonnulls(...) IN (0, 3)` obliga a que los tres vayan juntos o ninguno.

El precio nunca viene del navegador. La web solo manda barbero, servicio y hora, y el esquema rechaza cualquier campo de precio o promoción. El servidor vuelve a calcular la oferta dentro de la misma transacción de la reserva. Para entonces ya conoce la ficha por el teléfono, así que puede revisar el tope por cliente, algo que la lista pública de horas no sabe. Si cambia algo, la confirmación muestra lo que quedó guardado.

Al cobrar, la oferta guardada compite con las de hoy y gana el mayor descuento; nunca se suman (`withBookingOffer`). Es una función pura, igual que el resto del motor, así que los casos raros se prueban sin base de datos.

## 74. Validar lo mismo en la API y en la base

Hecha por Codex y revisada por Claude.

El descuento puntual tiene reglas en dos capas. La API (Zod) da mensajes claros: «El motivo debe tener entre 3 y 120 caracteres». La base (`CHECK`) es la última defensa: aunque alguien llegue por otro camino, no puede guardar un motivo junto a una promoción, ni un motivo sin descuento.

Las dos capas tienen que contar igual. JavaScript mide el texto en unidades UTF-16, y un emoji ocupa dos. Postgres, con `char_length`, cuenta caracteres, y el emoji es uno. Con `min(3)` de Zod, «a😀» pasaba la API y luego la base lo rechazaba con un error poco claro. La solución fue una expresión regular con la bandera `u`, que cuenta por caracteres como Postgres, y que además excluye el carácter nulo, que un `TEXT` de Postgres no admite.

Algo parecido pasó con el monto: un porcentaje pequeño sobre un precio bajo, o cualquier porcentaje sobre un servicio gratis, se redondea a $0, y la base exige un descuento mayor que cero. La API lo detecta antes y responde 422 con un mensaje, en lugar de dejar que falle el `CHECK`.

Regla práctica: cada `CHECK` de la base debería tener su validación equivalente en la API, con el mismo criterio, para que el usuario vea un mensaje y no un error interno.

## 75. Usar el contrato también en el formulario

Hecha por Codex y revisada por Claude.

El formulario del descuento puntual no repite las reglas. Usa el mismo esquema `ChargeBody` y la misma función `manualDiscountCOP` que usa el servidor, importados desde `contract.ts`. Así, el total del botón («Cobrar $21.250») y los mensajes de error son exactamente los que daría la API. Si mañana cambia el redondeo o el largo del motivo, cambia en un solo lugar.

Aun así, el panel no manda el total: solo tipo, valor y motivo. El cálculo del navegador sirve para mostrar; el que vale es el del servidor. Y ocultar la opción al empleado tampoco es la protección: la API responde 403 aunque alguien arme la petición a mano.

La lógica vive en `charge.ts`, sin React, para probarla con Jest desde la raíz sin cargar componentes.

## 76. Elegir el canal que ya sabe quién eres

Hecha por Codex y revisada por Claude.

Para que el cliente vea su tarjeta de sellos había dos caminos: la web o WhatsApp. En la web, lo único que identifica al cliente es su celular, y cualquiera puede escribir el número de otra persona. Mostrar ahí las visitas sería filtrar datos personales. WhatsApp, en cambio, ya comprobó que quien escribe es el dueño de ese número: el mensaje llega firmado por Meta con el remitente. Responder «Llevas 4 de 6» a ese mismo número no expone nada a un tercero.

La regla: antes de mostrar datos de una persona, pregúntate cómo sabes que es ella. Si el canal ya lo verificó, aprovéchalo; si no, hace falta algo más (un enlace personal que vence, como el de reservar).

Dos detalles más del mismo cuidado:

- Cuando no hay nada que mostrar, la respuesta es siempre la misma, sin decir si falta la ficha, la autorización o si las promociones están apagadas. Así el mensaje no revela nada del estado interno.
- Un dato opcional, como la línea de sellos en la confirmación, nunca debe poner en riesgo lo principal. La consulta tiene un límite de 750 ms (`Promise.race` con un temporizador que se cancela al terminar) y, si falla o tarda, la confirmación sale sin esa línea.

Y una lección de la revisión: para reconocer «sellos» no sirve excluir frases una por una («sello de la cita»), porque siempre hay otra forma de decirlo. Es más robusto describir lo permitido: una palabra clave y solo palabras de relleno.

## 77. La imagen adorna, el texto informa

Hecha por Codex y revisada por Claude.

La tarjeta de sellos en imagen se ve mejor que el texto, pero tiene más pasos que pueden fallar: dibujarla, subirla a WhatsApp y enviarla. Si cualquiera falla, el cliente no se queda sin respuesta: el bot manda el mismo texto de la parte 1.

Por eso el texto va siempre al pie de la imagen. Quien no carga imágenes o usa un lector de pantalla recibe la información completa. La imagen es un adorno, no la única fuente.

Dos detalles del mismo cuidado:

- WhatsApp corta el pie de una imagen en 1024 caracteres. En vez de recortar el texto, si es más largo se manda solo en texto.
- Cuando se dibuja algo con datos de una persona, se pone lo mínimo. La tarjeta usa solo el primer nombre, el que el cliente eligió en su perfil, y nunca el celular.

Y una mejora de orden: la foto del barbero y el logo se cargaban de la misma forma. Ahora comparten una sola función (`loadCardImage`) con los mismos límites de tiempo, tamaño y formato. Una regla de seguridad escrita en un solo lugar no se olvida en el segundo.

## 78. Permisos que se preguntan en cada pedido

Hecha por Codex y revisada por Claude.

Hasta ahora el panel solo distinguía «dueño» de «empleado». R7 agrega permisos por persona: el dueño enciende o apaga, uno por uno, lo que puede hacer cada administrador.

Tres ideas sostienen el diseño:

- **El servidor decide, no la pantalla.** Esconder un botón es comodidad; la seguridad está en que la API pregunte, en cada pedido, «¿esta persona tiene este permiso en esta barbería?». Los permisos se leen de la base cada vez, así que quitarle uno a alguien vale desde su siguiente clic, aunque tenga la sesión abierta.
- **Un dato oculto no se manda.** Para que un administrador no vea el celular de los clientes, la API lo cambia por vacío antes de responder. Si solo se escondiera en pantalla, cualquiera podría verlo con las herramientas del navegador. Hay que buscar todos los caminos por donde sale el dato: aquí apareció uno inesperado, la lista de citas que chocan al cambiar un horario.
- **Un enlace secreto se guarda como hash y se ata a una persona.** La invitación se manda por WhatsApp, que es cómodo pero se puede reenviar. Por eso el enlace solo sirve para el correo que puso el dueño, vence en 48 horas, se usa una vez y en la base solo queda su huella (SHA-256), como en «olvidé mi contraseña».

Y una lección de concurrencia: dos acciones al mismo tiempo (aceptar una invitación mientras el dueño la reenvía) pueden dejar el sistema en un estado que ninguna de las dos buscaba. Se resuelve haciendo que una espere a la otra con un bloqueo en la base, eligiendo uno que no frene más de lo necesario.

## 79. Una pregunta, un solo lugar

Hecha por Codex y revisada por Claude.

Antes, cada pantalla del panel preguntaba lo mismo a su manera: `shop.role === "owner"`. Con permisos por persona, esa pregunta ya no alcanza, y repetida en diez archivos es fácil cambiarla en nueve y olvidar uno.

Ahora hay una sola función, `can(shop, "permiso")`, y todas las pantallas la usan. Si mañana cambia la regla (por ejemplo, el barbero de la parte 3), se cambia en un lugar y se prueba en un lugar.

Tres detalles de la misma idea:

- **Esconder no es proteger.** La pantalla oculta lo que la persona no puede hacer para no confundirla, pero quien decide es la API. Si alguien escribe la dirección de una sección sin permiso, la pantalla lo devuelve a Inicio, y aunque no lo hiciera, la API respondería que no.
- **No pedir lo que no se va a mostrar.** Sin permiso para ver los resultados de promociones, la pantalla ni siquiera los pide. Así no viajan datos que nadie debía ver.
- **Un secreto en la dirección se cuida de más.** El enlace de invitación va en la URL. Por eso la página de invitación resuelve todo sin salir de ella (crear cuenta, entrar, cambiar de cuenta, MFA), no lo guarda en el navegador y pide al navegador no mandarlo como «de dónde vienes» (`Referer`).

## 80. Cerrado por defecto

Hecha por Codex y revisada por Claude.

Con el barbero aparece un rol que casi no puede hacer nada. Había dos maneras de protegerlo:

- **Abierto por defecto:** cada ruta del panel revisa si quien llama es barbero y lo rechaza. Funciona hasta que alguien agrega una ruta nueva y se olvida de esa línea.
- **Cerrado por defecto:** el control de entrada del panel rechaza al barbero en todas las rutas, y solo sus dos rutas usan un control distinto. Una ruta nueva nace cerrada para él sin que nadie lo piense.

Se eligió la segunda. Y la prueba no revisa una lista escrita a mano: recorre todas las rutas que tiene el panel. Si mañana aparece una ruta que el barbero puede abrir, la prueba falla sola.

Dos ideas que vienen con esta:

- **La base también cuida.** Que un barbero no tenga permisos lo revisa la pantalla, lo revisa la API y además lo prohíbe una regla de la base de datos. Si algún día la API se equivoca, la base no deja guardar el error.
- **Un rol fijo es un rol más seguro.** El dueño no configura al barbero, a pedido del dueño de la barbería: así nadie le da un permiso por error. Por eso su ficha tampoco se cambia; se quita el acceso y se invita de nuevo.

## 81. No tocar la pieza de seguridad si no hace falta

Hecha por Codex y revisada por Claude.

Para el tope del descuento hacía falta saber, al cobrar, cuánto puede descontar quien cobra. Codex primero lo resolvió cambiando `withShop`, la función que activa el aislamiento entre barberías, para leer el tope justo antes de activarlo.

Funcionaba, pero tenía dos problemas:

- **Tocaba la pieza más delicada para algo que no la necesitaba.** La sesión ya vuelve a leer de la base los permisos y el tope en cada petición. Si el dueño baja el tope, el siguiente cobro ya lo ve.
- **Un vacío podía leerse como «sin límite».** Si la consulta no encontraba tope, devolvía nulo, y en el resto del código nulo significa «el dueño, sin tope».

La corrección fue dejar `withShop` como estaba, usar lo que ya trae la sesión y **cerrar por defecto**: si quien cobra no es el dueño y le falta el permiso o el tope, se rechaza.

La idea para recordar: antes de cambiar una pieza de seguridad, buscar si el dato ya está a mano. Y cuando falta un dato que limita algo, la respuesta segura es «no», no «sin límite».

## 82. El aviso viaja con la acción

Hecha por Codex y revisada por Claude.

Cuando un administrador anula un cobro, el dueño recibe un aviso. Había dos formas de guardarlo:

- **Después, por separado:** se hace la anulación y luego se guarda el aviso. Si lo segundo falla, el dueño no se entera; si falla lo primero y el aviso ya salió, se entera de algo que no pasó.
- **En la misma transacción:** la anulación y el aviso se guardan juntos o no se guarda ninguno.

Se eligió la segunda. Hay un detalle: para saber a quién avisar hay que leer el equipo, y con el aislamiento por barbería activo esa tabla no se puede leer. Por eso la lista de destinatarios se arma justo antes, filtrada por barbería, y queda fija: si mañana entra alguien nuevo, no recibe avisos viejos.

Y la base también cuida aquí: un aviso no se puede borrar ni editar. Lo único que se puede cambiar es la fecha en que se leyó, y ese permiso se da por columna, no por tabla.

La idea para recordar: lo que cuenta que algo pasó debe guardarse junto con eso que pasó.

## 83. El enlace guarda a dónde ir

Hecha por Codex y revisada por Claude.

Un aviso dice «Ana anuló un cobro». Lo útil es tocarlo y caer justo en esa cita. Había dos maneras:

- **Guardarlo en la memoria de la pantalla:** el aviso le pasa la cita a la Agenda por dentro. Funciona, pero si recargas la página o usas «atrás», se pierde.
- **Ponerlo en el enlace:** `/agenda?dia=2026-12-30&cita=A005`. La Agenda lee el enlace y abre esa cita. Recargar, volver atrás o compartir el enlace dan el mismo resultado.

Se eligió el enlace, como ya se hacía con el día y la vista de la Agenda. Al cerrar la cita, el enlace se limpia para que no vuelva a abrirse sola.

Un detalle de seguridad: que un enlace diga «abre esta cita» no da permiso para verla. La Agenda solo la abre si está entre las citas que la API ya le entregó, y Promociones solo abre la promoción a quien puede editarla. El enlace elige qué mostrar, no quién puede verlo.

La idea para recordar: lo que una pantalla debe recordar entre recargas va en el enlace, y quien decide los permisos sigue siendo la API.

## 84. Abrir una puerta pequeña en vez de quitar la cerradura

Hecha por Codex y revisada por Claude.

En R8 se decidió que nadie puede borrar avisos: la API no tiene ese permiso en la base. Así nadie borra el rastro de lo que pasó. Pero los avisos no pueden quedarse para siempre: a los 90 días hay que borrarlos.

Había dos maneras:

- **Devolverle a la API el permiso de borrar.** Es una línea, pero entonces cualquier error o ataque en la API podría borrar avisos de ayer.
- **Una función que solo hace una cosa.** La base guarda una función, `delete_old_notifications`, que corre con los permisos de su dueño (`SECURITY DEFINER`). La API solo puede llamarla, no borrar por su cuenta. Y la regla va dentro: aunque le pidan otra fecha, nunca borra nada de menos de 90 días.

Se eligió la función. Dos cuidados que siempre lleva una función así: fijar el `search_path`, para que nadie la engañe con una tabla falsa del mismo nombre, y quitarle el permiso a `PUBLIC`, para que solo la use quien debe.

La idea para recordar: cuando algo necesita una excepción, se le da una puerta pequeña con la regla adentro, no la llave de toda la casa.

## 85. Recordar lo que ya viste para avisar solo lo nuevo

Hecha por Codex y revisada por Claude.

El panel pregunta por los avisos cada minuto. Mostrar una tarjeta flotante «cuando llega un aviso» parece fácil, pero la respuesta de la API siempre trae la lista completa, no «lo que cambió». Hay que darse cuenta de qué es nuevo.

La solución es recordar los avisos que la pestaña ya vio:

- **La primera vez solo se anota todo**, sin mostrar nada. Si no, al entrar te saltarían diez tarjetas de avisos viejos.
- **En cada consulta siguiente**, lo que no estaba anotado y sigue sin leer es nuevo. Sale como tarjeta y se anota.
- **Al cambiar de barbería se empieza de cero**, porque los avisos de otra barbería no son «nuevos», solo distintos.
- **Con la lista abierta también se anota**, pero sin tarjetas: ya los estás viendo.

Esa regla quedó en una función pura, `newNotices()`, que recibe lo anotado y la lista y devuelve los nuevos y lo anotado actualizado. Al no depender de la pantalla, se prueba con datos sueltos: primera carga, uno nuevo, varios, ya leídos y cambio de barbería.

La idea para recordar: cuando una fuente te da «todo» y tú quieres «lo nuevo», guarda qué ya viste y compara; y deja esa comparación fuera de la pantalla, donde se puede probar.

## 86. Resumir en vez de apilar

Hecha por Codex y revisada por Claude.

Las tarjetas de avisos nuevos salían abajo a la izquierda, hasta tres a la vez, y se iban sumando. Con varios avisos seguidos tapaban botones y listas del panel. El dueño pidió moverlas a donde no estorben.

El arreglo tiene dos partes:

- **Un solo lugar para todos los mensajes.** Antes había dos columnas, una para avisos y otra para mensajes como «Horario guardado», y hacía falta una regla para que no se pisaran. Ahora es una sola columna: abajo a la derecha en computador, arriba en celular. Menos lugares también es menos código.
- **Mostrar lo más importante y resumir el resto.** Si llegan cinco avisos, no salen cinco tarjetas: sale el más nuevo y «Y 4 avisos más», que abre la lista completa. Y si llega otra tanda, reemplaza a la anterior en vez de apilarse.

La idea para recordar: un mensaje que interrumpe tiene que ocupar poco. Muestra uno, cuenta los demás y deja el detalle en la lista, donde la persona decide cuándo mirarlo.

## 87. Que la tarjeta no se mueva cuando la tocas

Hecha por Codex y revisada por Claude.

Antes, al pausar una promoción, la tarjeta desaparecía de la pestaña «Activas». El dueño creyó que se había borrado. Al quitar las pestañas apareció otro problema: la API devuelve la lista ordenada por estado (activas, pausadas, apagadas), así que al pausar una tarjeta, esta saltaba a otra parte de la pantalla justo donde la persona estaba mirando.

La solución separa dos órdenes:

- **El orden de la base**, que sirve para la primera vez que abres la página.
- **El orden de la pantalla**, que la página recuerda mientras estás en ella. Si una tarjeta cambia de activa a pausada, se queda en su lugar y solo cambian su etiqueta y su interruptor.

La excepción es apagar, porque ahí sí se quiere que se vaya: la tarjeta se desvanece y, cuando termina la animación, pasa al grupo «Apagadas». Al volver a entrar a la página, todo aparece en el orden de la base.

La idea para recordar: cuando la persona cambia algo, lo que tocó no debe moverse de debajo de su dedo. Que el orden «correcto» espere a la próxima visita.

## 88. Cuando el diseño se contradice

Hecha por Codex y revisada por Claude.

El dueño pidió poner la campana «como en Stitch». Pero Stitch tenía dos versiones: en la pantalla de Avisos iba en una barra con fondo arriba del contenido, y en la de Equipo iba en la fila del título, junto al botón principal. Primero se hizo la barra, y al verla el dueño dijo que no era lo que esperaba.

Lo que destrabó la decisión fue mostrar las dos versiones lado a lado y dejar que el dueño eligiera. Eligió la de Equipo, que además coincidía con lo que había descrito al principio: la campana donde están los botones de agregar.

Para ponerla en todas las páginas sin repetir código se usó un **contexto de React**: `PanelFrame`, que ya sabía cuántos avisos hay y cómo abrir el panel, se lo pasa a un componente pequeño (`DesktopNoticeBell`). Así, cada encabezado solo pone `<DesktopNoticeBell />`, y no hace falta pasar datos por cada página.

La idea para recordar: si la referencia de diseño dice dos cosas distintas, no adivines cuál vale. Muestra las dos, con capturas, y pregunta.

## 89. El botón que te sigue

Hecha por Codex y revisada por Claude.

En el celular, el botón «Agregar persona» estaba arriba, junto al título. Con una lista larga, quien bajaba hasta el final tenía que volver a subir para agregar a alguien. El dueño lo notó y pidió un **botón flotante**: un círculo con un «+» abajo a la derecha, encima de las pestañas, que siempre está a mano.

Tres detalles hacen que funcione bien:

- **Uno solo.** En el celular se oculta el botón del título; si no, habría dos botones que hacen lo mismo. En computador no cambia nada, porque ahí el título casi siempre está a la vista.
- **No tapa nada.** El botón está fijo encima del contenido, así que al final de la lista se deja un espacio de su mismo alto. Así la última fila se puede subir por encima del botón.
- **Dice qué hace.** Como solo muestra un «+», lleva una etiqueta para lectores de pantalla con la acción completa («Agregar persona», «Nueva cita»), y un contorno visible cuando se llega a él con el teclado.

Es un solo componente (`Fab`) que usan siete páginas, y cada una lo muestra solo si la persona tiene permiso para esa acción.

Otra lección de esta parte: una regla que se prueba con un script que luego se borra no queda protegida. Por eso la regla de «barberos sin acceso» se sacó a un archivo propio (`teamRules.ts`) con pruebas que corren cada vez.

## 90. Qué lleva y cómo se acomoda

Hecha por Codex y revisada por Claude.

En la parte 3 de R9, el plan de Promociones decía **qué** llevaba cada tarjeta: nombre, estado, resumen, usos, interruptor y menú. No decía **cómo** se acomodaba: una sola columna, el icono a la izquierda, las cifras a la derecha. Codex hizo lo que pedía el plan y dejó la cuadrícula de dos columnas que ya existía. La revisión comprobó que todo funcionara, pero no comparó la pantalla con Stitch. El dueño lo notó al verla.

Al rehacerla salieron tres ideas útiles:

- **Una referencia exacta vale más que una descripción.** Esta vez Codex recibió el HTML de Stitch con la equivalencia entre sus colores y los nuestros (`primary` es `accent`, `on-surface` es `text`). Así no tuvo que adivinar tamaños ni espacios.
- **Adaptar no es copiar.** Stitch no muestra lo cobrado ni los clientes nuevos, y el dueño no quiso perder esos datos. Se agregaron como una línea pequeña debajo del descontado: el diseño se respeta y la información se conserva.
- **Un componente compartido cambia en todas partes.** Pasar el interruptor de dorado a verde se hizo en `Toggle`, una sola vez, y por eso cambió en Equipo, Ajustes, Servicios y Barberos. Fue una decisión del dueño, y luego se revisó cada lugar.

La idea para recordar: cuando hay un diseño de referencia, el plan debe decir dónde va cada cosa, y la revisión debe poner las capturas al lado del diseño.

## 91. Una página con pasos y el botón atrás

Hecha por Codex y revisada por Claude.

Crear una promoción pasó de una hoja larga a una página de 3 pasos, como en Stitch. Partir un formulario en pasos parece solo un cambio de diseño, pero trae tres preguntas:

- **¿Dónde vive el paso?** Si el paso fuera solo un estado de la pantalla, el botón atrás del teléfono te sacaría del asistente y perderías lo escrito. Por eso el paso va en la dirección (`?paso=2`): atrás vuelve al paso anterior, como espera la gente.
- **¿Qué pasa después de guardar?** Si después de guardar tocas atrás, no deberías volver al paso 3 de algo que ya existe. La página retrocede en el historial hasta donde empezó y luego reemplaza esa entrada por la lista.
- **¿Cuándo mostrar errores?** «Continuar» revisa solo los campos de ese paso, para no regañar por cosas que el dueño todavía no ha visto. Al guardar se revisa todo, y si algo falla te lleva al paso donde está el error.

Hubo otra idea útil: la vista previa «Así se verá» muestra un precio real tachado y el precio final. Para que ese número no mienta, usa **la misma función** que el motor usa al cobrar (`promotionDiscount`, ahora en el contrato). Si la vista previa tuviera su propia cuenta, algún día las dos dirían cosas distintas.

La idea para recordar: un asistente por pasos tiene que respetar el botón atrás y calcular con las mismas reglas que el resto del sistema.

## 92. Un nombre que cambia solo, pero solo si no es tuyo

Hecha por Codex y revisada por Claude.

Las plantillas llenan el nombre de la promoción para ahorrar trabajo. El problema aparece cuando el dueño cambia de idea a mitad de camino: empieza con «Sellos», elige Cumpleaños, y la promoción se guarda con un nombre que ya no dice lo que hace.

Había tres salidas:

- **No dejar cambiar la condición.** Es lo más simple, pero obliga a volver atrás y empezar de nuevo por un clic.
- **Cambiar siempre el nombre.** Borraría lo que el dueño escribió a mano, y eso molesta más que el error original.
- **Cambiarlo solo si todavía es automático.** Es la que se eligió. El sistema sabe qué nombres puso él (los de las plantillas y los de cada condición); si el nombre sigue siendo uno de esos, lo actualiza; si el dueño escribió otro, no lo toca.

Dos detalles completan la regla. Al **editar** nunca se cambia el nombre, porque ahí la promoción ya existe y su nombre es una decisión tomada. Y la comparación ignora espacios a los lados, para que « Sellos » cuente como automático.

La idea para recordar: cuando el sistema llena algo por ti, puede corregirlo mientras siga siendo suyo; en cuanto lo escribes tú, pasa a ser tuyo.

## 93. Cuándo un aviso ya se vio

Hecha por Codex y revisada por Claude.

«Leído» parece algo obvio, pero hay que decidir **en qué momento** pasa. Había tres opciones:

- **Al tocar cada aviso.** Es lo que había. Con 20 avisos, la lista nunca se vacía.
- **Al abrir la campana.** Simple, pero los avisos cambiarían de estilo o de lugar justo mientras los lees.
- **Al cerrar la campana.** Es la que se eligió, como WhatsApp o Instagram. Lo que viste mientras estaba abierta queda leído cuando la cierras.

Para que funcione hay dos trucos:

- **Una foto al abrir.** La lista se recarga sola cada minuto. Si se pintara directo con los datos nuevos, los avisos saltarían de lugar. Por eso, al abrir se guarda qué avisos eran nuevos y cuáles anteriores, y la lista sigue esa foto hasta que se cierra. Un aviso que llega después no entra en la foto, así que tampoco se marca: no lo viste.
- **Marcar al desmontar, no al tocar «Cerrar».** Hay muchas formas de cerrar: la X, tocar fuera, Escape o tocar un aviso que te lleva a otra pantalla. En esa última, el panel se vuelve a montar y el botón de cerrar nunca se llama. React avisa cuando un componente desaparece, sin importar la causa; ese es el lugar seguro para marcar.

La idea para recordar: cuando algo debe pasar «al salir», engánchalo a que el componente desaparezca, no a un botón en particular.

## 94. Dejar borrar sin perder la historia

Hecha por Codex y revisada por Claude.

Borrar parece lo más fácil del mundo, pero en una app con dinero es delicado. Si una promoción ya dio descuentos y la borras, los resultados del mes quedan con cobros que apuntan a «nada». Por eso, hasta ahora, la base simplemente no dejaba borrar promociones.

La solución fue **dejar borrar solo lo que nunca se usó**, y protegerlo en dos capas:

- **La app pregunta primero.** Antes de borrar, revisa si hay un cobro con esa promoción o una cita a la que se le ofreció. Si hay, responde «Esta promoción ya se usó. Puedes apagarla.» y no borra. La pantalla ni siquiera muestra «Eliminar» en esos casos.
- **La base de datos tiene la última palabra.** Cada cobro y cada cita guardan la promoción con una **llave foránea**: una regla que dice «esto apunta a una promoción que existe». Si en el mismo segundo alguien cobra con la promoción y otro la borra, la base rechaza el borrado aunque la app no lo haya visto venir.

Dos detalles más:

- **Un índice para preguntar rápido.** Preguntar «¿esta promoción se usó?» es buscar en todas las citas. Sin índice, la base las revisa una por una; con índice, va directo, como el índice de un libro. Es **parcial**: solo guarda las citas que sí tienen promoción, que son pocas.
- **El aviso guarda el nombre, no el enlace.** «Ana eliminó la promoción X.» no puede llevar a la promoción, porque ya no existe. Por eso guarda el nombre en el texto y, al tocarlo, abre la lista.

La idea para recordar: cuando dejas borrar algo, pregúntate qué otras cosas lo nombran. Si algo lo nombra, la base debe impedir el borrado, no solo la pantalla.

## 95. Por qué algo no se encoge aunque le digas que puede

Hecha por Codex y revisada por Claude.

En celular, la pestaña Horario se salía de la pantalla. El primer arreglo fue el obvio: decirle a los campos de hora que podían encogerse (`min-w-0 flex-1`). No bastó. El problema estaba más arriba.

La pestaña es una **cuadrícula** (`grid`). Si no se le dice cuántas columnas tiene, crea una sola columna «automática», y una columna automática **nunca es más angosta que lo más ancho que lleva dentro**. Así que la columna medía lo que pedía la fila de horas, y la tarjeta se salía de la pantalla. Los campos sí podían encogerse, pero nadie les pedía hacerlo.

Con `grid-cols-1` la columna pasa a ser «una fracción del espacio disponible, aunque el contenido pida más». Ahí sí la tarjeta se ajusta a la pantalla y los campos se achican.

La idea para recordar: cuando algo se desborda, no basta con mirar el elemento que se sale. Sube por sus contenedores, porque basta uno que no se encoja (una columna automática, un `flex` sin `min-w-0`) para que todo lo de adentro quede atrapado.

## 96. Descargar solo lo que se va a usar

Hecha por Codex y revisada por Claude.

Cuando Vite compila la web, junta todo el código en archivos para el navegador. Si una pantalla importa otra de forma directa (`import { AgendaPage } from "./panel/AgendaPage"`), las dos terminan en el mismo archivo. Como `router.tsx` importaba todas las páginas, quien abría la reserva descargaba también el panel entero: 750 kB de los que usaba menos de dos tercios.

La solución se llama **carga diferida** (*lazy loading*). En vez de importar la página arriba del archivo, se le dice al router «cuando alguien abra esta ruta, pide este archivo»: `lazyRouteComponent(() => import("./panel/AgendaPage"), "AgendaPage")`. Ese `import()` con paréntesis es la señal para que Vite saque la página a un trozo aparte.

Tres detalles que hacen que funcione bien:

- **Precargar con la intención.** El router ya bajaba los datos al pasar el dedo o el ratón por un enlace. Ahora también baja el trozo, así que al tocar casi nunca se espera.
- **Cuidar lo que queda en el archivo principal.** Basta un import pequeño que arrastre uno grande para perder la ganancia. Por eso el indicador de carga y la lista de plantillas se movieron a archivos propios: la reserva los necesitaba, pero no lo que tenían al lado.
- **Pensar en la siguiente versión.** Cada trozo tiene un nombre con una huella (`TeamPage-Bx3k.js`). Al publicar, los nombres cambian y los viejos desaparecen. Si alguien tenía la web abierta, al navegar pediría un archivo que ya no existe. La salida es recargar la página una vez para traer la versión nueva, con una marca para no recargar en bucle.

La idea para recordar: el usuario no debería pagar, en datos ni en espera, por pantallas que no va a abrir.

## 97. Vaciar una tabla: TRUNCATE o DELETE

Hecha por Codex y revisada por Claude.

Antes de cada prueba, `resetDb()` deja la base como recién instalada. Lo hacía con `TRUNCATE`, que parece lo más rápido: no revisa fila por fila, tira la tabla entera. Pero para hacerlo Postgres **crea archivos nuevos** para la tabla y cada índice, y borra los viejos. Con tablas grandes vale la pena; con tablas de tres filas, lo caro es justamente eso, tocar el disco. Con 25 tablas y cientos de pruebas, eran unos 400 ms cada vez, y con la máquina ocupada bastaba para pasar el límite de 5 s.

`DELETE` hace lo contrario: marca las filas como borradas sin tocar los archivos. Para pocas filas tarda menos de un milisegundo. Dos cosas que cambian al pasar de uno a otro:

- **El orden importa.** `TRUNCATE` de varias tablas a la vez no se queja de las relaciones entre ellas; `DELETE` sí. Hay que borrar primero los hijos (cobros, sesiones) y después los padres (citas, clientes).
- **Todo junto o nada.** Con una sola transacción, si algo falla a la mitad se deshace todo y la base no queda a medio limpiar.

Lo otro que se ganó fue **no abrir una conexión nueva cada vez**: abrir una conexión también cuesta, y ahora cada archivo de pruebas reutiliza la misma.

La idea para recordar: «más rápido» depende del tamaño. Antes de cambiar algo por velocidad, se mide con los datos reales.

## 98. Un enlace como llave

Hecha por Codex y revisada por Claude.

El cliente de una barbería no tiene cuenta ni contraseña. Para que pueda ver y cambiar sus citas, el bot le manda un **enlace con un token**: 32 bytes al azar, tantos que adivinarlo es imposible en la práctica. Quien tiene el enlace actúa en nombre de ese celular en esa barbería, durante 24 horas. Es la misma idea de los enlaces para restablecer la contraseña: la llave es algo que solo llegó a tu WhatsApp.

Lo que hace que sea seguro no es solo el token, sino lo que la API **no** acepta:

- **Nunca recibe el celular.** Sale del enlace. Así nadie puede cambiar el número en la petición y ver las citas de otro.
- **Cada cita se revisa contra el enlace.** Los códigos de cita (A001, A002…) son fáciles de adivinar, pero si la cita no es de ese celular y de esa barbería, la respuesta es la misma que si no existiera: no da pistas.
- **Límite de intentos** por IP, por si alguien prueba tokens a lo loco.
- **Vence y se borra.** A las 24 horas deja de servir, y a los 30 días desaparece de la base, igual que los enlaces de reservar.

Mover una cita tiene su propio cuidado: se **bloquea la fila** (`FOR UPDATE`) para que dos cambios a la vez no se pisen, se revisan las mismas reglas que en una reserva nueva y, si la hora nueva ya la tomó otro, toda la transacción se deshace. La cita original nunca queda a medias.

La idea para recordar: una llave sin contraseña puede ser segura si lo que abre es poco, dura poco y todo lo demás se comprueba del lado del servidor.

## 99. Un mismo botón atrás para dos pantallas

Hecha por Codex y revisada por Claude.

En el celular, el botón atrás sale de la página si la aplicación no hace nada. La reserva ya tenía una pieza que lo evita: cada vez que se avanza un paso, guarda una entrada en el historial del navegador, y cuando el usuario pulsa atrás, vuelve al paso anterior en vez de salir.

«Mis citas» necesitaba lo mismo con otros pasos (lista, hora, confirmar). En lugar de copiar la pieza, se separó en una **versión general** que recibe la lista de pasos en orden. La reserva la usa con sus cinco pasos y Mis citas con sus tres. Así, si mañana se corrige algo del botón atrás, se corrige en las dos pantallas.

El riesgo de este tipo de cambio es romper lo que ya funcionaba. Por eso, además de las pruebas, se recorrió una reserva entera hacia adelante y hacia atrás en el navegador antes de darla por buena.

La idea para recordar: cuando dos pantallas necesitan el mismo comportamiento, se comparte la pieza y se prueba otra vez la pantalla vieja, no solo la nueva.

## 100. Palabras clave antes de la IA

Hecha por Codex y revisada por Claude.

El bot tiene un asistente con IA que entiende frases como «corte con Carlos el viernes a las 4». Pero cuando el cliente escribe solo «mis citas», no hace falta preguntarle a la IA: la respuesta siempre es la misma, el enlace. Por eso el bot revisa primero una lista corta de frases y, si coincide, responde directo. Es más rápido, no gasta cupo de la IA y nunca se equivoca.

El truco está en **normalizar** el texto antes de comparar: pasar a minúsculas, quitar tildes, signos al inicio y al final y espacios repetidos. Así «¿MÍS   CITAS?!» y «mis citas» son lo mismo.

Dos cuidados para no pisar a la IA:

- **Mensaje completo, no palabra suelta.** «cancelar» solo manda el enlace, pero «cancela la cita A003 por favor» sigue yendo al asistente, que sabe hacerlo.
- **Respetar la conversación.** Si el bot está esperando un Sí/No, la palabra «cancelar» puede significar «no, mejor no»: en ese caso el texto va al asistente.

La idea para recordar: lo predecible se resuelve con reglas simples; la IA se guarda para lo que de verdad necesita entender.

## 101. Filtrar por quién eres hoy, no solo por a quién se envió

Hecha por Codex y revisada por Claude.

Cada aviso se guarda una vez y se anota a quién va dirigido (una fila por destinatario). Lo natural sería mostrarle a cada cuenta sus filas y listo. Pero una cuenta puede cambiar: alguien que fue administrador y ahora es barbero, o un barbero que pasó a otra ficha. Sus filas viejas siguen ahí, con avisos de promociones o de otro barbero que ya no le corresponden.

Por eso, cuando entra un barbero, la consulta pide tres cosas a la vez:

- que la fila sea para su cuenta;
- que el aviso sea de su ficha actual;
- que sea de los dos tipos que le tocan (cancelación o cambio del cliente).

Lo mismo vale para «marcar como leído»: aunque envíe el identificador de un aviso ajeno, el filtro lo ignora.

La idea para recordar: quién puede ver algo se decide con lo que la persona es ahora, no solo con lo que se guardó cuando se creó el dato.

## 102. Primero guardar, después avisar

Hecha por Codex y revisada por Claude.

Al cobrar una cita pasan dos cosas: se guarda el cobro en la base de datos y se le manda al cliente el enlace para calificar. El orden importa.

Todo lo que se guarda va dentro de una **transacción**: o se guarda todo, o nada. El enlace se crea ahí adentro, junto con el cobro. Si algo falla (por ejemplo, la promoción ya no aplica), la transacción se deshace y el enlace desaparece con ella.

El mensaje de WhatsApp, en cambio, no se puede «deshacer». Por eso se manda **después** de que la transacción terminó bien. Si se mandara antes y el cobro fallara, el cliente recibiría un enlace para calificar un servicio que la barbería no registró.

Y al revés: si WhatsApp falla, el cobro ya está guardado y no se toca. El enlace queda pendiente para ofrecerlo más tarde.

La idea para recordar: lo que se puede deshacer va adentro de la transacción; lo que sale al mundo (mensajes, correos, pagos) va después, y su fallo no debe romper lo ya guardado.

## 103. Estrellas que también se usan sin mouse

Hecha por Codex y revisada por Claude.

Cinco estrellas parecen un dibujo, pero son una pregunta con cinco respuestas posibles. Por eso por dentro no son imágenes con clic: son **botones de opción** (los mismos círculos de un formulario), escondidos a la vista y con una estrella encima.

Así se gana todo lo que el navegador ya sabe hacer con ese control:

- Con el teclado, las flechas cambian la elección.
- El lector de pantalla anuncia «3 estrellas, seleccionada».
- Se puede elegir una sola a la vez, sin escribir código para eso.

Para mostrar promedios como 3,7 se usa otra pieza: cinco estrellas vacías con una copia rellena encima, recortada hasta el 70 % en la cuarta.

La idea para recordar: antes de dibujar un control nuevo, pregúntate qué control del navegador ya hace eso y vístelo; así la accesibilidad viene incluida.

## 104. Apartar antes de enviar

Hecha por Codex y revisada por Claude.

Cuando el cliente vuelve a escribir, el bot revisa si tiene una calificación pendiente y se la manda. Pero WhatsApp puede entregar dos mensajes casi al mismo tiempo, y cada uno se atiende por separado. Si los dos preguntan «¿hay algo pendiente?» antes de que alguno lo marque, los dos dicen que sí y el cliente recibe el botón repetido.

La solución es **apartar** en vez de preguntar: una sola orden a la base de datos que dice «márcalo como enviado, pero solo si nadie lo ha marcado, y dime cuál fue». La base atiende esa orden de una en una, así que solo uno de los dos mensajes lo consigue; el otro recibe «nada».

¿Y si después el envío falla? Se deshace el apartado (vuelve a quedar pendiente) y se intenta en el próximo mensaje.

La idea para recordar: cuando dos cosas pueden pasar a la vez, no preguntes y luego actúes; aparta y actúa en un solo paso.

## 105. El dibujo dice la verdad; el dedo necesita margen

Hecha por Codex y revisada por Claude.

En la Agenda, cada cita mide lo que dura: una de 10 minutos queda en unos 10 píxeles. Agrandarla mentiría sobre el horario (parecería que dura más y taparía a la siguiente), pero dejarla así hace que en el celular cueste atinarle. La recomendación de accesibilidad es que todo lo que se toca mida al menos 24 píxeles.

La salida es separar dos cosas que solemos tratar como una: **lo que se ve** y **lo que se puede tocar**. El botón se vuelve una caja transparente de 24 píxeles y, adentro, la tarjeta se dibuja en su sitio y con su tamaño real. El dedo tiene margen; el ojo ve la verdad.

Ese margen no puede salir de la nada: solo usa espacio libre, hasta la mitad del hueco con la cita vecina, para que nunca haya dos zonas encimadas. Si dos citas cortas van pegadas, no hay espacio que repartir y se quedan como están.

La idea para recordar: cuando una regla visual choca con una de uso, pregúntate si son de verdad la misma caja; muchas veces se pueden separar.

## 106. Datos de prueba que no dependan de la hora

Hecha por Codex y revisada por Claude.

Las simulaciones del panel arman sus citas alrededor de «hoy» para que la Agenda siempre tenga algo que mostrar. Pero si todas las citas caen en la mañana, al abrir la simulación de noche la ficha del barbero dice «0 citas próximas», y parece un error de la app aunque no lo sea.

La solución fue pensar en cuándo se van a mirar los datos: se agregó una reserva en el próximo día de trabajo de cada barbero. Así, a cualquier hora, hay al menos una cita por delante.

Revisarlo también sirvió para entender una diferencia real: «citas próximas» cuenta desde este momento, y «Faltó hoy» muestra todo el día. Son preguntas distintas («¿qué viene?» y «¿a quién le afectó hoy?»), y por eso no tienen que dar el mismo número.

La idea para recordar: los datos de prueba también envejecen con el reloj; arma los que dependen de la hora para que tengan sentido en la mañana, en la tarde y en la noche.

## 107. Avisar dentro de la misma transacción

Hecha por Codex y revisada por Claude.

Cuando alguien reserva (por la web, WhatsApp o el panel), el barbero de esa cita recibe en la campana «Nueva cita: cliente · servicio · día y hora». Tocarlo abre Mis citas en ese día.

Lo importante es *cuándo* se guarda el aviso: en la misma transacción que la cita. Si la reserva falla o se deshace (por ejemplo, otro cliente ganó esa hora un instante antes), el aviso también desaparece. Así nunca hay un aviso de una cita que no existe, ni una cita sin aviso.

Hay un detalle: la lista de a quién avisar se lee *antes* de abrir la transacción. Así la transacción dura lo menos posible y no bloquea a otras reservas mientras se consultan cuentas.

También se cuida lo que dice el aviso: nada de celular ni precio, y si el nombre es uno genérico («Cliente WhatsApp»), se muestra «Un cliente» para no presentar un nombre inventado como real.

La idea para recordar: si un efecto (un aviso, un registro) debe existir solo cuando la acción principal salió bien, guárdalo en la misma transacción.

## 108. El mismo hecho, contado según quién lo hizo

Hecha por Codex y revisada por Claude.

Cancelar una cita parece una sola acción, pero no es lo mismo si la cancela el cliente o la caja. Antes, el barbero solo se enteraba cuando el cliente cancelaba con el enlace de la web; si cancelaba por WhatsApp o lo hacía el dueño desde el panel, nadie le avisaba.

Ahora la cancelación por WhatsApp avisa igual que la del enlace («Laura canceló su cita…»), a las mismas personas. La del panel usa otro aviso, solo para el barbero, y dice quién la canceló («Laura canceló la cita de Felipe…»). No se reutilizó el aviso del cliente porque diría algo falso: que fue el cliente quien canceló.

Las dos rutas pasan por la misma función de cancelar, y el aviso se guarda en la misma transacción. Así, una cancelación que falla (cita ya cobrada o ya cancelada) no deja un aviso suelto.

La idea para recordar: cuando el mismo cambio puede venir de personas distintas, el aviso debe decir quién lo hizo; si no, informa mal aunque el dato sea correcto.

## 109. Cambiar el aspecto sin que nadie lo note de golpe

Hecha por Codex y revisada por Claude.

La web de reservas tenía un color sacado de un video de referencia. Se quería una identidad propia, pero sin sorprender a las barberías que ya la usan. Por eso la migración hace dos cosas con cuidado: convierte el tema viejo («mafia») en el nuevo («vino») en la misma transacción que cambia la regla de la base, y agrega el marco de la foto con «arco» por defecto, que es el que ya se veía. Quien no toque nada sigue viendo la misma forma de foto, solo con el color nuevo.

Hay un detalle de orden: la regla vieja de la base no aceptaba «vino», así que primero se quita la regla, luego se convierten los datos y al final se pone la regla nueva. Si se hace al revés, la actualización falla.

En la pantalla, las animaciones solo usan movimiento, opacidad y recortes, que el navegador dibuja sin recalcular la página; y si el celular pide menos movimiento, la foto solo aparece y desaparece. Con muchos barberos, la fila se desliza de lado en vez de apretar todo, y el elegido queda siempre a la vista.

La idea para recordar: cuando cambias algo que ya usan otros, el valor por defecto debe ser lo que ya tenían; lo nuevo se elige, no se impone.

## 110. Dejar que el cliente elija, pero que el servidor decida

Hecha por Codex y revisada por Claude.

Cuando una barbería elige «Cejas» del catálogo, el servicio nuevo necesita la foto de cejas. La forma fácil sería que el navegador mandara la dirección de la foto. El problema es que cualquiera podría mandar otra dirección, por ejemplo una imagen de otro sitio, y quedaría guardada y se vería en la web de reservas.

Por eso el navegador solo manda una clave corta («cejas») y el servidor la revisa contra una lista cerrada. Si la clave existe, el servidor arma la dirección de la foto; si no existe, responde con un error. El navegador nunca decide qué imagen se guarda.

Lo demás sí queda libre: el catálogo solo llena el formulario con nombre, descripción y duración, y la barbería puede cambiarlos antes de guardar. El servicio es una copia, así que cambiar el catálogo más adelante no toca los servicios que ya existen.

La idea para recordar: deja que el usuario elija entre opciones, pero que lo que se guarda lo arme el servidor a partir de esa elección.
