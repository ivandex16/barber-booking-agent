// API del panel del dueño: cuenta (/auth/*) y agenda (/panel/api/shops/:slug/*).
// Mismo cliente que la reserva: valida cada respuesta con el contrato compartido.

import {
  AgendaResponse,
  OwnerResponse,
  PanelAppointment,
  SlotsResponse,
  type LoginBody,
  type PanelBookingBody,
  type RegisterBody,
} from "@contract";
import { z } from "zod";
import { request } from "./client";

const Ok = z.object({ ok: z.literal(true), message: z.string() });
const post = (body?: unknown): RequestInit => ({ method: "POST", body: body === undefined ? undefined : JSON.stringify(body) });
const shop = (slug: string) => `/panel/api/shops/${encodeURIComponent(slug)}`;

export const panelApi = {
  me: () => request(OwnerResponse, "/auth/me"),
  login: (body: LoginBody) => request(OwnerResponse, "/auth/login", post(body)),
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
  noShow: (slug: string, id: string) => request(PanelAppointment, `${shop(slug)}/appointments/${encodeURIComponent(id)}/no-show`, post()),
};
