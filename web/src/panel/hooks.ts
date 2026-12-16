// Hooks del panel (TanStack Query). La sesión vive en una cookie httpOnly: la web solo pregunta /auth/me.

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { LoginBody, PanelBookingBody, RegisterBody } from "@contract";
import { ApiError } from "../api/client";
import { panelApi } from "../api/panel";

/** Los 4xx no se arreglan reintentando (401 = sin sesión, 404 = no es tu barbería). */
const retry = (failures: number, error: Error) => !(error instanceof ApiError && error.status < 500) && failures < 1;

export const isUnauthenticated = (error: unknown) => error instanceof ApiError && error.status === 401;

export function useMe() {
  return useQuery({ queryKey: ["me"], queryFn: panelApi.me, retry, staleTime: 60_000 });
}

export function useLogin() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (body: LoginBody) => panelApi.login(body), onSuccess: (me) => qc.setQueryData(["me"], me) });
}

export function useRegister() {
  const qc = useQueryClient();
  return useMutation({ mutationFn: (body: RegisterBody) => panelApi.register(body), onSuccess: (me) => qc.setQueryData(["me"], me) });
}

export function useLogout() {
  const qc = useQueryClient();
  // Al salir se borra TODO lo guardado en caché: el siguiente dueño en este navegador no ve nada del anterior.
  return useMutation({ mutationFn: panelApi.logout, onSuccess: () => qc.clear() });
}

export function useAgenda(slug: string, from: string, to: string) {
  return useQuery({
    queryKey: ["agenda", slug, from, to],
    queryFn: () => panelApi.agenda(slug, from, to),
    retry,
    refetchInterval: 60_000, // las reservas de WhatsApp y de la web llegan solas
  });
}

export function usePanelSlots(slug: string, q: { barberId?: string; serviceId?: string; date?: string }) {
  const ready = !!(q.barberId && q.serviceId && q.date);
  return useQuery({
    queryKey: ["panel-slots", slug, q.barberId, q.serviceId, q.date],
    queryFn: () => panelApi.slots(slug, q as { barberId: string; serviceId: string; date: string }),
    enabled: ready,
    retry,
  });
}

/** Crear, cancelar o "no vino": al terminar se vuelve a pedir la agenda (y los horarios libres). */
export function useAgendaAction<T, R>(fn: (arg: T) => Promise<R>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["agenda"] });
      void qc.invalidateQueries({ queryKey: ["panel-slots"] });
    },
  });
}

export const useCreateAppointment = (slug: string) => useAgendaAction((body: PanelBookingBody) => panelApi.create(slug, body));
export const useCancelAppointment = (slug: string) => useAgendaAction((id: string) => panelApi.cancel(slug, id));
export const useNoShow = (slug: string) => useAgendaAction((id: string) => panelApi.noShow(slug, id));
