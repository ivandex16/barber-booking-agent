// Hooks del panel (TanStack Query). La sesión vive en una cookie httpOnly: la web solo pregunta /auth/me.

import { useEffect, useId, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  AcceptInvitationBody,
  NewInvitationBody,
  NotificationsResponse,
  ReadNotificationsBody,
  UpdateMemberBody,
  ChargeBody,
  ClientDetailResponse,
  ConnectWhatsAppBody,
  SetupBody,
  HoursRange,
  LoginBody,
  NewBarberBody,
  NewClientBody,
  NewServiceBody,
  PanelBookingBody,
  Promotion,
  PromotionBody,
  PromotionResultsQuery,
  RegisterBody,
  TimeOffBody,
  UpdateBarberBody,
  UpdateClientBody,
  UpdateServiceBody,
  UpdateShopProfileBody,
} from "@contract";
import { ApiError } from "../api/client";
import type { FeedbackMeta } from "../feedback";
import { clockLabelWithPeriod, minutesOf } from "../dates";
import { panelApi, type ImagePath } from "../api/panel";
import { isMfaRequired, isSessionExpired } from "./mfa";

/** Los 4xx no se arreglan reintentando (401 = sin sesión, 404 = no es tu barbería). */
const retry = (failures: number, error: Error) => !(error instanceof ApiError && error.status < 500) && failures < 1;

/**
 * Solo "no hay sesión" (401 UNAUTHENTICATED) manda al login. Otros 401 (código de verificación malo,
 * reto vencido, contraseña mala en el login) se muestran en su formulario y NO cierran la sesión.
 */
export const isUnauthenticated = (error: unknown) => isSessionExpired(error);

export function useMe() {
  return useQuery({ queryKey: ["me"], queryFn: panelApi.me, retry, staleTime: 60_000 });
}

/** Con verificación en dos pasos, el login devuelve un reto (sin sesión): ahí todavía no hay "me". */
export function useLogin() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: LoginBody) => panelApi.login(body),
    onSuccess: (res) => {
      if (!isMfaRequired(res)) qc.setQueryData(["me"], res);
    },
    gcTime: 0, // el reto no se queda en caché
  });
}

/** Segundo paso del login: el reto + el código de la app (o uno de recuperación). */
export function useMfaVerify() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { challenge: string; code: string }) => panelApi.mfaVerify(body),
    onSuccess: (me) => qc.setQueryData(["me"], me),
    gcTime: 0,
  });
}

// --- Verificación en dos pasos en Ajustes. Sin `meta`: los errores se muestran en el formulario
// (no en un toast) y el secreto o los códigos nunca pasan por el sistema de avisos.

export function useMfaStatus() {
  return useQuery({ queryKey: ["mfa"], queryFn: panelApi.mfaStatus, retry });
}

export function useMfaSetup() {
  return useMutation({ mutationFn: (password: string) => panelApi.mfaSetup(password), gcTime: 0 });
}

export function useMfaEnable() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (code: string) => panelApi.mfaEnable(code),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["mfa"] }),
    gcTime: 0,
  });
}

export function useMfaDisable() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: { password: string; code: string }) => panelApi.mfaDisable(body),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["mfa"] }),
    gcTime: 0,
  });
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

export function useNotifications(slug: string, ownerId: string | undefined, enabled: boolean, barberId?: string) {
  const qc = useQueryClient();
  const queryKey = ["notifications", slug, ownerId, barberId];
  const inbox = useQuery({
    queryKey, queryFn: () => panelApi.notifications(slug), enabled, retry,
    refetchInterval: 60_000, refetchOnWindowFocus: "always",
  });
  const read = useMutation({
    mutationFn: (body: ReadNotificationsBody) => panelApi.readNotifications(slug, body),
    scope: { id: queryKey.join(":") },
    meta: { error: "No pudimos marcar los avisos como leídos." },
    onSuccess: async ({ unread }, body) => {
      await qc.cancelQueries({ queryKey });
      const readAt = new Date().toISOString();
      qc.setQueryData<NotificationsResponse>(queryKey, (data) => data && ({
        unread,
        notifications: data.notifications.map((n) =>
          !n.readAt && ("all" in body || body.ids.includes(n.id)) ? { ...n, readAt } : n),
      }));
    },
  });
  return { inbox, read };
}

export function useRatingsSummary(slug: string, month: { desde: string; hasta: string }) {
  return useQuery({
    queryKey: ["ratings-summary", slug, month], queryFn: () => panelApi.ratingsSummary(slug, month),
    retry, refetchInterval: 60_000,
  });
}

export function useLatestRatings(slug: string) {
  return useQuery({
    queryKey: ["ratings", slug], queryFn: () => panelApi.ratings(slug), retry, refetchInterval: 60_000,
  });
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

export function useClientSearch(slug: string, q: string) {
  const [term, setTerm] = useState(q);
  useEffect(() => {
    const timer = setTimeout(() => setTerm(q), 300);
    return () => clearTimeout(timer);
  }, [q]);

  const query = useQuery({
    queryKey: ["clients", slug, term],
    queryFn: () => panelApi.searchClients(slug, term),
    // Mientras llega la respuesta, conservar solo resultados de esta barbería.
    placeholderData: (previous, last) => last?.queryKey[1] === slug ? previous : undefined,
    retry,
  });
  return { ...query, searching: term !== q || query.isFetching };
}

/** En la agenda solo sirve una coincidencia exacta, sin resultados de la búsqueda anterior. */
export function useClientByPhone(slug: string, phone: string) {
  const valid = /^3\d{9}$/.test(phone);
  const lookup = useQuery({
    queryKey: ["clients", slug, phone],
    queryFn: () => panelApi.searchClients(slug, phone),
    enabled: valid,
    select: (clients) => clients.find((client) => client.phone === phone) ?? null,
    retry: false,
    networkMode: "always", // Si se pierde la conexión, avisar en vez de dejar la búsqueda en pausa.
  });
  return {
    client: valid && lookup.isSuccess ? lookup.data : undefined,
    searching: valid && lookup.isPending,
    failed: valid && lookup.isError,
  };
}

export function useClient(slug: string, id: string) {
  return useQuery({ queryKey: ["client", slug, id], queryFn: () => panelApi.client(slug, id), retry });
}

function useClientAction<T>(slug: string, save: (body: T) => Promise<ClientDetailResponse>, success: string, id?: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: save,
    meta: { success },
    onSuccess: (client) => qc.setQueryData(["client", slug, client.id], client),
    onSettled: (client) => {
      void qc.invalidateQueries({ queryKey: ["clients"] });
      const clientId = client?.id ?? id;
      if (clientId) void qc.invalidateQueries({ queryKey: ["client", slug, clientId] });
    },
  });
}

export const useCreateClient = (slug: string) =>
  useClientAction(slug, (body: NewClientBody) => panelApi.createClient(slug, body), "Ficha creada");

export const useUpdateClient = (slug: string, id: string) =>
  useClientAction(slug, (body: UpdateClientBody) => panelApi.updateClient(slug, id, body), "Ficha actualizada", id);

/** Crear, cancelar o marcar "no vino" cambia la agenda, los horarios y las fichas. */
export function useAgendaAction<T, R>(fn: (arg: T) => Promise<R>, meta?: FeedbackMeta, chargeSlug?: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    meta,
    onSettled: () => {
      if (chargeSlug) {
        void qc.invalidateQueries({ queryKey: ["promotion-results", chargeSlug] });
        void qc.invalidateQueries({ queryKey: ["promotions", chargeSlug] });
      }
      void qc.invalidateQueries({ queryKey: ["panel-slots"] });
      void qc.invalidateQueries({ queryKey: ["client"] });
      void qc.invalidateQueries({ queryKey: ["clients"] });
      return qc.invalidateQueries({ queryKey: ["agenda"] });
    },
  });
}

// Cada acción dice qué avisar al terminar (feedback.ts muestra el aviso).
type Appt = { clientName: string; barberName: string; start: string };
const when = (a: Appt) => `${clockLabelWithPeriod(minutesOf(a.start))} con ${a.barberName}`;

export const useCreateAppointment = (slug: string) =>
  useAgendaAction((body: PanelBookingBody) => panelApi.create(slug, body), {
    success: (a) => ({ title: "Cita agendada", description: `${(a as Appt).clientName} · ${when(a as Appt)}` }),
    error: "No se pudo agendar la cita",
  });
export const useCancelAppointment = (slug: string) =>
  useAgendaAction((id: string) => panelApi.cancel(slug, id), {
    success: (a) => ({ title: "Cita cancelada", description: `La hora de ${(a as Appt).clientName} quedó libre.` }),
    error: "No se pudo cancelar la cita",
  });

export function useAppointmentPromotions(slug: string, id: string, enabled: boolean) {
  return useQuery({
    queryKey: ["appointment-promotions", slug, id],
    queryFn: () => panelApi.appointmentPromotions(slug, id),
    enabled, retry: false, gcTime: 0, networkMode: "always",
  });
}

export const useCharge = (slug: string, id: string) =>
  useAgendaAction((body: ChargeBody) => panelApi.charge(slug, id, body), {
    success: "Cobro registrado", error: "No se pudo cobrar la cita",
  }, slug);
export const useVoidCharge = (slug: string) =>
  useAgendaAction((id: string) => panelApi.voidCharge(slug, id), {
    success: "Cobro anulado", error: "No se pudo anular el cobro",
  }, slug);
export const useResolveReport = (slug: string, id: string) =>
  useAgendaAction((resolution: "confirmed" | "dismissed") => panelApi.resolveReport(slug, id, resolution), {
    success: "Aviso revisado", error: "No se pudo revisar el aviso",
  });

export const useNoShow = (slug: string) =>
  useAgendaAction((id: string) => panelApi.noShow(slug, id), {
    success: (a) => ({ title: "Marcada como «No vino»", description: (a as Appt).clientName }),
    error: "No se pudo marcar la cita",
  });

// --- Barberos (fase 4) -----------------------------------------------------------------

export function useBarbers(slug: string, enabled = true) {
  return useQuery({ queryKey: ["barbers", slug], enabled, queryFn: () => panelApi.barbers(slug), retry });
}

/** Cambiar un barbero también cambia la agenda y las horas libres: se vuelven a pedir las tres cosas. */
function useBarberAction<T, R>(fn: (arg: T) => Promise<R>, meta?: FeedbackMeta) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    meta,
    onSettled: () => {
      void qc.invalidateQueries({ queryKey: ["barbers"] });
      void qc.invalidateQueries({ queryKey: ["services"] });
      void qc.invalidateQueries({ queryKey: ["agenda"] });
      void qc.invalidateQueries({ queryKey: ["panel-slots"] });
    },
  });
}

type Named = { name: string };
type WithConflicts = { conflicts: unknown[] };
/** "Horario guardado" o, si quedaron citas por fuera, un aviso amarillo que lo dice. */
const withConflicts = (title: string, what: string) => (data: unknown) => {
  const n = (data as WithConflicts).conflicts.length;
  return n
    ? { tone: "warning" as const, title: `${title}, con ${n} ${n === 1 ? "cita" : "citas"} ${what}`, description: "No se cancelaron: avísale al cliente o muévela." }
    : { title };
};

export const useCreateBarber = (slug: string) =>
  useBarberAction((body: NewBarberBody) => panelApi.createBarber(slug, body), {
    success: (b) => ({ title: `${(b as Named).name} ya está en tu equipo`, description: "Ahora revisa su horario." }),
    error: "No se pudo agregar el barbero",
  });
/** El aviso depende de qué se cambió (datos, activo, servicios): cada pantalla pasa el suyo. */
export const useUpdateBarber = (slug: string, id: string, meta: FeedbackMeta = { success: "Cambios guardados", error: "No se pudieron guardar los cambios" }) =>
  useBarberAction((body: UpdateBarberBody) => panelApi.updateBarber(slug, id, body), meta);
export const useSetHours = (slug: string, id: string) =>
  useBarberAction((hours: HoursRange[]) => panelApi.setHours(slug, id, hours), {
    success: withConflicts("Horario guardado", "por fuera del horario"),
    error: "No se pudo guardar el horario",
  });
export const useDayOff = (slug: string, id: string) =>
  useBarberAction(async (remove: boolean) => remove
    ? { barber: await panelApi.undoDayOff(slug, id), conflicts: [] }
    : panelApi.markDayOff(slug, id));
export const useAddTimeOff = (slug: string, id: string) =>
  useBarberAction((body: TimeOffBody) => panelApi.addTimeOff(slug, id, body), {
    success: withConflicts("Ausencia agregada", "dentro de la ausencia"),
    error: "No se pudo agregar la ausencia",
  });
export const useRemoveTimeOff = (slug: string, id: string) =>
  useBarberAction((timeOffId: string) => panelApi.removeTimeOff(slug, id, timeOffId), {
    success: "Ausencia quitada",
    error: "No se pudo quitar la ausencia",
  });

// --- Servicios (fase 5a) ---------------------------------------------------------------

export function useServices(slug: string) {
  return useQuery({ queryKey: ["services", slug], queryFn: () => panelApi.services(slug), retry });
}

export const useCreateService = (slug: string) =>
  useBarberAction((body: NewServiceBody) => panelApi.createService(slug, body), {
    success: (s) => ({ title: "Servicio creado", description: `${(s as Named).name} ya se puede reservar.` }),
    error: "No se pudo crear el servicio",
  });
export const useUpdateService = (slug: string, id: string) =>
  useBarberAction((body: UpdateServiceBody) => panelApi.updateService(slug, id, body), {
    success: (s) => ({ title: "Servicio actualizado", description: (s as Named).name }),
    error: "No se pudo guardar el servicio",
  });

// --- Ajustes de la barbería (fase 5b) -----------------------------------------------------

export function useProfile(slug: string, enabled = true) {
  return useQuery({ queryKey: ["profile", slug], enabled, queryFn: () => panelApi.profile(slug), retry });
}

/** Al guardar, también cambia el nombre que muestra el panel (viene de /auth/me). */
export function useUpdateProfile(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: UpdateShopProfileBody) => panelApi.updateProfile(slug, body),
    meta: { success: { title: "Ajustes guardados", description: "Tus clientes ya ven los cambios." }, error: "No se pudieron guardar los ajustes" },
    onSuccess: (profile) => {
      qc.setQueryData(["profile", slug], profile);
      void qc.invalidateQueries({ queryKey: ["me"] });
    },
  });
}

// --- Fotos y logo (fase 5c) ----------------------------------------------------------------

/** Subir y quitar una imagen. what: "La foto", "La imagen", "El logo" (para los avisos). */
export function useImage(slug: string, path: ImagePath, what: string) {
  const qc = useQueryClient();
  const refresh = () => {
    for (const key of ["barbers", "services", "profile", "agenda", "me"]) void qc.invalidateQueries({ queryKey: [key] });
  };
  const upload = useMutation({
    mutationFn: (image: Blob) => panelApi.uploadImage(slug, path, image),
    meta: { success: `${what} quedó guardad${what.startsWith("El") ? "o" : "a"}`, error: `No se pudo subir ${what.toLowerCase()}` },
    onSettled: refresh,
  });
  const remove = useMutation({
    mutationFn: () => panelApi.removeImage(slug, path),
    meta: { success: `${what} se quitó`, error: `No se pudo quitar ${what.toLowerCase()}` },
    onSettled: refresh,
  });
  return { upload, remove };
}

// --- WhatsApp de la barbería (fase 6a) -------------------------------------------------------

export function useWhatsApp(slug: string) {
  return useQuery({ queryKey: ["whatsapp", slug], queryFn: () => panelApi.whatsapp(slug), retry });
}

export function useConnectWhatsApp(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: ConnectWhatsAppBody) => panelApi.connectWhatsApp(slug, body),
    meta: {
      success: (s) => ({ title: "WhatsApp conectado", description: (s as { displayPhone: string | null }).displayPhone ?? "Tus clientes ya pueden escribirte." }),
      error: "No se pudo conectar WhatsApp",
    },
    onSuccess: (status) => qc.setQueryData(["whatsapp", slug], status),
  });
}

export function useDisconnectWhatsApp(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => panelApi.disconnectWhatsApp(slug),
    meta: { success: "WhatsApp desconectado", error: "No se pudo desconectar WhatsApp" },
    onSuccess: (status) => qc.setQueryData(["whatsapp", slug], status),
  });
}

// --- Alta guiada (fase 7a) -----------------------------------------------------------------

/** Al terminar, /auth/me trae setupDone = true y el panel deja de mandar al asistente. */
export function useSetup(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: SetupBody) => panelApi.setup(slug, body),
    meta: { success: { title: "¡Tu barbería está lista!", description: "Ya puede recibir citas." }, error: "No se pudo crear tu barbería" },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["me"] }),
  });
}

export function useSkipSetup(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => panelApi.skipSetup(slug),
    meta: { error: "No se pudo continuar" },
    onSuccess: () => qc.invalidateQueries({ queryKey: ["me"] }),
  });
}

export function usePromotionResults(slug: string, range: PromotionResultsQuery, enabled: boolean) {
  return useQuery({
    queryKey: ["promotion-results", slug, range],
    queryFn: () => panelApi.promotionResults(slug, range),
    enabled, retry: false,
  });
}

export function usePromotions(slug: string) {
  return useQuery({ queryKey: ["promotions", slug], queryFn: () => panelApi.promotions(slug), retry });
}

export function useSavePromotion(slug: string, id?: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: PromotionBody) => id ? panelApi.updatePromotion(slug, id, body) : panelApi.createPromotion(slug, body),
    onSuccess: () => Promise.all([
      qc.invalidateQueries({ queryKey: ["promotions", slug] }),
      qc.invalidateQueries({ queryKey: ["client", slug] }),
    ]),
    meta: { success: "Promoción guardada", error: "No pudimos guardar la promoción" },
  });
}

export function useDeletePromotion(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => panelApi.deletePromotion(slug, id),
    onSettled: () => Promise.all([
      qc.invalidateQueries({ queryKey: ["promotions", slug] }),
      qc.invalidateQueries({ queryKey: ["promotion-results", slug] }),
      qc.invalidateQueries({ queryKey: ["client", slug] }),
      qc.invalidateQueries({ queryKey: ["appointment-promotions", slug] }),
    ]),
    meta: { success: "Promoción eliminada", error: "No pudimos eliminar la promoción" },
  });
}

export function useSetPromotionStatus(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: Pick<Promotion, "id" | "status">) => panelApi.setPromotionStatus(slug, id, status),
    onSuccess: () => Promise.all([
      qc.invalidateQueries({ queryKey: ["promotions", slug] }),
      qc.invalidateQueries({ queryKey: ["client", slug] }),
    ]),
    meta: {
      success: (data) => {
        const { name, status } = data as Promotion;
        if (status === "paused") return `Se pausó «${name}». Puedes reactivarla con el interruptor.`;
        if (status === "off") return `Se apagó «${name}». Quedó al final, en Apagadas.`;
        return `Se activó «${name}».`;
      },
      error: "No pudimos cambiar el estado",
    },
  });
}

export function useSetPromotionsEnabled(slug: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (enabled: boolean) => panelApi.setPromotionsEnabled(slug, enabled),
    onSuccess: () => Promise.all([
      qc.invalidateQueries({ queryKey: ["me"] }),
      qc.invalidateQueries({ queryKey: ["client", slug] }),
      qc.invalidateQueries({ queryKey: ["promotions", slug] }),
    ]),
    meta: {
      success: (data) => (data as { enabled: boolean }).enabled ? "Promociones encendidas" : "Promociones apagadas",
      error: "No pudimos cambiar el uso de promociones",
    },
  });
}

export function useTeam(slug: string) {
  return useQuery({ queryKey: ["team", slug], queryFn: () => panelApi.team(slug), retry });
}

export function useTeamActions(slug: string) {
  const qc = useQueryClient();
  const onSuccess = () => void qc.invalidateQueries({ queryKey: ["team", slug] });
  const invite = useMutation({ mutationFn: (body: NewInvitationBody) => panelApi.invite(slug, body), onSuccess, gcTime: 0 });
  const update = useMutation({
    mutationFn: ({ id, body }: { id: string; body: UpdateMemberBody }) => panelApi.updateMember(slug, id, body),
    onSuccess,
  });
  const remove = useMutation({ mutationFn: (id: string) => panelApi.removeMember(slug, id), onSuccess });
  const revoke = useMutation({ mutationFn: (id: string) => panelApi.revoke(slug, id), onSuccess });
  return { invite, update, remove, revoke };
}

// La página se monta con key={token}. No se incluye el enlace en las claves de caché.
export function useInvitation(token: string) {
  const qc = useQueryClient();
  const pageId = useId();
  const preview = useQuery({
    queryKey: ["invitation", pageId], queryFn: () => panelApi.invitation(token), retry,
    gcTime: 0, refetchOnWindowFocus: false, refetchOnReconnect: false,
  });
  const accept = useMutation({
    mutationFn: (body?: AcceptInvitationBody) => panelApi.accept(token, body),
    onSuccess: (res) => {
      if (!isMfaRequired(res)) qc.setQueryData(["me"], res);
    },
    gcTime: 0,
  });
  return { preview, accept };
}
