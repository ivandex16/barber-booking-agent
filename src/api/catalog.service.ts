// Catálogo para la web de reservas: barberos y servicios con sus datos visuales.
// Es solo lectura y no tiene reglas de negocio; por eso no vive en booking.service.ts.
// El agente y el MCP siguen usando listarBarberosYServicios (más corto, sin fotos).

import type { CatalogResponse } from "./contract";
import { BUSINESS_HOURS, listCatalogBarbers, listCatalogServices } from "./db";

/** 540 -> "09:00" */
function hhmm(minutes: number): string {
  const h = String(Math.floor(minutes / 60)).padStart(2, "0");
  const m = String(minutes % 60).padStart(2, "0");
  return `${h}:${m}`;
}

export async function catalogo(shopId: string): Promise<CatalogResponse> {
  const [barbers, services] = await Promise.all([listCatalogBarbers(shopId), listCatalogServices(shopId)]);
  return {
    businessHours: {
      days: [...BUSINESS_HOURS.days],
      open: hhmm(BUSINESS_HOURS.openMin),
      close: hhmm(BUSINESS_HOURS.closeMin),
      slotStepMin: BUSINESS_HOURS.slotStepMin,
    },
    barbers,
    services,
  };
}
