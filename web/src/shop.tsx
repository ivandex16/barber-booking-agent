// La barbería del enlace de reserva (fase 5b). Llega con la sesión (GET /sessions/:token → shop)
// y la usan la barra de arriba, el catálogo, las horas libres y la pantalla final.

import { createContext, useContext, type ReactNode } from "react";
import type { PublicShop } from "@contract";
import { BRAND } from "./config";

const ShopContext = createContext<PublicShop | undefined>(undefined);

export function ShopProvider({ shop, children }: { shop: PublicShop | undefined; children: ReactNode }) {
  return <ShopContext.Provider value={shop}>{children}</ShopContext.Provider>;
}

export const useShop = () => useContext(ShopContext);

/** "Filo Barber Club" → ["Filo", "Barber Club"]: la primera palabra fuerte, el resto en el color del tema. */
export function splitName(name: string | undefined): [string, string] {
  if (!name) return [BRAND.name, BRAND.suffix];
  const [first = name, ...rest] = name.trim().split(/\s+/);
  return [first, rest.join(" ")];
}
