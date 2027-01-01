// API del panel del dueño: cuenta (/auth/*), agenda y barberos (/panel/api/shops/:slug/*).
// Mismo cliente que la reserva: valida cada respuesta con el contrato compartido.

import {
  AcceptInvitationResponse,
  type AcceptInvitationBody,
  InvitationResponse,
  RatingsResponse, RatingsSummaryResponse,
  NotificationsResponse, ReadNotificationsResponse, type ReadNotificationsBody,
  NewInvitationBody,
  NewInvitationResponse,
  TeamResponse,
  UpdateMemberBody,
  AgendaResponse, MyAppointmentsResponse, ReportResponse,
  AppointmentPromotions,
  type ChargeBody,
  ClientDetailResponse,
  ClientSearchResponse,
  ImageResponse,
  WhatsAppStatus,
  type ConnectWhatsAppBody,
  type SetupBody,
  OwnerResponse,
  MfaEnableResponse,
  MfaRequiredResponse,
  MfaSetupResponse,
  MfaStatusResponse,
  MfaDisableBody,
  MfaVerifyBody,
  PanelAppointment,
  PanelBarber,
  PanelService,
  Promotion,
  PromotionsEnabledBody,
  PromotionsResponse,
  PromotionResultsResponse,
  type PromotionResultsQuery,
  type PromotionBody,
  ShopProfileResponse,
  ScheduleChangeResponse,
  SlotsResponse,
  type HoursRange,
  type LoginBody,
  type NewBarberBody,
  type NewClientBody,
  type NewServiceBody,
  type PanelBookingBody,
  type RegisterBody,
  type TimeOffBody,
  type UpdateBarberBody,
  type UpdateClientBody,
  type UpdateServiceBody,
  type UpdateShopProfileBody,
} from "@contract";
import { z } from "zod";
import { request } from "./client";

const Ok = z.object({ ok: z.literal(true), message: z.string() });
const SetupDone = z.object({ setupDone: z.literal(true) });
const post = (body?: unknown): RequestInit => ({ method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });
const send = (method: "PUT" | "PATCH" | "DELETE", body?: unknown): RequestInit => ({
  method,
  body: body === undefined ? undefined : JSON.stringify(body),
});
const shop = (slug: string) => `/panel/api/shops/${encodeURIComponent(slug)}`;

const invitation = (token: string) => `/auth/invitations/${encodeURIComponent(token)}`;

export const panelApi = {
  team: (slug: string) => request(TeamResponse, `${shop(slug)}/team`),
  invite: (slug: string, body: NewInvitationBody) =>
    request(NewInvitationResponse, `${shop(slug)}/team/invitations`, post(NewInvitationBody.parse(body))),
  updateMember: (slug: string, id: string, body: UpdateMemberBody) =>
    request(z.undefined(), `${shop(slug)}/team/${encodeURIComponent(id)}`, send("PATCH", UpdateMemberBody.parse(body))),
  removeMember: (slug: string, id: string) =>
    request(z.undefined(), `${shop(slug)}/team/${encodeURIComponent(id)}`, send("DELETE")),
  revoke: (slug: string, id: string) =>
    request(z.undefined(), `${shop(slug)}/team/invitations/${encodeURIComponent(id)}`, send("DELETE")),
  invitation: (token: string) => request(InvitationResponse, invitation(token)),
  accept: (token: string, body?: AcceptInvitationBody) =>
    request(AcceptInvitationResponse, `${invitation(token)}/accept`, post(body)),


  me: () => request(OwnerResponse, "/auth/me"),
  // Con verificación en dos pasos, el login no abre sesión: devuelve un reto para /auth/mfa/verify.
  login: (body: LoginBody) => request(z.union([OwnerResponse, MfaRequiredResponse]), "/auth/login", post(body)),
  register: (body: RegisterBody) => request(OwnerResponse, "/auth/register", post(body)),
  logout: () => request(z.undefined(), "/auth/logout", post()),
  forgot: (email: string) => request(Ok, "/auth/password/forgot", post({ email })),
  reset: (token: string, password: string) => request(Ok, "/auth/password/reset", post({ token, password })),

  agenda: (slug: string, from: string, to: string) =>
    request(AgendaResponse, `${shop(slug)}/agenda?${new URLSearchParams({ from, to })}`),
  slots: (slug: string, q: { barberId: string; serviceId: string; date: string }) =>
    request(SlotsResponse, `${shop(slug)}/slots?${new URLSearchParams(q)}`),
  create: (slug: string, body: PanelBookingBody) => request(PanelAppointment, `${shop(slug)}/appointments`, post(body)),
  cancel: (slug: string, id: string) => request(PanelAppointment, `${shop(slug)}/appointments/${encodeURIComponent(id)}/cancel`, post()),
  appointmentPromotions: (slug: string, id: string) =>
    request(AppointmentPromotions, `${shop(slug)}/appointments/${encodeURIComponent(id)}/promotions`),
  charge: (slug: string, id: string, body: ChargeBody) =>
    request(PanelAppointment, `${shop(slug)}/appointments/${encodeURIComponent(id)}/charge`, post(body)),
  voidCharge: (slug: string, id: string) => request(PanelAppointment, `${shop(slug)}/appointments/${encodeURIComponent(id)}/charge`, send("DELETE")),
  myAppointments: (slug: string, date: string) => request(MyAppointmentsResponse, `${shop(slug)}/my/appointments?date=${date}`),
  report: (slug: string, id: string) => request(ReportResponse, `${shop(slug)}/my/appointments/${encodeURIComponent(id)}/no-show-report`, post()),
  resolveReport: (slug: string, id: string, resolution: "confirmed" | "dismissed") =>
    request(PanelAppointment, `${shop(slug)}/appointments/${encodeURIComponent(id)}/no-show-report/resolve`, post({ resolution })),
  noShow: (slug: string, id: string) => request(PanelAppointment, `${shop(slug)}/appointments/${encodeURIComponent(id)}/no-show`, post()),

  ratings: (slug: string) => request(RatingsResponse, `${shop(slug)}/ratings?limit=3`),
  ratingsSummary: (slug: string, month: { desde: string; hasta: string }) =>
    request(RatingsSummaryResponse, `${shop(slug)}/ratings/summary?${new URLSearchParams(month)}`),
  notifications: (slug: string) => request(NotificationsResponse, `${shop(slug)}/notifications`),
  readNotifications: (slug: string, body: ReadNotificationsBody) =>
    request(ReadNotificationsResponse, `${shop(slug)}/notifications/read`, post(body)),
  promotions: (slug: string) => request(PromotionsResponse, `${shop(slug)}/promotions`),
  promotionResults: (slug: string, range: PromotionResultsQuery) =>
    request(PromotionResultsResponse, `${shop(slug)}/promotions/results?${new URLSearchParams(range)}`),
  createPromotion: (slug: string, body: PromotionBody) => request(Promotion, `${shop(slug)}/promotions`, post(body)),
  updatePromotion: (slug: string, id: string, body: PromotionBody) =>
    request(Promotion, `${shop(slug)}/promotions/${encodeURIComponent(id)}`, send("PUT", body)),
  deletePromotion: (slug: string, id: string) =>
    request(z.undefined(), `${shop(slug)}/promotions/${encodeURIComponent(id)}`, send("DELETE")),
  setPromotionStatus: (slug: string, id: string, status: Promotion["status"]) =>
    request(Promotion, `${shop(slug)}/promotions/${encodeURIComponent(id)}/status`, send("PATCH", { status })),
  setPromotionsEnabled: (slug: string, enabled: boolean) =>
    request(PromotionsEnabledBody, `${shop(slug)}/promotions/enabled`, send("PUT", { enabled })),

  searchClients: (slug: string, q: string) => request(ClientSearchResponse, `${shop(slug)}/clients/search`, post({ q })),
  client: (slug: string, id: string) => request(ClientDetailResponse, `${shop(slug)}/clients/${encodeURIComponent(id)}`),
  createClient: (slug: string, body: NewClientBody) => request(ClientDetailResponse, `${shop(slug)}/clients`, post(body)),
  updateClient: (slug: string, id: string, body: UpdateClientBody) =>
    request(ClientDetailResponse, `${shop(slug)}/clients/${encodeURIComponent(id)}`, send("PATCH", body)),

  // Barberos (fase 4). Cambiar horario o agregar una ausencia devuelve las citas que quedan por fuera (conflicts).
  barbers: (slug: string) => request(z.array(PanelBarber), `${shop(slug)}/barbers`),
  createBarber: (slug: string, body: NewBarberBody) => request(PanelBarber, `${shop(slug)}/barbers`, post(body)),
  updateBarber: (slug: string, id: string, body: UpdateBarberBody) =>
    request(PanelBarber, `${shop(slug)}/barbers/${encodeURIComponent(id)}`, send("PATCH", body)),
  setHours: (slug: string, id: string, hours: HoursRange[]) =>
    request(ScheduleChangeResponse, `${shop(slug)}/barbers/${encodeURIComponent(id)}/hours`, send("PUT", { hours })),
  markDayOff: (slug: string, id: string) =>
    request(ScheduleChangeResponse, `${shop(slug)}/barbers/${encodeURIComponent(id)}/day-off`, post()),
  undoDayOff: (slug: string, id: string) =>
    request(PanelBarber, `${shop(slug)}/barbers/${encodeURIComponent(id)}/day-off`, send("DELETE")),
  addTimeOff: (slug: string, id: string, body: TimeOffBody) =>
    request(ScheduleChangeResponse, `${shop(slug)}/barbers/${encodeURIComponent(id)}/time-off`, post(body)),
  removeTimeOff: (slug: string, id: string, timeOffId: string) =>
    request(PanelBarber, `${shop(slug)}/barbers/${encodeURIComponent(id)}/time-off/${encodeURIComponent(timeOffId)}`, send("DELETE")),

  // Servicios (fase 5a).
  services: (slug: string) => request(z.array(PanelService), `${shop(slug)}/services`),
  createService: (slug: string, body: NewServiceBody) => request(PanelService, `${shop(slug)}/services`, post(body)),
  updateService: (slug: string, id: string, body: UpdateServiceBody) =>
    request(PanelService, `${shop(slug)}/services/${encodeURIComponent(id)}`, send("PATCH", body)),

  // Ajustes de la barbería (fase 5b).
  profile: (slug: string) => request(ShopProfileResponse, `${shop(slug)}/profile`),
  updateProfile: (slug: string, body: UpdateShopProfileBody) => request(ShopProfileResponse, `${shop(slug)}/profile`, send("PATCH", body)),

  // Fotos y logo (fase 5c): la imagen va cruda en el body (ya achicada en el navegador, panel/image.ts).
  uploadImage: (slug: string, path: ImagePath, image: Blob) =>
    request(ImageResponse, `${shop(slug)}${path}`, { method: "PUT", body: image, headers: { "Content-Type": image.type } }),
  removeImage: (slug: string, path: ImagePath) => request(ImageResponse, `${shop(slug)}${path}`, send("DELETE")),

  // WhatsApp de la barbería (fase 6a). El token va de ida, nunca de vuelta.
  whatsapp: (slug: string) => request(WhatsAppStatus, `${shop(slug)}/whatsapp`),
  connectWhatsApp: (slug: string, body: ConnectWhatsAppBody) => request(WhatsAppStatus, `${shop(slug)}/whatsapp`, send("PUT", body)),
  disconnectWhatsApp: (slug: string) => request(WhatsAppStatus, `${shop(slug)}/whatsapp`, send("DELETE")),

  // Verificación en dos pasos (SEC-03b). El secreto, el reto y los códigos solo viven en memoria.
  mfaVerify: (body: z.infer<typeof MfaVerifyBody>) => request(OwnerResponse, "/auth/mfa/verify", post(body)),
  mfaStatus: () => request(MfaStatusResponse, "/auth/mfa"),
  mfaSetup: (password: string) => request(MfaSetupResponse, "/auth/mfa/setup", post({ password })),
  mfaEnable: (code: string) => request(MfaEnableResponse, "/auth/mfa/enable", post({ code })),
  mfaDisable: (body: z.infer<typeof MfaDisableBody>) => request(z.undefined(), "/auth/mfa/disable", post(body)),

  // Alta guiada de una barbería nueva (fase 7a).
  setup: (slug: string, body: SetupBody) => request(SetupDone, `${shop(slug)}/setup`, post(body)),
  skipSetup: (slug: string) => request(SetupDone, `${shop(slug)}/setup/skip`, post()),
};

/** Dónde va cada imagen: foto de un barbero, imagen de un servicio o logo de la barbería. */
export type ImagePath = `/barbers/${string}/photo` | `/services/${string}/image` | "/profile/logo";
export const imagePath = {
  barber: (id: string): ImagePath => `/barbers/${encodeURIComponent(id)}/photo`,
  service: (id: string): ImagePath => `/services/${encodeURIComponent(id)}/image`,
  logo: "/profile/logo" as ImagePath,
};
