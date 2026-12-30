// Fichas del panel (R1). El canal de autorización lo establece el servidor.
import { toPanel, type Result } from "./booking.service";
import type { ClientDetailResponse, ClientSearchResponse, NewClientBody, UpdateClientBody } from "./contract";
import { clientAppointments, findClient, insertClient, searchClients, updateClient } from "./db";
import { promocionesDeCliente } from "./promotions.service";
import { formatBogota } from "./time";

const fail = (code: "NOT_FOUND" | "INVALID_INPUT" | "CONFLICT", message: string) => ({ ok: false as const, code, message });
const missing = () => fail("NOT_FOUND", "No se encontró la ficha del cliente");

export async function buscarClientes(shopId: string, q = ""): Promise<ClientSearchResponse> {
  const rows = await searchClients(shopId, q);
  return rows.map(({ lastStart, barberName, serviceName, ...client }) => ({
    ...client,
    lastVisit: lastStart ? { start: formatBogota(lastStart), barberName: barberName!, serviceName: serviceName! } : null,
  }));
}

export async function detalleCliente(shopId: string, id: string, now = new Date()): Promise<Result<ClientDetailResponse>> {
  const client = await findClient(shopId, id);
  if (!client) return missing();
  const birthday = client.birthDay === null ? null : { day: client.birthDay, month: client.birthMonth! };
  const promotions = await promocionesDeCliente(shopId, id, { hasConsent: !!client.consentAt, birthday }, now);
  const { upcoming, history } = await clientAppointments(shopId, id, now);
  return {
    ok: true,
    data: {
      id: client.id,
      name: client.name,
      phone: client.phone,
      birthday,
      promotions,
      consent: client.consentAt ? { at: client.consentAt.toISOString(), source: client.consentSource! } : null,
      createdAt: client.createdAt.toISOString(),
      visits: client.visits,
      upcoming: upcoming.map(toPanel),
      history: history.map(toPanel),
    },
  };
}

export async function crearCliente(shopId: string, input: NewClientBody): Promise<Result<ClientDetailResponse>> {
  let id: string;
  try {
    // La restricción única resuelve tanto duplicados previos como dos altas simultáneas.
    id = await insertClient(shopId, input);
  } catch (err) {
    if ((err as { code?: string }).code === "23505") return fail("CONFLICT", "Ya hay una ficha con ese celular");
    throw err;
  }
  return detalleCliente(shopId, id);
}

export async function actualizarCliente(shopId: string, id: string, input: UpdateClientBody): Promise<Result<ClientDetailResponse>> {
  if (input.birthday && !input.consent) {
    const client = await findClient(shopId, id);
    if (!client) return missing();
    if (!client.consentAt) return fail("INVALID_INPUT", "Para guardar el cumpleaños, el cliente debe autorizar sus datos");
  }
  if (!(await updateClient(shopId, id, input))) return missing();
  return detalleCliente(shopId, id);
}
