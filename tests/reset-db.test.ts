import { pool, resetDb } from "../src/api/db";

test("resetDb elimina los datos de prueba y restaura la demo de Filo", async () => {
  await resetDb();
  await pool.query(`
    INSERT INTO owners (email, name, password_hash) VALUES ('ana@example.invalid', 'Ana', 'scrypt$prueba');
    INSERT INTO shops (slug, name) VALUES ('norte', 'Norte');
    INSERT INTO barbers (shop_id, id, name) SELECT id, 'ana', 'Ana' FROM shops WHERE slug = 'norte';
    UPDATE shops SET name = 'Otro', promotions_enabled = true WHERE slug = 'filo';
    INSERT INTO promotions (shop_id, name, condition_kind, reward_kind, reward_value)
      SELECT id, 'Rebaja', 'always', 'percent', 10 FROM shops WHERE slug = 'filo';
    INSERT INTO appointments (shop_id, barber_id, service_id, client_name, client_phone, start_at, end_at)
      SELECT id, 'carlos', 'corte', 'Luis', '3100000001', now(), now() + interval '30 minutes'
      FROM shops WHERE slug = 'filo';
    UPDATE services SET active = false, price_cop = 1;
  `);
  // El disparador de la cita crea la ficha del cliente.
  expect((await pool.query("SELECT phone FROM clients")).rows).toEqual([{ phone: "3100000001" }]);

  await resetDb();

  for (const table of ["appointments", "clients", "promotions", "owners"]) {
    expect((await pool.query(`SELECT * FROM ${table}`)).rows).toEqual([]);
  }
  expect((await pool.query("SELECT slug, name, appointment_seq, promotions_enabled FROM shops")).rows).toEqual([
    { slug: "filo", name: "Filo Barber Club", appointment_seq: 0, promotions_enabled: false },
  ]);
  const demo = await pool.query(`
    SELECT (SELECT array_agg(id ORDER BY id) FROM barbers WHERE active) AS barberos,
           (SELECT array_agg(price_cop ORDER BY id) FROM services WHERE active) AS precios,
           (SELECT count(*)::int FROM barber_services) AS asignaciones,
           (SELECT count(*)::int FROM service_components) AS componentes,
           (SELECT count(*)::int FROM barber_hours) AS horarios
  `);
  expect(demo.rows[0]).toEqual({
    barberos: ["andres", "carlos", "luis"],
    precios: [15000, 25000, 35000],
    asignaciones: 9,
    componentes: 2,
    horarios: 13,
  });
});
