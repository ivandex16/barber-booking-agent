// La barbería de la demo ('filo', creada por db/04-shops.sql) para las pruebas (fase 1 del plan SaaS).
import { pool } from "../../src/api/db";
import { defaultShopId } from "../../src/api/shops";

export const filoShopId = defaultShopId;

/**
 * Crea un barbero con un horario simple (fase 4: el horario vive en barber_hours, no en barbers).
 * Corre como dueño de la base (sin RLS): solo para preparar datos de prueba.
 */
export async function seedBarber(
  shopId: string,
  id: string,
  name: string,
  days: number[] = [1, 2, 3, 4, 5],
  startMin = 540,
  endMin = 1140,
): Promise<void> {
  await pool.query(`INSERT INTO barbers (shop_id, id, name) VALUES ($1, $2, $3)`, [shopId, id, name]);
  for (const d of days) {
    await pool.query(`INSERT INTO barber_hours (shop_id, barber_id, weekday, start_min, end_min) VALUES ($1, $2, $3, $4, $5)`, [
      shopId,
      id,
      d,
      startMin,
      endMin,
    ]);
  }
}

/** Crea un servicio y se lo asigna a todos los barberos de esa barbería (fase 5a: barber_services). */
export async function seedService(shopId: string, id: string, name: string, durationMin: number, priceCOP: number): Promise<void> {
  await pool.query(`INSERT INTO services (shop_id, id, name, duration_min, price_cop) VALUES ($1, $2, $3, $4, $5)`, [shopId, id, name, durationMin, priceCOP]);
  await pool.query(`INSERT INTO barber_services (shop_id, barber_id, service_id) SELECT shop_id, id, $2 FROM barbers WHERE shop_id = $1`, [shopId, id]);
}
