# Barber Booking Agent

[![CI](https://github.com/ivandex16/barber-booking-agent/actions/workflows/ci.yml/badge.svg)](https://github.com/ivandex16/barber-booking-agent/actions/workflows/ci.yml)

A console chat agent that books barbershop appointments in natural language, built with **Gemini function calling** (`@google/genai`) on top of a small TypeScript booking service.

> Personal demo project with fictional data (barbers, services and clients are made up).

```
Tú: con carlos para hoy a las 4 pm
  [log] listarHorarios({"barberId":"carlos","serviceId":"corte","date":"2026-11-25"}) -> 68 ms {...}
Agente: Para confirmar tu cita con Carlos para hoy a las 4:00 PM, indícame tu nombre completo y tu celular.
Tú: ivan cabeza, telefono es 3218816736

Vas a RESERVAR esta cita:
  Barbero:  Carlos
  Servicio: Corte (30 min)
  Fecha:    miércoles, 25 de noviembre, 4:00 p. m.
  Precio:   $25.000 COP
¿Confirmas? Escribe "sí" para continuar: si
Agente: ¡Listo! Tu cita ha quedado reservada (ID A001).
```

## How it works

1. The user writes a message in the console (`src/cli.ts`).
2. The agent (`src/agent/agent.ts`) sends the conversation, a system prompt with today's date in `America/Bogota`, and five tool declarations to Gemini.
3. The model either answers with text or asks to call a tool.
4. **My code validates the arguments with Zod** (`src/agent/tools.ts`). Invalid arguments never reach the business logic; the validation error goes back to the model so it can correct itself.
5. Before `reservarCita` or `cancelarCita`, the CLI shows a summary and **only runs it if the user types "sí"**.
6. The booking service (`src/api/booking.service.ts`) applies the business rules and returns a result or a typed error (`CONFLICT`, `OUTSIDE_HOURS`, `IN_PAST`...).
7. The result goes back to the model, up to **6 steps per message**.

Key idea: **the model decides what to do; the code decides whether it can be done.** The rules live in code, not in the prompt.

## Tech stack

Node.js 22+, TypeScript, `tsx`, `@google/genai` (Gemini function calling), Zod 4, PostgreSQL 18 in Docker (`pg` driver), Express 5, MCP TypeScript SDK, Jest with `ts-jest` and supertest.

## Tools exposed to the model

| Tool | What it does |
| --- | --- |
| `listarBarberosYServicios` | Barbers, working days, services, duration and price |
| `listarHorarios` | Free start times for a barber, service and date |
| `reservarCita` | Books an appointment (requires confirmation) |
| `cancelarCita` | Cancels an active appointment (requires confirmation) |
| `misCitas` | Lists a client's appointments by phone |

The Gemini declarations are generated from the Zod schemas with `z.toJSONSchema()`, so the same schema validates the input and describes it to the model.

## Guardrails

- **Deterministic business rules:** inside business hours (Tue–Sat, 9:00–19:00 Bogotá) and the barber's working days, no overlapping active appointments for the same barber, no bookings in the past, end time computed from the service duration, only active appointments can be cancelled.
- **Database constraints as the last line of defense:** `CHECK`s, foreign keys, and an `EXCLUDE USING gist` constraint that rejects overlapping active appointments for the same barber, even when two bookings arrive at the same moment and both pass the code check (error `23P01`, returned as `CONFLICT`).
- **Argument validation with Zod** before any tool runs (IDs as enums, ISO dates, datetimes with offset, phone format).
- **Human confirmation in code**, not just in the prompt.
- **Step limit** of 6 model calls per message.
- **Retries:** SDK `retryOptions` with exponential backoff for 408/429/5xx, plus an optional fallback model.
- **Logs:** every step logs the model, latency and token usage; every tool call logs its arguments and whether validation passed.

## How to run

```bash
git clone https://github.com/ivandex16/barber-booking-agent.git
cd barber-booking-agent
npm install
docker compose up -d     # PostgreSQL 18 with the schema and sample data
cp .env.example .env      # then set GEMINI_API_KEY (and optionally GEMINI_FALLBACK_MODEL)
npm run agent
```

Other scripts:

```bash
npm test              # Jest suite (needs the Postgres container, no API key)
npm run try:booking   # checks the booking rules without calling Gemini (resets local appointments)
npm run try:tools     # checks the Zod schemas without calling Gemini
npm run typecheck
```

Set `AGENT_LOGS=off` to hide the `[log]` lines.

## Testing

`npm test` runs 59 tests in a few seconds against a real PostgreSQL. None of them calls Gemini or needs an API key.

Before the suite, Jest creates a separate `barberia_test` database in the same container and applies `db/*.sql`, so the development data is never touched. Test files run one at a time because they share that database.

**CI.** GitHub Actions (`.github/workflows/ci.yml`) runs `typecheck`, `build` and the full suite on every pull request and every push to `main`. The job starts a `postgres:18-alpine` service container, waits for its `pg_isready` healthcheck, and points `TEST_DATABASE_URL` at it, so CI uses the same schema files and the same Postgres version as local development. No API key is needed.

| File | What it covers |
| --- | --- |
| `tests/time.test.ts` | Bogotá date helpers, including the "today in UTC" bug (What broke first #1) |
| `tests/booking.service.test.ts` | Business rules: business hours, no bookings in the past, no overlapping appointments (back-to-back is fine in either order, a cancelled slot is freed, another barber can take the same time) |
| `tests/tools.test.ts` | The Zod schemas as a `test.each` table of valid and invalid tool calls, and a check that invalid arguments never reach the booking service |
| `tests/api.test.ts` | The HTTP API with supertest: status codes and JSON errors for each route, without opening a port |
| `tests/mcp.test.ts` | The MCP server through a real MCP client over an in-memory transport: the tool list, `readOnlyHint`, Zod rejection, and errors as `isError` |
| `tests/agent.test.ts` | The agent loop with a fake Gemini client: no booking without confirmation, invalid arguments are never executed, the 6-step limit, and the fallback model (503 switches, 400 does not) |

How the tests are built:

- **Fake model, real code.** `generateContent` is replaced with a `jest.fn()` that returns scripted responses (a tool call, text, or an `ApiError`). The tests check what the agent does with each response, not what Gemini says.
- **Fixed clock.** Booking tests pass a fixed `now`, and the agent tests fake `Date` only, so results don't depend on the day the suite runs.
- **Clean state.** `resetDb()` runs `TRUNCATE` and restarts the id sequence before each test, so every test starts with no appointments and the next id is `A001`.
- **One broken rule per invalid case.** Each invalid row changes a single field of a valid booking, so a green test means the rule under test did the rejecting.
- **Tests were checked against broken code.** Each guardrail was broken on purpose (a booking function that always fails, the phone regex, the name length, the confirmation step, argument validation, the fallback rule) to confirm the matching test turns red. This caught two tests that passed without asserting anything.

## REST API

The same booking service is also exposed over HTTP with Express 5. Routes validate input with the same Zod schemas the agent uses (`src/api/schemas.ts`), so the model and an HTTP client are held to the same rules.

```bash
docker compose up -d db
npm run api               # http://localhost:3000, runs the TypeScript directly with tsx
```

Or run everything in Docker, the way it would be deployed:

```bash
docker compose up -d --build   # Postgres + the API image; set API_PORT in .env if 3000 is taken
```

The `Dockerfile` has two stages. The build stage installs all dependencies and bundles `src/api/server.ts` into a single `dist/server.js` with esbuild. The runtime stage starts from a clean `node:22-alpine`, installs production dependencies only, copies `dist/`, runs as the non-root `node` user, and has a `HEALTHCHECK` on `/health`. In Compose, the API waits for Postgres to be healthy and reaches it by its service name (`db`), not `localhost`.

| Method and path | What it does | Success |
| --- | --- | --- |
| `GET /health` | Checks that Postgres answers | 200 |
| `GET /barbers` | Barbers, services and opening hours | 200 |
| `GET /slots?barberId=&serviceId=&date=` | Free start times for a day | 200 |
| `POST /appointments` | Books an appointment (JSON body) | 201 |
| `GET /appointments?clientPhone=` | A client's appointments | 200 |
| `POST /appointments/:id/cancel` | Cancels an appointment (it is kept as `cancelled`) | 200 |

Errors are JSON: `400` for invalid input or broken JSON, `404` for unknown ids or routes, and the business errors from the service are mapped in `src/api/http-errors.ts`: `404` not found, `422` for a request that breaks a business rule (outside hours, in the past), `409` for a clash with saved data (slot taken, already cancelled). Unexpected errors return a generic `500` and are only logged on the server.

## MCP server

The same five tools are also published as an [MCP](https://modelcontextprotocol.io) server over stdio (`@modelcontextprotocol/sdk`), so any MCP client (Claude Desktop, Claude Code, MCP Inspector) can book appointments. There is no new logic: each tool validates with the same Zod schemas and calls the same `booking.service.ts`. Business errors come back with `isError: true` and the error code. Read-only tools are marked with `readOnlyHint`, so clients ask the user before running `reservarCita` or `cancelarCita`.

```bash
docker compose up -d db
npm run build                                          # creates dist/mcp.js
npx @modelcontextprotocol/inspector node dist/mcp.js   # try the tools in the browser
```

Claude Desktop (`claude_desktop_config.json`, use your own absolute path):

```json
{
  "mcpServers": {
    "barber-booking": {
      "command": "node",
      "args": ["C:\\path\\to\\barber-booking-agent\\dist\\mcp.js"],
      "env": { "DATABASE_URL": "postgres://barberia:barberia@localhost:5432/barberia" }
    }
  }
}
```

stdout is the protocol channel, so the server only logs to stderr.

## Database (PostgreSQL in Docker)

```bash
docker compose up -d          # Postgres 18 on localhost:5432, runs db/*.sql on first start
docker compose exec db psql -U barberia -d barberia -c "\d appointments"
docker compose down -v        # stop and delete the volume (re-runs the schema next time)
```

The schema in `db/01-schema.sql` repeats the main rules as constraints, so bad data is rejected even if the code has a bug: foreign keys to barbers and services, `CHECK` on the appointment id, phone format, name length, `end_at > start_at` and status, and `TIMESTAMPTZ` for every instant.

The code talks to Postgres through a `pg` connection pool in `src/api/db.ts`, always with parameters (`$1`, `$2`), never by pasting values into SQL. Appointment ids (`A001`, `A002`...) come from a Postgres sequence. `listarHorarios` loads the barber's appointments for the day in one query and checks every slot in memory, instead of one query per slot.

`db/02-no-overlap.sql` closes a race condition: `reservarCita` checks for overlaps and then inserts, so two concurrent requests for the same slot could both pass the check. The `EXCLUDE` constraint makes Postgres reject the second insert, and the service maps that error to `CONFLICT`.

## What broke first (and how I fixed it)

Real problems found while building and testing this project:

1. **"Today" was the wrong day after 7 PM.** The first version built the date with `new Date().toISOString()`, which returns the UTC date. In Bogotá (UTC-5) that is already tomorrow from 7 PM on, so "mañana" would have meant the day after. *Fix:* compute the date with `Intl.DateTimeFormat` in `America/Bogota`.
2. **Loose schemas let bad input crash the service.** With `z.string()` everywhere, `date: "mañana"` passed validation and crashed `listarHorarios` with `RangeError: Invalid time value`, and a phone like `12345` was booked. *Fix:* strict Zod schemas (`z.iso.date()`, enums for IDs, regex for phone and appointment ID).
3. **Times without an offset changed meaning by machine.** `2026-12-01T10:00:00` (no offset) was parsed in the machine's time zone; on a UTC machine it became 5:00 AM in Bogotá and the user got a confusing "outside business hours" error. *Fix:* `z.iso.datetime({ offset: true })` rejects it, and the model resends the time with `-05:00`.
4. **Gemini returned 503 "high demand" and one retry was not enough.** *Fix:* enabled the SDK's built-in exponential backoff (`httpOptions.retryOptions`) and added an optional fallback model. To avoid mixing models inside a tool-calling turn, the fallback only kicks in at the first step of a turn, only once per session, and the previous model's thought signatures are stripped from the history when it switches.
5. **The model assumed a service.** When the user said "con Carlos para hoy a las 4 pm" without choosing a service, the model picked "corte" on its own. The confirmation step caught it before booking, but it should ask. *Fix:* added an explicit prompt rule to never assume the service or the barber.
6. **Two simultaneous bookings both got the same slot.** After moving to PostgreSQL, a test that fires two bookings for Carlos at 10:00 with `Promise.all` sometimes saved both (`A001` and `A002`, same barber, same time). Both requests ran the overlap check before either one inserted. *Fix:* an `EXCLUDE USING gist` constraint in Postgres (`db/02-no-overlap.sql`) rejects the second insert with error `23P01`, which the service returns as `CONFLICT`. A deterministic test inserts the overlapping row directly to prove the database blocks it.

Observed latency with the fallback model: 1–15 s per model step, so a booking takes several seconds end to end.

## Next steps

- Streaming responses to reduce perceived latency.
