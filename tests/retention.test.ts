// SEC-08: plazos de borrado y solicitud de un cliente.
import { readFileSync } from "node:fs";
import path from "node:path";
import { pool, resetDb, withShop } from "../src/api/db";
import { PRIVACY_VERSION } from "../src/api/privacy";
import {
  BOOKING_SESSION_DAYS,
  deleteExpiredData,
  eraseClient,
  ERASED_NAME,
  ERASED_PHONE,
  INBOUND_DAYS,
  NOTIFICATION_DAYS,
  OWNER_TOKEN_DAYS,
} from "../src/api/retention";

const NOW = new Date("2026-06-15T12:00:00Z");
const PHONE = "3001234567";
const OTHER = "3007654321";
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000);
const count = async (table: string) => (await pool.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table}`)).rows[0]!.n;

const shopId = async () => (await pool.query<{ id: string }>(`SELECT id FROM shops WHERE slug = 'filo'`)).rows[0]!.id;
const inbound = (id: string, phone: string, at: Date) =>
  pool.query(`INSERT INTO whatsapp_inbound (wamid, from_phone, received_at) VALUES ($1, $2, $3)`, [id, `57${phone}`, at]);
const session = async (letter: string, phone: string, expires: Date) =>
  pool.query(
    `INSERT INTO booking_sessions (token, shop_id, client_phone, client_name, expires_at, created_at) VALUES ($1, $2, $3, 'Ana', $4, $5)`,
    [letter.repeat(43), await shopId(), phone, expires, new Date(expires.getTime() - 60_000)],
  );
const appointment = async (phone: string | null, start: Date) =>
  pool.query(
    `INSERT INTO appointments (shop_id, barber_id, service_id, client_name, client_phone, start_at, end_at)
     VALUES ($1, 'carlos', 'corte', 'Ana', $2, $3, $4)`,
    [await shopId(), phone, start, new Date(start.getTime() + 30 * 60_000)],
  );

beforeEach(resetDb);

test("borra lo que cumplió su plazo y deja lo demás; las citas no se tocan", async () => {
  await inbound("viejo", PHONE, ago(INBOUND_DAYS + 1));
  await inbound("nuevo", PHONE, ago(INBOUND_DAYS - 1));
  await session("a", PHONE, ago(BOOKING_SESSION_DAYS + 1));
  await session("b", PHONE, ago(BOOKING_SESSION_DAYS - 1));
  const { rows } = await pool.query<{ id: string }>(
    `INSERT INTO owners (email, name, password_hash) VALUES ('retencion@example.invalid', 'Prueba', 'scrypt$x') RETURNING id`,
  );
  for (const [letter, expires] of [["1", ago(OWNER_TOKEN_DAYS + 1)], ["2", ago(OWNER_TOKEN_DAYS - 1)]] as const) {
    for (const table of ["owner_sessions", "password_resets"]) {
      await pool.query(`INSERT INTO ${table} (token_hash, owner_id, created_at, expires_at) VALUES ($1, $2, $3, $4)`, [
        letter.repeat(64),
        rows[0]!.id,
        new Date(expires.getTime() - 60_000),
        expires,
      ]);
    }
  }
  await appointment(PHONE, ago(400));

  expect(await deleteExpiredData(NOW)).toEqual({ inbound: 1, bookingSessions: 1, ownerSessions: 1, passwordResets: 1, auditEntries: 0, notifications: 0 });
  for (const table of ["whatsapp_inbound", "booking_sessions", "owner_sessions", "password_resets", "appointments"]) {
    expect(await count(table)).toBe(1);
  }
});

test("borra solo los avisos de más de 90 días junto con sus destinatarios", async () => {
  const shop = await shopId();
  const owners = await pool.query<{ id: string }>(
    `INSERT INTO owners (email, name, password_hash) VALUES
       ('uno@example.invalid', 'Uno', 'scrypt$x'), ('dos@example.invalid', 'Dos', 'scrypt$x')
     RETURNING id`,
  );
  for (const days of [91, 90, 89]) {
    const { rows } = await pool.query<{ id: string }>(
      `INSERT INTO notifications (shop_id, kind, text, created_at)
       VALUES ($1, 'promotions.enabled', 'Promociones activas', $2) RETURNING id`,
      [shop, ago(days)],
    );
    for (const owner of owners.rows) {
      await pool.query(
        `INSERT INTO notification_recipients (shop_id, notification_id, owner_id) VALUES ($1, $2, $3)`,
        [shop, rows[0]!.id, owner.id],
      );
    }
  }

  expect((await deleteExpiredData(NOW)).notifications).toBe(1);
  expect(await count("notification_recipients")).toBe(4);
  const { rows } = await pool.query(
    `SELECT created_at, count(owner_id)::int AS recipients
     FROM notifications n LEFT JOIN notification_recipients r ON r.shop_id = n.shop_id AND r.notification_id = n.id
     GROUP BY created_at ORDER BY created_at`,
  );
  expect(rows).toEqual([
    { created_at: ago(90), recipients: 2 },
    { created_at: ago(89), recipients: 2 },
  ]);
});

test("una fecha futura no permite borrar avisos de menos de 90 días", async () => {
  await pool.query(
    `INSERT INTO notifications (shop_id, kind, text, created_at)
     VALUES ($1, 'promotions.enabled', 'Reciente', now() - interval '89 days')`,
    [await shopId()],
  );
  const { rows } = await pool.query(`SELECT public.delete_old_notifications(now() + interval '1 year') AS deleted`);
  expect(rows).toEqual([{ deleted: 0 }]);
  expect(await count("notifications")).toBe(1);
});

test("app_user no puede ejecutar la limpieza y api_user no puede borrar directamente", async () => {
  await expect(withShop(await shopId(), (db) => db.query("SELECT public.delete_old_notifications(now())")))
    .rejects.toMatchObject({ code: "42501" });
  await expect(pool.query("DELETE FROM notifications")).rejects.toMatchObject({ code: "42501" });
});

test("solicitud de un cliente: el simulacro no cambia nada y confirmar anonimiza solo lo suyo", async () => {
  await inbound("suyo", PHONE, NOW);
  await inbound("ajeno", OTHER, NOW);
  await session("a", PHONE, NOW);
  await session("b", OTHER, NOW);
  await appointment(PHONE, ago(10));
  const paid = await pool.query(
    `INSERT INTO appointment_charges (shop_id, appointment_id, list_price_cop, total_cop, charged_by)
     SELECT shop_id, id, price_cop, price_cop, gen_random_uuid() FROM appointments WHERE client_phone = $1 RETURNING *`, [PHONE],
  );
  expect(paid.rowCount).toBe(1);
  await appointment(PHONE, ago(-10));
  await appointment(OTHER, ago(20));
  await appointment(null, ago(-20));
  await pool.query("INSERT INTO shops (slug, name) VALUES ('norte', 'Norte')");
  await pool.query("INSERT INTO clients (shop_id, name, phone) SELECT id, 'Ana', $1 FROM shops WHERE slug = 'norte'", [PHONE]);
  const snapshot = async () => ({
    clients: (await pool.query("SELECT * FROM clients ORDER BY id")).rows,
    appointments: (await pool.query("SELECT * FROM appointments ORDER BY id")).rows,
  });
  const before = await snapshot();
  expect(before.clients).toHaveLength(3);
  const expected = { clients: 2, appointments: 2, upcoming: 1, bookingSessions: 1, inbound: 1 };

  expect(await eraseClient(PHONE, { now: NOW })).toEqual(expected);
  expect(await snapshot()).toEqual(before);
  expect(await count("booking_sessions")).toBe(2);
  expect(await count("whatsapp_inbound")).toBe(2);

  expect(await eraseClient(PHONE, { apply: true, now: NOW })).toEqual(expected);
  const after = await snapshot();
  expect((await pool.query("SELECT * FROM appointment_charges")).rows).toEqual(paid.rows);
  expect(after.clients).toEqual(before.clients.filter((c) => c.phone === OTHER));
  const { rows } = await pool.query(
    `SELECT client_name AS name, client_phone AS phone, client_id FROM appointments ORDER BY client_phone`,
  );
  expect(rows).toEqual([
    { name: ERASED_NAME, phone: ERASED_PHONE, client_id: null },
    { name: ERASED_NAME, phone: ERASED_PHONE, client_id: null },
    { name: "Ana", phone: OTHER, client_id: after.clients[0].id },
    { name: "Ana", phone: null, client_id: null },
  ]);
  expect(await count("booking_sessions")).toBe(1);
  expect(await count("whatsapp_inbound")).toBe(1);
});

test.each(["", "12345", "573001234567", ERASED_PHONE])("rechaza el celular %j", async (phone) => {
  await expect(eraseClient(phone, { apply: true })).rejects.toThrow("celular");
});

test("la política publica los mismos plazos y no usa estilos en línea (la CSP los bloquea)", () => {
  const html = readFileSync(path.join(__dirname, "..", "web", "public", "privacidad.html"), "utf8");
  const date = new Date(PRIVACY_VERSION).toLocaleDateString("es-CO", { dateStyle: "long", timeZone: "UTC" });
  expect(html).toContain(date);
  expect(html).toContain(`${INBOUND_DAYS} días`);
  expect(html).toContain(`${BOOKING_SESSION_DAYS} días`);
  expect(html).toContain(`Avisos del panel para dueños y empleados:</strong> ${NOTIFICATION_DAYS} días.`);
  expect(html).not.toMatch(/<style|<script| style=/);
});
