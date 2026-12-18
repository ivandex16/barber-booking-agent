// Catálogo para la web de reservas: barberos y servicios con sus datos visuales.
// Es solo lectura y no tiene reglas de negocio; por eso no vive en booking.service.ts.
// El agente y el MCP siguen usando listarBarberosYServicios (más corto, sin fotos).

import { horarioDeLaBarberia } from "./booking.service";
import type { CatalogResponse } from "./contract";
import { listCatalogBarbers, listCatalogServices } from "./db";

export async function catalogo(shopId: string): Promise<CatalogResponse> {
  const [barbers, services] = await Promise.all([listCatalogBarbers(shopId), listCatalogServices(shopId)]);
  return {
    // Desde la fase 4 el horario sale de los barberos (barber_hours), no de una constante.
    businessHours: await horarioDeLaBarberia(shopId),
    barbers: barbers.map(({ id, name, specialty, photoUrl, workDays, serviceIds }) => ({ id, name, specialty, photoUrl, workDays, serviceIds })),
    services: services.map(({ id, name, description, imageUrl, durationMin, priceCOP }) => ({ id, name, description, imageUrl, durationMin, priceCOP })),
  };
}
