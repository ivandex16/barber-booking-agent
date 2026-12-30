// Cliente HTTP de la web. Todas las llamadas pasan por /api (Vite lo reenvía a la API en desarrollo).
// Cada respuesta se valida con el esquema del contrato: si la API cambia de forma, falla aquí
// con un error claro en vez de romper un componente más adelante.

import {
  AppointmentResponse,
  CatalogResponse,
  SessionResponse,
  SlotsResponse,
  type SessionBookingBody,
} from "@contract";
import type { z } from "zod";
import { parseRetryAfter } from "../panel/mfa";

export const API_BASE = "/api";

/** Error de la API con su código (CONFLICT, SESSION_EXPIRED...) para que la UI decida qué mostrar. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    /** 429: segundos que pide esperar la API (cabecera Retry-After). */
    readonly retryAfterSec?: number,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/**
 * Llama a la API y valida la respuesta con el esquema del contrato. La cookie de sesión del panel
 * viaja sola: la web y la API están en el mismo origen (/api), y fetch la manda por defecto.
 * Un 204 (sin cuerpo) devuelve undefined: usar con z.undefined().
 */
export async function request<S extends z.ZodType>(schema: S, path: string, init?: RequestInit): Promise<z.infer<S>> {
  const res = await fetch(`${API_BASE}${path}`, {
    // El enlace de invitación no debe viajar como Referer al consultar la sesión o entrar.
    ...(path.startsWith("/auth/") ? { referrerPolicy: "no-referrer" as const } : {}),
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
  });
  const body: unknown = res.status === 204 ? undefined : await res.json().catch(() => null);
  if (!res.ok) {
    const err = (body ?? {}) as { error?: string; message?: string };
    throw new ApiError(res.status, err.error ?? "UNKNOWN", err.message ?? `Error ${res.status}`, parseRetryAfter(res.headers.get("Retry-After")) ?? undefined);
  }
  return schema.parse(body);
}

export const api = {
  /** Catálogo de UNA barbería (fase 5b: la del enlace). */
  catalog: (shop: string) => request(CatalogResponse, `/catalog?${new URLSearchParams({ shop })}`),

  session: (token: string) => request(SessionResponse, `/sessions/${encodeURIComponent(token)}`),

  slots: (q: { shop: string; barberId: string; serviceId: string; date: string }) =>
    request(SlotsResponse, `/slots?${new URLSearchParams(q)}`),

  bookWithSession: (token: string, body: SessionBookingBody) =>
    request(AppointmentResponse, `/sessions/${encodeURIComponent(token)}/appointments`, {
      method: "POST",
      body: JSON.stringify(body),
    }),
};
