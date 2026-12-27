# AGENTS.md

Las reglas del proyecto (ramas, permisos, diseño y pruebas) están en [CLAUDE.md](./CLAUDE.md). Léelo y cúmplelo, seas el agente que seas. Aquí va el reparto del trabajo.

## Antes de empezar
1. Lee `CLAUDE.md`, `docs/REQUISITOS.md` (lo que se va a construir) y `PLAN-SAAS.md` (estado del proyecto). Si tocas seguridad, lee también la sección de seguridad de `PLAN-SAAS.md` y `docs/BITACORA.md`.
2. Si existe el plan de la tarea (`docs/PLAN-R1.md`, `docs/PLAN-R2.md`…), léelo.
3. Revisa `git status`. Si hay cambios que no hiciste, avisa antes de editar.

## Proyecto
- Descripción: reservas para barberías por WhatsApp y web, con panel para el dueño; varias barberías en la misma app.
- Frontend: React, Vite y Tailwind, en `web/`.
- Backend: Node 22 o superior, TypeScript, Express y Zod, en `src/`.
- Base de datos: PostgreSQL (Neon), con RLS por barbería; migraciones en `db/`.

## Comandos
Desde la raíz, salvo lo que diga `web/`. En `web/` no hay pruebas: usa `npm run typecheck` y `npm run build`.
- Instalar: `npm ci`
- Ejecutar: `docker compose up -d`, `npm run api` (API) y, en `web/`, `npm run dev`
- Probar: `npm test` y `npx tsc --noEmit`
- Compilar: `npm run build`

## Roles
Identifica qué agente eres y sigue solo tu rol, salvo que el usuario te pida otra cosa.

### Claude: planifica y revisa
- Escribe planes breves en `docs/PLAN-Rn.md`: partes, archivos, pasos, quién hace cada una y cómo comprobarla.
- Revisa los cambios de Codex y busca errores y riesgos.
- Anota los hallazgos de seguridad en `docs/BITACORA.md`, por gravedad.
- No modifica el código de la aplicación, salvo que el usuario lo pida.

### Codex: implementa
- Sigue el plan sin ampliar el alcance.
- Si el plan es ambiguo o incorrecto, pregunta antes de seguir.
- Corre las pruebas y anota en el plan qué cambió y qué falta.

### Gemini (Antigravity): consulta y cosas menores
- Explica código, investiga y da segundas opiniones.
- Puede editar textos, estilos y documentación, si el plan o el usuario se lo asignan.
- No toca la base de datos, la API, el inicio de sesión ni los permisos.

## Delegación
Claude coordina: reparte cada parte del plan al agente que corresponda según los roles de arriba, usando la orquestación de Orca, sin que el usuario tenga que elegir.
- Antes de empezar, muestra el reparto (parte y agente) y espera la aprobación del usuario.
- Código: Codex. Consultas y cosas menores: Antigravity. Plan y revisión: Claude.
- Solo un agente edita a la vez en la misma carpeta.
- Codex y Antigravity no delegan.
- Claude revisa lo que entregan y lo muestra antes de pasar a la siguiente parte.
- Los agentes delegados cumplen los mismos permisos; delegar no autoriza commit, push ni cambios en la base.
- Si un agente no está disponible o no le queda cupo, avisa; no lo reemplaces sin preguntar.

## Reglas para todos
- Responde en español.
- Solo un agente edita a la vez en la misma carpeta.
- Haz cambios pequeños y respeta el estilo existente.
- No muestres ni guardes claves, contraseñas o tokens.
- No digas que algo funciona sin haberlo comprobado.
- No debilites medidas de seguridad para que algo funcione.

## Pide permiso antes de
- Borrar archivos o datos.
- Instalar o actualizar dependencias.
- Cambiar la base de datos.
- Hacer commit, push o publicar.

## Al terminar
- Actualiza `docs/BITACORA.md`, `docs/ESTUDIO.md` y `PLAN-SAAS.md`, como pide `CLAUDE.md`.
