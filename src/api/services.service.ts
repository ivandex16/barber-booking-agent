// Servicios desde el panel (fase 5a de PLAN-SAAS.md): crear, editar, activar/desactivar y quién los hace.
// Todo pasa por withShop (RLS) vía db.ts.
//
// Reglas:
//   - El id se genera del nombre: "Corte" → corte; si ya existe, corte-2.
//   - Un servicio nuevo lo hacen todos los barberos activos, salvo que se diga cuáles.
//   - Cambiar duración o precio NO toca las citas ya agendadas: cada cita guarda su precio y su hora de fin.
//   - Desactivar un servicio no cancela sus citas: deja de ofrecerse para reservas nuevas.

import { slugify } from "./auth.service";
import type { NewServiceBody, PanelService, UpdateServiceBody } from "./contract";
import { barberIds, insertService, listServicesForPanel, serviceIds, setServiceBarbers, listBarbers, updateService, upcomingByService } from "./db";
import type { Result } from "./booking.service";

const fail = (code: "NOT_FOUND", message: string) => ({ ok: false as const, code, message });

export async function listarServiciosPanel(shopId: string, now: Date = new Date()): Promise<PanelService[]> {
  const [rows, upcoming] = await Promise.all([listServicesForPanel(shopId), upcomingByService(shopId, now)]);
  return rows.map((s) => ({
    id: s.id,
    name: s.name,
    description: s.description,
    durationMin: s.durationMin,
    priceCOP: s.priceCOP,
    active: s.active,
    barberIds: s.barberIds,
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

export async function crearServicio(shopId: string, input: NewServiceBody, now: Date = new Date()): Promise<Result<PanelService>> {
  const barbers = await checkBarbers(shopId, input.barberIds);
  if (!barbers.ok) return barbers;
  const taken = new Set(await serviceIds(shopId));
  const base = slugify(input.name) || "servicio";
  let id = base;
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`;
  await insertService(shopId, {
    id,
    name: input.name,
    description: input.description || null,
    durationMin: input.durationMin,
    priceCOP: input.priceCOP,
  });
  const who = barbers.data ?? (await listBarbers(shopId)).map((b) => b.id);
  await setServiceBarbers(shopId, id, who);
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
  await updateService(shopId, id, {
    name: input.name,
    description: input.description === undefined ? undefined : input.description || null,
    durationMin: input.durationMin,
    priceCOP: input.priceCOP,
    active: input.active,
  });
  if (barbers.data) await setServiceBarbers(shopId, id, barbers.data);
  return { ok: true, data: (await servicio(shopId, id, now))! };
}
