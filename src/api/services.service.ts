// Servicios desde el panel (fase 5a de PLAN-SAAS.md): crear, editar, activar/desactivar y quién los hace.
// Todo pasa por withShop (RLS) vía db.ts.
//
// Reglas:
//   - El id se genera del nombre: "Corte" → corte; si ya existe, corte-2.
//   - Un servicio nuevo lo hacen todos los barberos activos, salvo que se diga cuáles.
//   - Cambiar duración o precio NO toca las citas ya agendadas: cada cita guarda su precio y su hora de fin.
//   - Desactivar un servicio no cancela sus citas: deja de ofrecerse para reservas nuevas.
//   - Un combo puede incluir otros servicios ("Corte + barba" → corte, barba), un solo nivel: un combo
//     no incluye otro combo. Solo se usa para avisar en el panel; no cambia las reglas de reserva.

import { slugify } from "./auth.service";
import { catalogImageUrl, type NewServiceBody, type PanelService, type UpdateServiceBody } from "./contract";
import {
  barberIds,
  insertService,
  listBarbers,
  listServicesForPanel,
  serviceIds,
  setServiceBarbers,
  setServiceComponents,
  updateService,
  upcomingByService,
} from "./db";
import type { Result } from "./booking.service";

const fail = (code: "NOT_FOUND" | "INVALID_INPUT", message: string) => ({ ok: false as const, code, message });

export async function listarServiciosPanel(shopId: string, now: Date = new Date()): Promise<PanelService[]> {
  const [rows, upcoming] = await Promise.all([listServicesForPanel(shopId), upcomingByService(shopId, now)]);
  return rows.map((s) => ({
    id: s.id,
    name: s.name,
    description: s.description,
    imageUrl: s.imageUrl,
    durationMin: s.durationMin,
    priceCOP: s.priceCOP,
    active: s.active,
    barberIds: s.barberIds,
    includes: s.includes,
    upcomingAppointments: upcoming.get(s.id) ?? 0,
  }));
}

async function servicio(shopId: string, id: string, now: Date): Promise<PanelService | undefined> {
  return (await listarServiciosPanel(shopId, now)).find((s) => s.id === id);
}

/** Los barberos pedidos tienen que existir en esta barbería (si no, 404: nada se guarda a medias). */
async function checkBarbers(shopId: string, ids: string[] | undefined): Promise<Result<string[] | undefined>> {
  if (!ids) return { ok: true, data: undefined };
  const known = new Set(await barberIds(shopId));
  const unknown = ids.find((b) => !known.has(b));
  if (unknown) return fail("NOT_FOUND", `No existe el barbero '${unknown}'.`);
  return { ok: true, data: [...new Set(ids)] };
}

/**
 * Lo que incluye un combo: servicios que existen, distintos de él y que no son combos.
 * Y un servicio que otro combo incluye no puede volverse combo (sería un combo dentro de otro).
 */
async function checkIncludes(shopId: string, serviceId: string | undefined, ids: string[] | undefined): Promise<Result<string[] | undefined>> {
  if (!ids) return { ok: true, data: undefined };
  const unique = [...new Set(ids)];
  if (unique.length === 0) return { ok: true, data: [] };
  const all = await listServicesForPanel(shopId);
  const byId = new Map(all.map((s) => [s.id, s]));
  for (const id of unique) {
    const part = byId.get(id);
    if (!part) return fail("NOT_FOUND", `No existe el servicio '${id}'.`);
    if (id === serviceId) return fail("INVALID_INPUT", "Un servicio no puede incluirse a sí mismo.");
    if (part.includes.length) return fail("INVALID_INPUT", `"${part.name}" ya es un combo: un combo no puede incluir otro combo.`);
  }
  if (serviceId && all.some((s) => s.includes.includes(serviceId))) {
    return fail("INVALID_INPUT", "Este servicio ya hace parte de un combo: no puede ser combo también.");
  }
  return { ok: true, data: unique };
}

export async function crearServicio(shopId: string, input: NewServiceBody, now: Date = new Date()): Promise<Result<PanelService>> {
  const barbers = await checkBarbers(shopId, input.barberIds);
  if (!barbers.ok) return barbers;
  const includes = await checkIncludes(shopId, undefined, input.includes);
  if (!includes.ok) return includes;
  const taken = new Set(await serviceIds(shopId));
  const base = slugify(input.name) || "servicio";
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  await insertService(shopId, {
    id,
    imageUrl: input.catalogKey ? catalogImageUrl(input.catalogKey) : null,
    name: input.name,
    description: input.description || null,
    durationMin: input.durationMin,
    priceCOP: input.priceCOP,
  });
  const who = barbers.data ?? (await listBarbers(shopId)).map((b) => b.id);
  await setServiceBarbers(shopId, id, who);
  if (includes.data) await setServiceComponents(shopId, id, includes.data);
  return { ok: true, data: (await servicio(shopId, id, now))! };
}

export async function actualizarServicio(
  shopId: string,
  id: string,
  input: UpdateServiceBody,
  now: Date = new Date(),
): Promise<Result<PanelService>> {
  if (!(await serviceIds(shopId)).includes(id)) return fail("NOT_FOUND", `No existe el servicio '${id}'.`);
  const barbers = await checkBarbers(shopId, input.barberIds);
  if (!barbers.ok) return barbers;
  const includes = await checkIncludes(shopId, id, input.includes);
  if (!includes.ok) return includes;
  await updateService(shopId, id, {
    name: input.name,
    description: input.description === undefined ? undefined : input.description || null,
    durationMin: input.durationMin,
    priceCOP: input.priceCOP,
    active: input.active,
  });
  if (barbers.data) await setServiceBarbers(shopId, id, barbers.data);
  if (includes.data) await setServiceComponents(shopId, id, includes.data);
  return { ok: true, data: (await servicio(shopId, id, now))! };
}
