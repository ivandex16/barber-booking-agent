// Alta guiada de una barbería nueva (fase 7a de PLAN-SAAS.md).
//
// El asistente del panel junta todo (datos, barberos, servicios y horario) y lo manda en UN envío:
// se guarda en una sola transacción (withShop), así nunca queda una barbería a medias
// (barberos sin servicios, servicios sin horario). Al final se marca setup_done_at.

import { slugify } from "./auth.service";
import type { Result } from "./booking.service";
import { catalogImageUrl, SERVICE_CATALOG, type SetupBody } from "./contract";
import { withShop } from "./db";

const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** "Carlos", "Carlos", "Andrés" → carlos, carlos-2, andres (sin chocar con los que ya existan). */
function uniqueIds(names: string[], taken: Set<string>, fallback: string): string[] {
  return names.map((name) => {
    const base = slugify(name) || fallback;
    let id = base;
    for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
    taken.add(id);
    return id;
  });
}

export async function completarAlta(shopId: string, body: SetupBody): Promise<Result<{ setupDone: true }>> {
  return withShop(shopId, async (db) => {
    // FOR UPDATE: dos pestañas enviando el asistente a la vez → la segunda espera y ve que ya está listo.
    const { rows } = await db.query<{ done: boolean }>(`SELECT setup_done_at IS NOT NULL AS done FROM shops WHERE id = $1 FOR UPDATE`, [shopId]);
    if (rows[0]?.done) return { ok: false as const, code: "CONFLICT" as const, message: "Esta barbería ya está configurada. Cambia lo que necesites desde el panel." };

    await db.query(`UPDATE shops SET address = $2, whatsapp = $3, theme = $4, setup_done_at = now() WHERE id = $1`, [
      shopId,
      body.profile.address,
      body.profile.whatsapp,
      body.profile.theme,
    ]);

    const existing = await db.query<{ id: string; kind: string }>(
      `SELECT id, 'b' AS kind FROM barbers WHERE shop_id = $1 UNION ALL SELECT id, 's' FROM services WHERE shop_id = $1`,
      [shopId],
    );
    const barberIds = uniqueIds(
      body.barbers.map((b) => b.name),
      new Set(existing.rows.filter((r) => r.kind === "b").map((r) => r.id)),
      "barbero",
    );
    const serviceIds = uniqueIds(
      body.services.map((s) => s.name),
      new Set(existing.rows.filter((r) => r.kind === "s").map((r) => r.id)),
      "servicio",
    );

    for (const [i, b] of body.barbers.entries()) {
      await db.query(`INSERT INTO barbers (shop_id, id, name, specialty) VALUES ($1, $2, $3, $4)`, [shopId, barberIds[i], b.name.trim(), b.specialty?.trim() || null]);
      for (const day of new Set(body.hours.days)) {
        await db.query(`INSERT INTO barber_hours (shop_id, barber_id, weekday, start_min, end_min) VALUES ($1, $2, $3, $4, $5)`, [
          shopId,
          barberIds[i],
          day,
          toMin(body.hours.start),
          toMin(body.hours.end),
        ]);
      }
    }
    for (const [i, s] of body.services.entries()) {
      await db.query(`INSERT INTO services (shop_id, id, name, duration_min, price_cop, description, image_url) VALUES ($1, $2, $3, $4, $5, $6, $7)`, [
        shopId,
        serviceIds[i],
        s.name.trim(),
        s.durationMin,
        s.priceCOP,
        SERVICE_CATALOG.find((item) => item.key === s.catalogKey)?.description ?? null,
        s.catalogKey ? catalogImageUrl(s.catalogKey) : null,
      ]);
    }
    // Todos los barberos hacen todos los servicios; se ajusta después desde el panel.
    await db.query(
      `INSERT INTO barber_services (shop_id, barber_id, service_id)
       SELECT $1, b, s FROM unnest($2::text[]) AS b, unnest($3::text[]) AS s`,
      [shopId, barberIds, serviceIds],
    );
    return { ok: true as const, data: { setupDone: true as const } };
  });
}

/** "Lo configuro después": la barbería queda vacía y el panel deja de mostrar el asistente. */
export async function saltarAlta(shopId: string): Promise<void> {
  await withShop(shopId, (db) => db.query(`UPDATE shops SET setup_done_at = COALESCE(setup_done_at, now()) WHERE id = $1`, [shopId]));
}
