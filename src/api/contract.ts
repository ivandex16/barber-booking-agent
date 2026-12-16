// Contrato entre la API y la web de reservas (Fase 0 de PLAN-WHATSAPP.md).
//
// Es la forma EXACTA de lo que la web pide y recibe. Con esto fijado, los dos carriles avanzan en paralelo:
//   - Carril A (backend/WhatsApp) implementa estos endpoints.
//   - Carril B (web) importa estos tipos y simula las respuestas con MSW mientras A termina.
// Si alguien cambia una forma aquí, el typecheck falla en los dos lados.
//
// Los esquemas de ENTRADA se validan en las rutas. Los de SALIDA se usan en las pruebas
// (la respuesta real debe pasar .parse) y en la web (fixtures de MSW).

import { z } from "zod";
import { ReservarCitaArgs } from "./schemas";

// ---------------------------------------------------------------------------
// Errores: misma forma que ya devuelve routes.ts → { error, message? }
// ---------------------------------------------------------------------------

export const ApiError = z.object({
  error: z.string(), // "CONFLICT", "invalid_arguments", "SESSION_EXPIRED"...
  message: z.string().optional(),
});
export type ApiError = z.infer<typeof ApiError>;

/** Errores propios de las sesiones de reserva (además de los de booking.service). */
export const SESSION_ERRORS = {
  SESSION_NOT_FOUND: 404, // el token no existe
  SESSION_EXPIRED: 410, // pasaron más de 30 min
  SESSION_USED: 410, // ya se reservó con este enlace
} as const;
export type SessionErrorCode = keyof typeof SESSION_ERRORS;

// ---------------------------------------------------------------------------
// GET /catalog → barberos y servicios con datos visuales (solo para la web)
// /barbers no cambia: es lo que ve el agente y conviene que siga corto.
// ---------------------------------------------------------------------------

export const CatalogBarber = z.object({
  id: z.string(),
  name: z.string(),
  specialty: z.string().nullable(),
  photoUrl: z.string().nullable(),
  workDays: z.array(z.number().int().min(0).max(6)), // 0 = domingo ... 6 = sábado
});

export const CatalogService = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  imageUrl: z.string().nullable(),
  durationMin: z.number().int().positive(),
  priceCOP: z.number().int().nonnegative(),
});

export const CatalogResponse = z.object({
  businessHours: z.object({
    days: z.array(z.number().int().min(0).max(6)),
    open: z.string().regex(/^\d{2}:\d{2}$/), // "09:00"
    close: z.string().regex(/^\d{2}:\d{2}$/), // "19:00"
    slotStepMin: z.number().int().positive(),
  }),
  barbers: z.array(CatalogBarber),
  services: z.array(CatalogService),
});
export type CatalogBarber = z.infer<typeof CatalogBarber>;
export type CatalogService = z.infer<typeof CatalogService>;
export type CatalogResponse = z.infer<typeof CatalogResponse>;

// ---------------------------------------------------------------------------
// GET /slots?barberId&serviceId&date → ya existe; aquí solo se documenta su respuesta.
// ---------------------------------------------------------------------------

/** Instante con offset de Bogotá, como lo devuelve formatBogota: 2026-12-15T10:30:00-05:00 */
const BogotaDateTime = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00-05:00$/);

export const SlotsResponse = z.object({
  date: z.iso.date(),
  barber: z.string(), // nombre, no id
  service: z.string(),
  slots: z.array(BogotaDateTime),
});
export type SlotsResponse = z.infer<typeof SlotsResponse>;

// ---------------------------------------------------------------------------
// Sesiones de reserva (carril A, tarea A1)
// ---------------------------------------------------------------------------

/** 32 bytes aleatorios en base64url = 43 caracteres. */
export const SessionToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export const SessionParams = z.object({ token: SessionToken });

/** GET /sessions/:token → 200 | 404 SESSION_NOT_FOUND | 410 SESSION_EXPIRED / SESSION_USED */
export const SessionResponse = z.object({
  clientName: z.string().nullable(), // nombre del perfil de WhatsApp; puede no venir
  expiresAt: z.iso.datetime({ offset: true }),
});
export type SessionResponse = z.infer<typeof SessionResponse>;

/**
 * POST /sessions/:token/appointments → 201 AppointmentResponse
 *   400 invalid_arguments · 404/410 sesión · 409 CONFLICT · 422 OUTSIDE_HOURS / IN_PAST
 * Sin clientPhone ni clientName: salen de la sesión, nunca de la web.
 */
export const SessionBookingBody = ReservarCitaArgs.pick({
  barberId: true,
  serviceId: true,
  start: true,
});
export type SessionBookingBody = z.infer<typeof SessionBookingBody>;

/** Igual a AppointmentView de booking.service.ts. */
export const AppointmentResponse = z.object({
  id: z.string().regex(/^A\d+$/),
  barber: z.string(),
  service: z.string(),
  priceCOP: z.number().int(),
  clientName: z.string(),
  clientPhone: z.string(),
  start: BogotaDateTime,
  end: BogotaDateTime,
  status: z.enum(["booked", "cancelled", "no_show"]),
});
export type AppointmentResponse = z.infer<typeof AppointmentResponse>;

// ---------------------------------------------------------------------------
// Panel del dueño (fase 2 de PLAN-SAAS.md): cuentas y sesión.
// La sesión va en una cookie httpOnly: la web nunca ve ni guarda el token.
// ---------------------------------------------------------------------------

const Password = z.string().min(10, "La contraseña debe tener al menos 10 caracteres.").max(200);

/** POST /auth/register → 201 OwnerResponse (y la cookie de sesión) · 400 · 409 EMAIL_TAKEN */
export const RegisterBody = z.object({
  name: z.string().trim().min(2).max(80),
  email: z.email().max(254),
  password: Password,
  shopName: z.string().trim().min(2).max(80),
});
export type RegisterBody = z.infer<typeof RegisterBody>;

/** POST /auth/login → 200 OwnerResponse · 401 INVALID_CREDENTIALS · 429 TOO_MANY_ATTEMPTS (con Retry-After) */
export const LoginBody = z.object({
  email: z.string().trim().min(3).max(254),
  password: z.string().min(1).max(200),
});
export type LoginBody = z.infer<typeof LoginBody>;

/** POST /auth/password/forgot → 200 siempre (no revela si el correo tiene cuenta) */
export const ForgotPasswordBody = z.object({ email: z.string().trim().min(3).max(254) });

/** POST /auth/password/reset → 200 · 400 INVALID_RESET_TOKEN */
export const ResetPasswordBody = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  password: Password,
});
export type ResetPasswordBody = z.infer<typeof ResetPasswordBody>;

export const OwnerShopResponse = z.object({
  id: z.uuid(),
  slug: z.string(),
  name: z.string(),
  role: z.enum(["owner", "staff"]),
});

/** GET /auth/me → 200 · 401 UNAUTHENTICATED */
export const OwnerResponse = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  shops: z.array(OwnerShopResponse),
});
export type OwnerResponse = z.infer<typeof OwnerResponse>;

// ---------------------------------------------------------------------------
// Panel: agenda (fase 3 de PLAN-SAAS.md). Todas bajo /panel/api/shops/:slug (sesión de dueño).
// ---------------------------------------------------------------------------

export const AppointmentStatus = z.enum(["booked", "cancelled", "no_show"]);
export type AppointmentStatus = z.infer<typeof AppointmentStatus>;

/** Una cita en la agenda: con ids (para las acciones) además de los nombres. */
export const PanelAppointment = z.object({
  id: z.string().regex(/^A\d+$/),
  barberId: z.string(),
  barberName: z.string(),
  serviceId: z.string(),
  serviceName: z.string(),
  priceCOP: z.number().int(),
  clientName: z.string(),
  clientPhone: z.string(),
  start: BogotaDateTime,
  end: BogotaDateTime,
  status: AppointmentStatus,
});
export type PanelAppointment = z.infer<typeof PanelAppointment>;

/** GET …/agenda?from=YYYY-MM-DD&to=YYYY-MM-DD (ambos incluidos, máximo 31 días). */
export const AgendaQuery = z
  .object({ from: z.iso.date(), to: z.iso.date() })
  .refine((q) => q.to >= q.from, "to debe ser igual o posterior a from")
  .refine((q) => (Date.parse(q.to) - Date.parse(q.from)) / 86_400_000 <= 31, "Máximo 31 días");
export type AgendaQuery = z.infer<typeof AgendaQuery>;

export const AgendaResponse = z.object({
  from: z.iso.date(),
  to: z.iso.date(),
  businessHours: CatalogResponse.shape.businessHours,
  barbers: z.array(z.object({ id: z.string(), name: z.string(), workDays: z.array(z.number().int().min(0).max(6)) })),
  services: z.array(z.object({ id: z.string(), name: z.string(), durationMin: z.number().int().positive(), priceCOP: z.number().int() })),
  appointments: z.array(PanelAppointment),
});
export type AgendaResponse = z.infer<typeof AgendaResponse>;

/** POST …/appointments → 201 PanelAppointment. Cita creada por el dueño (cliente que llama o llega). */
export const PanelBookingBody = ReservarCitaArgs;
export type PanelBookingBody = z.infer<typeof PanelBookingBody>;
