// Hooks de TanStack Query: caché, estados de carga/error y reintentos sin escribirlos a mano.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { SessionBookingBody } from "@contract";
import { api, ApiError } from "./client";

/**
 * No reintentar errores que no se arreglan solos (4xx). Sí los de red o 5xx, una vez.
 * Ojo: TanStack Query deduce el tipo de `error` de esta firma. Con `error: unknown`,
 * `query.error` también sería unknown; con `Error` queda bien tipado en los componentes.
 */
const retry = (failures: number, error: Error) =>
  !(error instanceof ApiError && error.status < 500) && failures < 1;

/** Se pide cuando se sabe la barbería (llega con la sesión). */
export function useCatalog(shop: string | undefined) {
  return useQuery({ queryKey: ["catalog", shop], queryFn: () => api.catalog(shop!), enabled: !!shop, staleTime: 5 * 60_000, retry });
}

export function useSession(token: string | null) {
  return useQuery({
    queryKey: ["session", token],
    queryFn: () => api.session(token!),
    enabled: !!token,
    retry,
  });
}

export function useSlots(q: { shop?: string; barberId?: string; serviceId?: string; date?: string }) {
  const ready = !!(q.shop && q.barberId && q.serviceId && q.date);
  return useQuery({
    queryKey: ["slots", q.shop, q.barberId, q.serviceId, q.date],
    queryFn: () => api.slots(q as { shop: string; barberId: string; serviceId: string; date: string }),
    enabled: ready,
    staleTime: 15_000, // los horarios cambian si otro cliente reserva
    retry,
  });
}

export function useBookWithSession(token: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SessionBookingBody) => api.bookWithSession(token, body),
    // Si la hora se ocupó (409), los horarios guardados ya no son ciertos: se vuelven a pedir.
    onError: (err) => {
      if (err instanceof ApiError && err.code === "CONFLICT") void qc.invalidateQueries({ queryKey: ["slots"] });
    },
  });
}
