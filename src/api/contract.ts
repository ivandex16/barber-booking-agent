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
import { ALL_PERMISSIONS, INVITABLE, ROLE_KEYS, ROLES } from "./permissions";
export { ROLES, INVITABLE, type Role, ALL_PERMISSIONS, PERMISSIONS, STAFF_CAP, STAFF_PERMISSIONS, type Permission } from "./permissions";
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
  /** Servicios que hace (fase 5a): la web solo le ofrece esos. */
  serviceIds: z.array(z.string()),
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

const BookingOffer = z.object({ name: z.string(), discountCOP: z.int().positive(), totalCOP: z.int().nonnegative() });

export const SlotsResponse = z.object({
  date: z.iso.date(),
  barber: z.string(), // nombre, no id
  service: z.string(),
  slots: z.array(BogotaDateTime),
  offers: z.array(BookingOffer.extend({ start: BogotaDateTime })).optional(),
});
export type SlotsResponse = z.infer<typeof SlotsResponse>;

// ---------------------------------------------------------------------------
// Sesiones de reserva (carril A, tarea A1)
// ---------------------------------------------------------------------------

/** 32 bytes aleatorios en base64url = 43 caracteres. */
export const SessionToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

export const SessionParams = z.object({ token: SessionToken });

/** GET /sessions/:token → 200 | 404 SESSION_NOT_FOUND | 410 SESSION_EXPIRED / SESSION_USED */
// ---------------------------------------------------------------------------
// Perfil público de la barbería (fase 5b): GET /shop?shop=<slug> y dentro de la sesión.
// ---------------------------------------------------------------------------

export const ThemeId = z.enum(["vino", "bosque", "violeta", "rosa", "acero", "oro", "menta", "electrico", "clasico"]);
export type ThemeId = z.infer<typeof ThemeId>;

export const PhotoFrameId = z.enum(["arco", "tarjeta", "visor", "capsula", "diagonal", "contorno", "boleto"]);
export type PhotoFrameId = z.infer<typeof PhotoFrameId>;

export const PublicShop = z.object({
  slug: z.string(),
  name: z.string(),
  address: z.string().nullable(),
  mapsUrl: z.string().nullable(),
  phone: z.string().nullable(),
  whatsapp: z.string().nullable(),
  instagram: z.string().nullable(),
  tiktok: z.string().nullable(),
  about: z.string().nullable(),
  /** El horario en palabras: el que escribió el dueño o, si no, armado con los horarios de los barberos. */
  hoursText: z.string(),
  theme: ThemeId,
  photoFrame: PhotoFrameId,
  /** Logo subido desde Ajustes (fase 5c). */
  logoUrl: z.string().nullable(),
});
export type PublicShop = z.infer<typeof PublicShop>;

export const SessionResponse = z.object({
  clientName: z.string().nullable(), // nombre del perfil de WhatsApp; puede no venir
  expiresAt: z.iso.datetime({ offset: true }),
  /** La barbería del enlace (fase 5b): la web pide su catálogo y sus horas con este slug. */
  shop: PublicShop,
});
export type SessionResponse = z.infer<typeof SessionResponse>;

/**
 * POST /sessions/:token/appointments → 201 AppointmentResponse
 *   400 invalid_arguments · 404/410 sesión · 409 CONFLICT · 422 OUTSIDE_HOURS / IN_PAST
 * Sin clientPhone ni clientName: salen de la sesión, nunca de la web.
 */
const BookingSlot = ReservarCitaArgs.pick({
  barberId: true,
  serviceId: true,
  start: true,
});
export const SessionBookingBody = BookingSlot.extend({
  walkIn: z.never().optional(), priceCOP: z.never().optional(), promotionId: z.never().optional(),
  offer: z.never().optional(), discountCOP: z.never().optional(), totalCOP: z.never().optional(),
});
export type SessionBookingBody = z.infer<typeof SessionBookingBody>;

/** Igual a AppointmentView de booking.service.ts. */
export const AppointmentResponse = z.object({
  offer: BookingOffer.nullable(),
  id: z.string().regex(/^A\d+$/),
  barber: z.string(),
  barberPhotoUrl: z.string().nullable(),
  service: z.string(),
  priceCOP: z.number().int(),
  clientName: z.string(),
  clientPhone: z.string(),
  start: BogotaDateTime,
  end: BogotaDateTime,
  status: z.enum(["booked", "cancelled", "no_show"]),
});
export type AppointmentResponse = z.infer<typeof AppointmentResponse>;

// D1. El id de la cita es su código visible (A001). El teléfono nunca sale por estas rutas.
export const ClientAppointmentParams = SessionParams.extend({ id: AppointmentResponse.shape.id });
export const ClientMoveBody = BookingSlot.pick({ start: true }).strict();
export type ClientMoveBody = z.infer<typeof ClientMoveBody>;
export const ClientAppointment = AppointmentResponse.pick({
  id: true, barber: true, barberPhotoUrl: true, service: true, priceCOP: true, start: true, end: true,
}).extend({ code: z.string(), barberId: z.string(), serviceId: z.string(), canChange: z.boolean() });
export type ClientAppointment = z.infer<typeof ClientAppointment>;
export const ClientLinkResponse = z.object({
  shop: PublicShop.pick({ slug: true, name: true, address: true, theme: true }),
  clientName: z.string().nullable(),
  appointments: z.array(ClientAppointment),
});
export type ClientLinkResponse = z.infer<typeof ClientLinkResponse>;
export const ClientCancelResponse = z.object({ id: AppointmentResponse.shape.id, status: z.literal("cancelled") });
export type ClientCancelResponse = z.infer<typeof ClientCancelResponse>;
export const ClientMoveResponse = ClientAppointment.extend({ offer: BookingOffer.nullable() });
export type ClientMoveResponse = z.infer<typeof ClientMoveResponse>;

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

/** POST /auth/login → 200 OwnerResponse, o MfaRequiredResponse si la cuenta tiene verificación en dos pasos · 401 INVALID_CREDENTIALS · 429 TOO_MANY_ATTEMPTS (con Retry-After: 5 fallos del correo desde la misma IP, o 30 desde cualquiera) */
export const LoginBody = z.object({
  email: z.string().trim().min(3).max(254),
  password: z.string().min(1).max(200),
});
export type LoginBody = z.infer<typeof LoginBody>;

/** POST /auth/login con MFA activo: no hay cookie todavía; se cambia en /auth/mfa/verify (vale 5 minutos). */
export const MfaRequiredResponse = z.object({ mfaRequired: z.literal(true), challenge: z.string() });
export type MfaRequiredResponse = z.infer<typeof MfaRequiredResponse>;

/** Código de 6 dígitos de la app, o uno de recuperación ("ABCD-EFGH-JKLM"). */
const MfaCode = z.string().trim().min(6).max(20);

/** POST /auth/mfa/verify → 200 OwnerResponse (y la cookie) · 401 MFA_INVALID_CODE | MFA_CHALLENGE_EXPIRED · 429 */
export const MfaVerifyBody = z.object({ challenge: z.string().regex(/^[A-Za-z0-9_-]{43}$/), code: MfaCode });

/** GET /auth/mfa → 200 { available, enabled, recoveryCodesLeft } */
export const MfaStatusResponse = z.object({ available: z.boolean(), enabled: z.boolean(), recoveryCodesLeft: z.number().int() });
export type MfaStatusResponse = z.infer<typeof MfaStatusResponse>;

/** POST /auth/mfa/setup → 200 { secret, otpauthUrl } · 403 WRONG_PASSWORD · 409 MFA_ALREADY_ENABLED · 429 · 503 */
export const MfaSetupBody = z.object({ password: z.string().min(1).max(200) });
export const MfaSetupResponse = z.object({ secret: z.string(), otpauthUrl: z.string() });
export type MfaSetupResponse = z.infer<typeof MfaSetupResponse>;

/** POST /auth/mfa/enable → 200 { recoveryCodes } (se muestran una sola vez) · 401 MFA_INVALID_CODE · 409 · 429 */
export const MfaEnableBody = z.object({ code: MfaCode });
export const MfaEnableResponse = z.object({ recoveryCodes: z.array(z.string()) });
export type MfaEnableResponse = z.infer<typeof MfaEnableResponse>;

/** POST /auth/mfa/disable → 204 · 401 MFA_INVALID_CODE · 403 WRONG_PASSWORD · 409 MFA_NOT_ENABLED · 429 */
export const MfaDisableBody = z.object({ password: z.string().min(1).max(200), code: MfaCode });

/** POST /auth/password/forgot → 200 siempre (no revela si el correo tiene cuenta) */
export const ForgotPasswordBody = z.object({ email: z.string().trim().min(3).max(254) });

/** POST /auth/password/reset → 200 · 400 INVALID_RESET_TOKEN */
export const ResetPasswordBody = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/),
  password: Password,
});
export type ResetPasswordBody = z.infer<typeof ResetPasswordBody>;

const Permissions = z.array(z.enum(ALL_PERMISSIONS)).max(ALL_PERMISSIONS.length)
  .refine((keys) => new Set(keys).size === keys.length, "Hay permisos repetidos.");
const DiscountCap = z.int().min(0).max(100);

/** GET /panel/api/shops/:slug. El dueño recibe todas las claves y tope nulo. */
export const OwnerShopResponse = z.object({
  id: z.uuid(),
  slug: z.string(),
  name: z.string(),
  role: z.enum(ROLE_KEYS),
  barberId: z.string().optional(),
  permissions: Permissions,
  discountCapPct: DiscountCap.nullable(),
  /** false = barbería recién creada que aún no pasa por el alta guiada (fase 7a). */
  setupDone: z.boolean(),
  promotionsEnabled: z.boolean(),
});

/** GET /auth/me → 200 · 401 UNAUTHENTICATED */
export const OwnerResponse = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.string(),
  shops: z.array(OwnerShopResponse),
});
export type OwnerResponse = z.infer<typeof OwnerResponse>;

// R7.1 · /panel/api/shops/:slug/team (solo dueño). PATCH y DELETE devuelven 204.
export const TeamError = z.enum(["ALREADY_MEMBER", "INVITATION_INVALID", "ACCOUNT_EXISTS", "INVITATION_LIMIT", "BARBER_UNAVAILABLE", "FIXED_ROLE"]);
const InvitationIdentity = z.strictObject({
  name: RegisterBody.shape.name,
  email: z.string().trim().toLowerCase().pipe(RegisterBody.shape.email),
  role: z.enum(INVITABLE),
});
const Access = z.strictObject({ permissions: Permissions, discountCapPct: DiscountCap });
export const NewInvitationBody = InvitationIdentity.extend({
  ...Access.partial().shape,
  barberId: z.string().min(1).optional(),
}).refine(({ role, permissions, discountCapPct, barberId }) => {
  const config = ROLES[role];
  return config.needsBarber === (barberId !== undefined)
    && config.editable === (permissions !== undefined)
    && config.editable === (discountCapPct !== undefined);
});
export type NewInvitationBody = z.infer<typeof NewInvitationBody>;
/** PATCH …/team/:memberId · DELETE …/team/:memberId (403 sobre el dueño). */
export const UpdateMemberBody = Access.partial()
  .refine((body) => body.permissions !== undefined || body.discountCapPct !== undefined);
export type UpdateMemberBody = z.infer<typeof UpdateMemberBody>;
/** GET …/team · DELETE …/team/invitations/:id revoca una invitación. */
export const TeamMember = OwnerShopResponse.pick({ id: true, role: true, permissions: true, discountCapPct: true })
  .extend({ barberId: z.string().nullish(), barberName: z.string().nullish(), name: z.string(), email: z.string(), mfaEnabled: z.boolean() });
export type TeamMember = z.infer<typeof TeamMember>;
export const PendingInvitation = InvitationIdentity.extend({ barberId: z.string().nullish(), permissions: Permissions, discountCapPct: DiscountCap.nullable(), id: z.uuid(), expiresAt: z.iso.datetime() });
export type PendingInvitation = z.infer<typeof PendingInvitation>;
export const TeamResponse = z.object({ members: z.array(TeamMember), invitations: z.array(PendingInvitation) });
export type TeamResponse = z.infer<typeof TeamResponse>;
/** POST …/team/invitations → 201 · 409 ALREADY_MEMBER o INVITATION_LIMIT. Única respuesta con enlace. */
export const NewInvitationResponse = z.object({ invitation: PendingInvitation, url: z.url() });
/** GET /auth/invitations/:token → 200 · 404 INVITATION_INVALID */
export const InvitationResponse = InvitationIdentity.extend({ shopName: z.string() });
/** POST /auth/invitations/:token/accept · con sesión basta {} · 409 ACCOUNT_EXISTS o ALREADY_MEMBER */
export const AcceptInvitationBody = RegisterBody.pick({ name: true, password: true }).strict();
export type AcceptInvitationBody = z.infer<typeof AcceptInvitationBody>;
export const AcceptInvitationResponse = z.union([OwnerResponse, MfaRequiredResponse]);

// ---------------------------------------------------------------------------
// Panel: agenda bajo /panel/api/shops/:slug (sesión de miembro). Acciones según permissions.ts.
// ---------------------------------------------------------------------------

export const AppointmentStatus = z.enum(["booked", "cancelled", "no_show"]);
export type AppointmentStatus = z.infer<typeof AppointmentStatus>;

const Charge = z.object({ totalCOP: z.number().int().nonnegative(), chargedAt: BogotaDateTime });

const ManualDiscount = z.strictObject({
  kind: z.enum(["percent", "amount"]),
  value: z.int().positive(),
  // Contar caracteres como char_length de Postgres y excluir el carácter nulo que TEXT no admite.
  reason: z.string().trim().regex(/^[^\u0000\uD800-\uDFFF]{3,120}$/u, "El motivo debe tener entre 3 y 120 caracteres."),
}).refine((d) => d.kind !== "percent" || d.value <= 100, "El porcentaje no puede superar el 100 %.");

export const ChargeBody = z.strictObject({
  promotionId: z.uuid().toLowerCase().nullable().default(null),
  manualDiscount: ManualDiscount.optional(),
}).refine((b) => !b.promotionId || !b.manualDiscount, "Elige un solo descuento.").default({ promotionId: null });
export type ChargeBody = z.infer<typeof ChargeBody>;

export function discountCapError(price: number, discount: Pick<z.infer<typeof ManualDiscount>, "kind" | "value">, cap: number) {
  const exceeds = discount.kind === "percent" ? discount.value > cap : discount.value * 100 > cap * price;
  return exceeds ? `Tu descuento máximo es ${cap} %. Pídele al dueño que lo autorice.` : undefined;
}

export const DAY_OFF_REASON = "Faltó hoy";
export const VOID_OLD_MESSAGE = "Solo puedes anular cobros de hoy. Pídeselo al dueño.";
export const MANUAL_FORBIDDEN = "No tienes permiso para dar descuentos. Pídeselo al dueño.";

/** La API y MSW calculan el descuento con el precio guardado en la cita. */
export function manualDiscountCOP(priceCOP: number, discount: z.infer<typeof ManualDiscount>) {
  const amount = discount.kind === "percent" ? Math.floor(priceCOP * discount.value / 100) : discount.value;
  if (amount < 1) return { ok: false, message: "El descuento debe ser de al menos un peso." } as const;
  if (amount > priceCOP) return { ok: false, message: "El descuento no puede superar el precio de la cita." } as const;
  return { ok: true, amount } as const;
}

export const DISCOUNTS_OFF_MESSAGE = "Las promociones están apagadas. Cobra sin descuento o enciéndelas en Ajustes.";

export const MyAppointmentsQuery = z.strictObject({ date: z.iso.date() });
export const ResolveReportBody = z.strictObject({ resolution: z.enum(["confirmed", "dismissed"]) });
export const ReportResponse = z.object({ reportedAt: BogotaDateTime });
export const MyAppointment = z.strictObject({
  id: z.string(), start: BogotaDateTime, end: BogotaDateTime,
  clientName: z.string(), serviceName: z.string(),
  status: z.enum(["pending", "attended"]), report: ReportResponse.nullable(),
});
export type MyAppointment = z.infer<typeof MyAppointment>;
export const MyAppointmentsResponse = z.object({ appointments: z.array(MyAppointment) });

/** POST …/appointments/:id/charge (ChargeBody opcional) → 201 PanelAppointment. DELETE en la misma ruta → 200.
 * Sin descuento cobra el precio completo. 400 si mezcla promoción y descuento puntual. 403 FORBIDDEN si
 * falta permiso, DISCOUNT_CAP si supera el tope o VOID_OLD si anula fuera de hoy. 404 NOT_FOUND o NOT_CHARGED, 409 ALREADY_CHARGED,
 * ALREADY_CANCELLED, PROMOTION_UNAVAILABLE o DISCOUNTS_OFF, 422 NOT_STARTED o INVALID_DISCOUNT.
 * Cancelar y marcar «No vino» también devuelven 409 ALREADY_CHARGED si hay cobro. */
export const PanelAppointment = z.object({
  rating: z.int().min(1).max(5).optional(),
  noShowReport: ReportResponse.extend({ reportedBy: z.string() }).nullish(),
  offered: z.object({ summary: z.string(), discountCOP: z.int().positive() }).nullable(),
  charge: Charge.extend({
    usedOfferedPromotion: z.boolean().optional(),
    listPriceCOP: z.int().nonnegative(),
    discountCOP: z.int().nonnegative(),
    promotionSummary: z.string().nullable(),
    manualReason: z.string().nullable(),
  }).nullable(),
  clientId: z.uuid().nullable(),
  id: z.string().regex(/^A\d+$/),
  barberId: z.string(),
  barberName: z.string(),
  serviceId: z.string(),
  serviceName: z.string(),
  priceCOP: z.number().int(),
  clientName: z.string(),
  clientPhone: z.string().nullable(),
  start: BogotaDateTime,
  end: BogotaDateTime,
  status: AppointmentStatus,
});
export type PanelAppointment = z.infer<typeof PanelAppointment>;

// ---------------------------------------------------------------------------
// Clientes (R1). Solo para el panel de la barbería.
// ---------------------------------------------------------------------------

export const Birthday = z
  .object({ day: z.int().min(1).max(31), month: z.int().min(1).max(12) })
  // El año 2000 es bisiesto. El día cero del mes siguiente es el último del mes pedido.
  .refine(({ day, month }) => day <= new Date(Date.UTC(2000, month, 0)).getUTCDate(), "El día no existe en ese mes.");
export type Birthday = z.infer<typeof Birthday>;

export const ClientConsent = z.object({
  at: z.iso.datetime({ offset: true }),
  source: z.enum(["web", "whatsapp", "panel"]),
}).nullable();
export type ClientConsent = z.infer<typeof ClientConsent>;

/** Sin clients.view_phone el panel devuelve null, también en las citas de la ficha. */
const ClientBase = z.object({
  id: z.uuid(),
  name: z.string(),
  phone: ReservarCitaArgs.shape.clientPhone.nullable(),
  visits: z.int().nonnegative(),
});

export const ClientSearchResponse = z.array(ClientBase.extend({
  hasConsent: z.boolean(),
  lastVisit: z.object({ start: BogotaDateTime, barberName: z.string(), serviceName: z.string() }).nullable(),
}));
export type ClientSearchResponse = z.infer<typeof ClientSearchResponse>;

const ClientPromotionBase = z.object({ promotionId: z.uuid(), name: z.string(), summary: z.string() });
export const ClientPromotion = z.discriminatedUnion("kind", [
  ClientPromotionBase.extend({
    kind: z.literal("stamps"), stamps: z.int().positive(), needed: z.int().min(2), ready: z.boolean(),
    rewardSummary: z.string(), rewardOn: z.enum(["next", "completing"]),
    stampsExpiryMode: z.enum(["each", "card"]), expiresOn: z.iso.date().nullable(),
  }),
  ClientPromotionBase.extend({
    kind: z.literal("birthday"), rewardSummary: z.string(),
    celebration: z.iso.date(), from: z.iso.date(), to: z.iso.date(),
  }),
]);
export type ClientPromotion = z.infer<typeof ClientPromotion>;

export const ClientDetailResponse = ClientBase.extend({
  birthday: Birthday.nullable(),
  consent: ClientConsent,
  createdAt: z.iso.datetime({ offset: true }),
  upcoming: z.array(PanelAppointment),
  promotions: z.array(ClientPromotion),
  history: z.array(PanelAppointment).max(50),
});
export type ClientDetailResponse = z.infer<typeof ClientDetailResponse>;

export const ClientSearchBody = z.object({ q: z.string().trim().max(60).optional() });
export type ClientSearchBody = z.infer<typeof ClientSearchBody>;

const ClientName = z.string().trim().min(2).max(60);
export const NewClientBody = z.object({
  name: ClientName,
  phone: ReservarCitaArgs.shape.clientPhone,
  birthday: Birthday.optional(),
  consent: z.literal(true),
});
export type NewClientBody = z.infer<typeof NewClientBody>;

export const UpdateClientBody = z
  .object({
    name: ClientName.optional(),
    birthday: Birthday.nullable().optional(),
    consent: z.literal(true).optional(),
  })
  .refine((body) => Object.values(body).some((v) => v !== undefined), "Indica al menos un cambio.");
export type UpdateClientBody = z.infer<typeof UpdateClientBody>;

// ---------------------------------------------------------------------------
// Horarios y ausencias de los barberos (fase 4 de PLAN-SAAS.md)
// ---------------------------------------------------------------------------

const HHMM = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$|^24:00$/, "Hora en formato HH:MM");
const toMin = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/** Un tramo: el barbero atiende ese día de start a end ("09:00"–"12:00"). Múltiplos de 5 minutos. */
export const HoursRange = z
  .object({ weekday: z.number().int().min(0).max(6), start: HHMM, end: HHMM })
  .refine((h) => toMin(h.start) < toMin(h.end), "El tramo debe terminar después de empezar.")
  .refine((h) => toMin(h.start) % 5 === 0 && toMin(h.end) % 5 === 0, "Usa horas en múltiplos de 5 minutos.");
export type HoursRange = z.infer<typeof HoursRange>;

/** PUT …/barbers/:id/hours: el horario COMPLETO de la semana (reemplaza el anterior). Sin tramos que se pisen. */
export const HoursBody = z
  .object({ hours: z.array(HoursRange).max(42) })
  .refine((b) => {
    for (const d of [0, 1, 2, 3, 4, 5, 6]) {
      const del = b.hours.filter((h) => h.weekday === d).sort((x, y) => toMin(x.start) - toMin(y.start));
      for (let i = 1; i < del.length; i++) if (toMin(del[i]!.start) < toMin(del[i - 1]!.end)) return false;
    }
    return true;
  }, "Dos tramos del mismo día se pisan.");
export type HoursBody = z.infer<typeof HoursBody>;

export const TimeOffResponse = z.object({
  id: z.uuid(),
  barberId: z.string(),
  start: BogotaDateTime,
  end: BogotaDateTime,
  reason: z.string().nullable(),
});
export type TimeOffResponse = z.infer<typeof TimeOffResponse>;

/** POST …/barbers/:id/time-off: una ausencia (vacaciones, cita médica, "salgo temprano"). Máximo 90 días. */
export const TimeOffBody = z
  .object({
    start: z.iso.datetime({ offset: true }),
    end: z.iso.datetime({ offset: true }),
    reason: z.string().trim().max(120).optional(),
  })
  .refine((t) => Date.parse(t.end) > Date.parse(t.start), "La ausencia debe terminar después de empezar.")
  .refine((t) => Date.parse(t.end) - Date.parse(t.start) <= 90 * 86_400_000, "Máximo 90 días por ausencia.");
export type TimeOffBody = z.infer<typeof TimeOffBody>;

/** Barbero en el panel: todos sus datos, horario y próximas ausencias. */
export const PanelBarber = z.object({
  id: z.string(),
  name: z.string(),
  specialty: z.string().nullable(),
  /** Foto (fase 5c). */
  photoUrl: z.string().nullable(),
  active: z.boolean(),
  hours: z.array(HoursRange),
  timeOff: z.array(TimeOffResponse),
  /** Citas activas desde hoy: no se puede desactivar mientras tenga alguna. */
  upcomingAppointments: z.number().int().nonnegative(),
  /** Servicios activos que hace (fase 5a). */
  serviceIds: z.array(z.string()),
});
export type PanelBarber = z.infer<typeof PanelBarber>;

/** POST …/barbers: el id se genera del nombre (carlos, carlos-2...). Arranca con el horario por defecto. */
export const NewBarberBody = z.object({
  name: z.string().trim().min(2).max(60),
  specialty: z.string().trim().max(80).optional(),
});
export type NewBarberBody = z.infer<typeof NewBarberBody>;

/** PATCH …/barbers/:id */
export const UpdateBarberBody = z
  .object({
    name: z.string().trim().min(2).max(60).optional(),
    specialty: z.string().trim().max(80).nullable().optional(),
    active: z.boolean().optional(),
    /** Servicios que hace (reemplaza la lista). */
    serviceIds: z.array(z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(40)).max(100).optional(),
  })
  .refine((b) => Object.keys(b).length > 0, "Nada que cambiar.");
export type UpdateBarberBody = z.infer<typeof UpdateBarberBody>;

/** POST …/barbers/:id/day-off sin cuerpo → ScheduleChangeResponse (409 si ya existe).
 * DELETE en la misma ruta → PanelBarber (404 si no existe). Solo hoy en Bogotá. */
/** Respuesta al cambiar horario o agregar una ausencia: citas activas que quedan por fuera (para avisarles). */
export const ScheduleChangeResponse = z.object({
  barber: PanelBarber,
  conflicts: z.array(PanelAppointment),
});
export type ScheduleChangeResponse = z.infer<typeof ScheduleChangeResponse>;

// ---------------------------------------------------------------------------
// Servicios desde el panel (fase 5a de PLAN-SAAS.md)
// ---------------------------------------------------------------------------

const Slug = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(40);

export const PanelService = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  /** Imagen (fase 5c). */
  imageUrl: z.string().nullable(),
  durationMin: z.number().int().positive(),
  priceCOP: z.number().int().nonnegative(),
  active: z.boolean(),
  /** Barberos que lo hacen. */
  barberIds: z.array(z.string()),
  /** Si es un combo, los servicios que incluye ("Corte + barba" → corte, barba). Solo para avisos del panel. */
  includes: z.array(z.string()),
  /** Citas activas desde hoy con este servicio (se conservan aunque se desactive o cambie). */
  upcomingAppointments: z.number().int().nonnegative(),
});
export type PanelService = z.infer<typeof PanelService>;

export const SERVICE_CATALOG = [
  { key: "corte", name: "Corte", description: "Corte a máquina o tijera y peinado.", durationMin: 30 },
  { key: "barba", name: "Barba", description: "Recorte y perfilado de la barba.", durationMin: 20 },
  { key: "corte-barba", name: "Corte y barba", description: "Corte de pelo y arreglo de barba.", durationMin: 50 },
  { key: "corte-infantil", name: "Corte infantil", description: "Corte y peinado para niños y niñas.", durationMin: 30 },
  { key: "cejas", name: "Cejas", description: "Recorte y definición de las cejas.", durationMin: 10 },
  { key: "diseno", name: "Diseño o líneas", description: "Líneas o figuras a máquina sobre el corte.", durationMin: 15 },
  { key: "afeitado", name: "Afeitado clásico con toalla", description: "Toalla caliente y afeitado con navaja.", durationMin: 30 },
  { key: "tinte", name: "Tinte o mechas", description: "Color en todo el cabello o en mechones.", durationMin: 60 },
  { key: "limpieza-facial", name: "Limpieza facial", description: "Limpieza, exfoliación e hidratación del rostro.", durationMin: 40 },
  { key: "keratina", name: "Alisado o keratina", description: "Tratamiento para alisar el cabello y reducir el frizz.", durationMin: 90 },
  { key: "manicure", name: "Manicure", description: "Cuidado de uñas y cutículas con acabado natural.", durationMin: 30 },
  { key: "manicure-esmalte", name: "Manicure con esmalte", description: "Cuidado de uñas y cutículas con esmalte de color.", durationMin: 45 },
  { key: "pedicure", name: "Pedicure", description: "Corte y limado de uñas y cuidado de los pies.", durationMin: 45 },
] as const;

export const ServiceCatalogKey = z.enum(SERVICE_CATALOG.map((s) => s.key));
export type ServiceCatalogKey = z.infer<typeof ServiceCatalogKey>;

export function catalogImageUrl(key: ServiceCatalogKey): string {
  return `/img/services/${key}.webp`;
}

const ServiceFields = {
  name: z.string().trim().min(2, "El nombre debe tener al menos 2 letras.").max(60),
  description: z.string().trim().max(200, "La descripción tiene máximo 200 caracteres."),
  durationMin: z.number().int().min(5, "Mínimo 5 minutos.").max(480, "Máximo 8 horas.").multipleOf(5, "Usa múltiplos de 5 minutos."),
  priceCOP: z.number().int("El precio va en pesos, sin centavos.").min(0, "El precio no puede ser negativo.").max(10_000_000),
  barberIds: z.array(Slug).max(100),
  includes: z.array(Slug).max(20),
};

/** POST …/services: el id sale del nombre (corte, corte-2...). Sin barberIds, lo hacen todos los activos. */
export const NewServiceBody = z.object({
  catalogKey: ServiceCatalogKey.optional(),
  name: ServiceFields.name,
  description: ServiceFields.description.optional(),
  durationMin: ServiceFields.durationMin,
  priceCOP: ServiceFields.priceCOP,
  barberIds: ServiceFields.barberIds.optional(),
  includes: ServiceFields.includes.optional(),
});
export type NewServiceBody = z.infer<typeof NewServiceBody>;

/** PATCH …/services/:id. Cambiar duración o precio no toca las citas ya agendadas. */
export const UpdateServiceBody = z
  .object({
    name: ServiceFields.name.optional(),
    description: ServiceFields.description.nullable().optional(),
    durationMin: ServiceFields.durationMin.optional(),
    priceCOP: ServiceFields.priceCOP.optional(),
    active: z.boolean().optional(),
    barberIds: ServiceFields.barberIds.optional(),
    includes: ServiceFields.includes.optional(),
  })
  .refine((b) => Object.keys(b).length > 0, "Nada que cambiar.");
export type UpdateServiceBody = z.infer<typeof UpdateServiceBody>;

// ---------------------------------------------------------------------------
// Ajustes de la barbería desde el panel (fase 5b)
// ---------------------------------------------------------------------------

/** GET …/profile: lo público más el horario escrito tal cual (vacío = automático). */
const ClientChangeCutoff = z.int().min(0).max(2880);
export const ShopProfileResponse = PublicShop.extend({
  askRating: z.boolean().optional(),
  hoursNote: z.string().nullable(), clientChangeCutoffMin: ClientChangeCutoff,
});
export type ShopProfileResponse = z.infer<typeof ShopProfileResponse>;

/** Texto opcional: "" o solo espacios = borrar (null). */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v || null)
    .nullable();

/** PATCH …/profile: solo lo que cambia. Teléfonos en 10 dígitos; redes sin @ (se quita si viene). */
const ProfileFields = {
    askRating: z.boolean(),
    clientChangeCutoffMin: ClientChangeCutoff,
    name: z.string().trim().min(2, "El nombre debe tener al menos 2 letras.").max(60),
    address: optionalText(160),
    mapsUrl: optionalText(500).refine((v) => v === null || /^https:\/\/\S+$/.test(v), "El enlace del mapa debe empezar por https://"),
    phone: optionalText(10).refine((v) => v === null || /^(3\d{9}|60\d{8})$/.test(v), "El teléfono debe tener 10 dígitos (celular 3… o fijo 60…)."),
    whatsapp: optionalText(10).refine((v) => v === null || /^3\d{9}$/.test(v), "El WhatsApp debe ser un celular de 10 dígitos que empiece por 3."),
    instagram: optionalText(31)
      .transform((v) => v?.replace(/^@/, "") || null)
      .refine((v) => v === null || /^[A-Za-z0-9._]{1,30}$/.test(v), "Escribe solo el usuario de Instagram, sin espacios."),
    tiktok: optionalText(25)
      .transform((v) => v?.replace(/^@/, "") || null)
      .refine((v) => v === null || /^[A-Za-z0-9._]{2,24}$/.test(v), "Escribe solo el usuario de TikTok, sin espacios."),
    about: optionalText(280),
    hoursNote: optionalText(120),
    theme: ThemeId,
    photoFrame: PhotoFrameId,
};
export const UpdateShopProfileBody = z
  .object(ProfileFields)
  .partial()
  .refine((b) => Object.keys(b).length > 0, "Nada que cambiar.");
export type UpdateShopProfileBody = z.infer<typeof UpdateShopProfileBody>;

// ---------------------------------------------------------------------------
// Alta guiada de una barbería nueva (fase 7a): todo en un solo envío, todo o nada.
// ---------------------------------------------------------------------------

/** POST …/setup: lo mínimo para recibir citas. Los barberos hacen todos los servicios y tienen el mismo horario. */
export const SetupBody = z
  .object({
    profile: z.object({ address: ProfileFields.address, whatsapp: ProfileFields.whatsapp, theme: ThemeId }),
    barbers: z
      .array(z.object({ name: z.string().trim().min(2, "Cada barbero necesita un nombre de al menos 2 letras.").max(60), specialty: z.string().trim().max(80).optional() }))
      .min(1, "Agrega al menos un barbero.")
      .max(15, "Máximo 15 barberos (luego puedes agregar más desde el panel)."),
    services: z
      .array(NewServiceBody.pick({ catalogKey: true, name: true, durationMin: true, priceCOP: true }))
      .min(1, "Elige al menos un servicio.")
      .max(20),
    hours: z.object({
      days: z.array(z.number().int().min(0).max(6)).min(1, "Elige al menos un día de atención.").max(7),
      start: HHMM,
      end: HHMM,
    }),
  })
  .refine((b) => toMin(b.hours.start) < toMin(b.hours.end), { message: "La hora de cierre debe ser después de la de apertura.", path: ["hours", "end"] })
  .refine((b) => toMin(b.hours.start) % 5 === 0 && toMin(b.hours.end) % 5 === 0, { message: "Usa horas en múltiplos de 5 minutos.", path: ["hours"] });
export type SetupBody = z.infer<typeof SetupBody>;

// ---------------------------------------------------------------------------
// Fotos y logo (fase 5c): PUT con la imagen cruda en el body (Content-Type image/jpeg, png o webp)
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// WhatsApp de cada barbería (fase 6a). El token nunca vuelve al navegador.
// ---------------------------------------------------------------------------

export const WhatsAppStatus = z.object({
  connected: z.boolean(),
  /** "panel": lo pegó el dueño. "platform": el número de la demo, configurado en el servidor. */
  source: z.enum(["panel", "platform"]).nullable(),
  phoneNumberId: z.string().nullable(),
  displayPhone: z.string().nullable(),
  verifiedName: z.string().nullable(),
  updatedAt: BogotaDateTime.nullable(),
  /** false si el servidor no tiene la llave para cifrar tokens (WHATSAPP_TOKEN_KEY). */
  canConnect: z.boolean(),
});
export type WhatsAppStatus = z.infer<typeof WhatsAppStatus>;

/** PUT …/whatsapp: datos de Meta → WhatsApp → Configuración de la API. */
export const ConnectWhatsAppBody = z.object({
  phoneNumberId: z
    .string()
    .trim()
    .regex(/^\d{6,25}$/, "El Phone number ID son solo números (lo ves en Meta, en WhatsApp → Configuración de la API)."),
  token: z.string().trim().min(20, "El token parece incompleto: cópialo entero.").max(1000).regex(/^\S+$/, "El token no lleva espacios."),
});
export type ConnectWhatsAppBody = z.infer<typeof ConnectWhatsAppBody>;

/** Respuesta de subir o quitar una imagen: la URL nueva (null si se quitó). */
export const ImageResponse = z.object({ url: z.string().nullable() });
export type ImageResponse = z.infer<typeof ImageResponse>;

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
  barbers: z.array(
    z.object({
      id: z.string(),
      name: z.string(),
      active: z.boolean(),
      photoUrl: z.string().nullable(),
      workDays: z.array(z.number().int().min(0).max(6)),
      serviceIds: z.array(z.string()),
      hours: z.array(HoursRange),
    }),
  ),
  services: z.array(z.object({ id: z.string(), name: z.string(), durationMin: z.number().int().positive(), priceCOP: z.number().int() })),
  appointments: z.array(PanelAppointment),
  openReports: z.object({ count: z.int().positive(), firstDay: z.iso.date() }).optional(),
  /** Cobros del periodo por citas de fechas anteriores al rango. */
  earlierCharges: z.array(Charge).optional(),
  /** Ausencias de los barberos que tocan el rango (la agenda las muestra como bloques). */
  timeOff: z.array(TimeOffResponse),
});
export type AgendaResponse = z.infer<typeof AgendaResponse>;

export const WALK_IN_NAME = "Cliente de paso";

/** POST …/appointments → 201 PanelAppointment. Solo el panel permite agendar sin celular. */
export const PanelBookingBody = z.discriminatedUnion("walkIn", [
  ReservarCitaArgs.extend({ walkIn: z.literal(false).optional(), consent: z.literal(true).optional() }),
  BookingSlot.extend({ walkIn: z.literal(true), clientName: ClientName.optional() }).strict(),
]);
export type PanelBookingBody = z.infer<typeof PanelBookingBody>;

// ---------------------------------------------------------------------------
// Promociones (R2). POST y PUT reemplazan el formulario completo. null indica «sin restricción».
// GET …/promotions para todos. Cambios con promotions.manage, interruptor solo del dueño.
// POST …/promotions → 201 Promotion. PUT …/promotions/:id y PATCH …/:id/status → 200 Promotion.
// DELETE …/promotions/:id → 204 si nunca se usó, 409 si ya se usó.
// PUT …/promotions/enabled → { enabled }. 400 invalid_arguments o INVALID_INPUT, 403 FORBIDDEN,
// 404 NOT_FOUND (promoción inexistente o ajena), 409 CONFLICT (límite de promociones).
// ---------------------------------------------------------------------------

export const MAX_PROMOTIONS = 100;
export const PromotionStatus = z.enum(["active", "paused", "off"], "Elige un estado válido.");
export const PromotionStatusBody = z.object({ status: PromotionStatus });
export const PromotionsEnabledBody = z.object({ enabled: z.boolean() });
const ConditionKind = z.enum(["always", "visits", "birthday", "first_visit", "win_back", "advance"], "Elige cuándo aplica.");
const RewardKind = z.enum(["percent", "amount", "fixed_price", "free"], "Elige qué gana el cliente.");

export function promotionKind(conditionKind: z.infer<typeof ConditionKind>) {
  return conditionKind === "always" || conditionKind === "advance" ? "calendar" : "personal";
}

const promoInteger = z.int32("Escribe un número entero válido.");
const uses = promoInteger.min(1, "El máximo debe ser de al menos un uso.").nullable().default(null);
const minute = promoInteger.min(0, "Elige una hora válida.").max(1440, "Elige una hora válida.").nullable().default(null);
const promoDate = z.iso.date("Elige una fecha válida.").nullable().default(null);
const promotionIdList = (message: string) => z.array(
  z.custom<string>((id) => Slug.safeParse(id).success, "Elige una opción válida."),
  message,
).min(1, message)
  .transform((ids) => [...new Set(ids)].sort()).nullable().default(null);

export const PromotionBody = z.object({
  name: z.string("Escribe el nombre.").trim().min(2, "Usa al menos 2 caracteres.").max(60, "Usa máximo 60 caracteres."),
  conditionKind: ConditionKind,
  conditionValue: promoInteger.nullable().default(null),
  rewardKind: RewardKind,
  rewardValue: promoInteger.nullable().default(null),
  serviceIds: promotionIdList("Elige al menos un servicio."),
  barberIds: promotionIdList("Elige al menos un barbero."),
  validFrom: promoDate,
  validTo: promoDate,
  weekdays: z.array(promoInteger.min(0, "Elige un día válido.").max(6, "Elige un día válido."), "Elige días válidos.")
    .min(1, "Elige al menos un día.").transform((days) => [...new Set(days)].sort((a, b) => a - b)).nullable().default(null),
  startMin: minute,
  endMin: minute,
  maxUsesTotal: uses,
  maxUsesPerClient: uses,
  stampServiceIds: promotionIdList("Elige al menos un servicio que dé sello."),
  stampsExpireMonths: promoInteger.min(1, "Elige de 1 a 36 meses.").max(36, "Elige de 1 a 36 meses.").nullable().default(null),
  stampsRewardOn: z.enum(["next", "completing"], "Elige cuándo dar el premio.").default("next"),
  redeemVisitEarnsStamp: z.boolean("Elige si el canje suma un sello.").default(false),
  stampsExpiryMode: z.enum(["each", "card"], "Elige cómo vencen los sellos.").default("each"),
  walkInWithClientCap: z.enum(["allow", "deny"], "Elige si aplica a clientes de paso.").default("allow"),
  discountRounding: z.literal([1, 100, 1000], "Elige si redondear al peso, a $100 o a $1.000.").default(1),
}).superRefine((b, ctx) => {
  const error = (field: keyof typeof b, message: string) => ctx.addIssue({ code: "custom", path: [field], message });
  const n = b.conditionValue;
  switch (b.conditionKind) {
    case "visits":
      if (n === null || n < 2 || n > 50) error("conditionValue", "Elige entre 2 y 50 visitas.");
      break;
    case "birthday":
      if (n === null || n < 0 || n > 15) error("conditionValue", "Elige de 0 a 15 días antes y después del cumpleaños.");
      break;
    case "win_back":
      if (n === null || n < 15 || n > 365) error("conditionValue", "Elige entre 15 y 365 días sin venir.");
      break;
    case "advance":
      if (n === null || n < 1 || n > 720) error("conditionValue", "Elige entre 1 y 720 horas de anticipación.");
      break;
    default:
      if (n !== null) error("conditionValue", "Esta condición no necesita una cantidad.");
  }
  if (b.conditionKind !== "visits") {
    if (b.stampServiceIds !== null) error("stampServiceIds", "Solo las promociones por visitas suman sellos.");
    if (b.stampsExpireMonths !== null) error("stampsExpireMonths", "El vencimiento de sellos solo aplica a las visitas.");
    if (b.stampsRewardOn !== "next") error("stampsRewardOn", "Solo puedes elegir cuándo dar el premio por visitas.");
    if (b.redeemVisitEarnsStamp) error("redeemVisitEarnsStamp", "El canje solo puede sumar un sello en promociones por visitas.");
    if (b.stampsExpiryMode !== "each") error("stampsExpiryMode", "Solo las promociones por visitas tienen tarjeta de sellos.");
  } else if (b.stampsExpiryMode === "card" && b.stampsExpireMonths === null) {
    error("stampsExpiryMode", "Elige un plazo para que los sellos venzan juntos.");
  }
  if (b.walkInWithClientCap === "deny" && (promotionKind(b.conditionKind) !== "calendar" || b.maxUsesPerClient === null)) {
    error("walkInWithClientCap", "Solo puedes excluir clientes de paso en promociones de calendario con un máximo por cliente.");
  }
  if (b.discountRounding !== 1 && b.rewardKind !== "percent") {
    error("discountRounding", "Solo puedes redondear descuentos en porcentaje.");
  }
  const value = b.rewardValue;
  switch (b.rewardKind) {
    case "percent":
      if (value === null || value < 1 || value > 100) error("rewardValue", "Elige un porcentaje entre 1 y 100.");
      break;
    case "amount":
      if (value === null || value < 1) error("rewardValue", "El descuento debe ser mayor que cero pesos.");
      break;
    case "fixed_price":
      if (value === null || value < 0) error("rewardValue", "Escribe un precio de cero pesos o más.");
      if (!b.serviceIds) error("serviceIds", "Elige al menos un servicio para el precio fijo.");
      break;
    case "free":
      if (value !== null) error("rewardValue", "El servicio gratis no necesita un precio.");
      if (!b.serviceIds) error("serviceIds", "Elige al menos un servicio para ofrecerlo gratis.");
  }
  if (b.validFrom && b.validTo && b.validFrom > b.validTo) error("validTo", "La fecha final no puede ser anterior a la inicial.");
  if (b.startMin === null && b.endMin !== null) error("startMin", "Elige la hora de inicio.");
  if (b.startMin !== null && (b.endMin === null || b.startMin >= b.endMin)) {
    error("endMin", "Elige una hora final posterior a la inicial.");
  }
});
export type PromotionBody = z.infer<typeof PromotionBody>;

export function promotionDiscount(
  p: Pick<PromotionBody, "rewardKind" | "rewardValue" | "discountRounding">, price: number,
) {
  switch (p.rewardKind) {
    case "amount": return Math.min(price, p.rewardValue!);
    case "percent": {
      const exact = price * p.rewardValue! / 100;
      const step = p.discountRounding;
      return step === 1 ? Math.round(exact) : Math.floor(exact / step) * step;
    }
    case "fixed_price": return price - p.rewardValue!;
    case "free": return price;
  }
}

export const Promotion = PromotionBody.safeExtend({
  id: z.uuid(),
  status: PromotionStatus,
  used: z.boolean(),
  summary: z.string().min(1),
  kind: z.enum(["personal", "calendar"]),
  createdAt: z.iso.datetime({ offset: true }),
});
export type Promotion = z.infer<typeof Promotion>;
export const PromotionsResponse = z.object({ enabled: z.boolean(), promotions: z.array(Promotion) });
export type PromotionsResponse = z.infer<typeof PromotionsResponse>;

/** GET …/promotions/results (promotions.results). Ambos días incluidos, en Bogotá. Descuentos puntuales aparte en manual. */
export const PromotionResultsQuery = z
  .object({ from: z.iso.date(), to: z.iso.date() })
  .refine((q) => q.to >= q.from, "to debe ser igual o posterior a from")
  .refine((q) => (Date.parse(q.to) - Date.parse(q.from)) / 86_400_000 < 92, "Máximo 92 días");
export type PromotionResultsQuery = z.infer<typeof PromotionResultsQuery>;
export const PromotionResultsResponse = PromotionResultsQuery.safeExtend({
  manual: z.object({
    byPerson: z.array(z.object({ name: z.string(), uses: z.int().positive(), discountCOP: z.int().nonnegative() })).optional(),
    uses: z.int().nonnegative(),
    discountCOP: z.int().nonnegative(),
    totalCOP: z.int().nonnegative(),
  }),
  results: z.array(z.object({
    promotionId: z.uuid(),
    uses: z.number().int().positive(),
    discountCOP: z.number().int().nonnegative(),
    totalCOP: z.number().int().nonnegative(),
    newClients: z.number().int().nonnegative(),
  })),
});
export type PromotionResultsResponse = z.infer<typeof PromotionResultsResponse>;

/** GET …/appointments/:id/promotions → alternativas de mayor a menor descuento. */
export const AppointmentPromotions = z.array(z.object({
  promotionId: z.uuid(),
  name: z.string().min(1),
  kind: Promotion.shape.kind,
  reason: z.string().min(1),
  discountCOP: z.int().positive(),
  totalCOP: z.int().nonnegative(),
}));
export type AppointmentPromotions = z.infer<typeof AppointmentPromotions>;

const promoDays = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];
const promoList = new Intl.ListFormat("es-CO");
const promoMoney = new Intl.NumberFormat("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
const promoMonth = new Intl.DateTimeFormat("es-CO", { month: "long", timeZone: "UTC" });

export const formatPesos = (amount: number) => promoMoney.format(amount).replace(/\s/g, "");

export function promotionDays(days: number[]) {
  if (new Set(days).size === 7) return "todos los días";
  // Empezar tras un día libre para agrupar también los rangos que pasan por el domingo.
  const first = days.find((day) => !days.includes((day + 6) % 7)) ?? 0;
  const parts: string[] = [];
  for (let i = first; i < first + 7; i++) {
    if (!days.includes(i % 7)) continue;
    const start = i;
    while (i < first + 6 && days.includes((i + 1) % 7)) i++;
    const day = promoDays[start % 7];
    parts.push(i === start ? `los ${day}${start % 7 === 0 || start % 7 === 6 ? "s" : ""}` : `de ${day} a ${promoDays[i % 7]}`);
  }
  return promoList.format(parts);
}

export function promotionTime(minutes: number) {
  if (minutes === 720) return "12:00 m.";
  const h = Math.floor(minutes / 60);
  return `${h % 12 || 12}:${String(minutes % 60).padStart(2, "0")} ${h >= 12 && h < 24 ? "p. m." : "a. m."}`;
}

function promotionDates(from?: string | null, to?: string | null) {
  const date = (iso: string) => `${Number(iso.slice(8))} de ${promoMonth.format(new Date(iso))} de ${iso.slice(0, 4)}`;
  if (from && to) {
    if (from === to) return `el ${date(from)}`;
    const start = from.slice(0, 7) === to.slice(0, 7) ? Number(from.slice(8)) : date(from);
    return `del ${start} al ${date(to)}`;
  }
  return from ? `desde el ${date(from)}` : to ? `hasta el ${date(to)}` : "";
}

const promotionList = (ids: string[], labels: Record<string, string>) =>
  promoList.format(ids.map((id) => Object.hasOwn(labels, id) ? labels[id]! : id));

export function promotionRewardSummary(
  b: z.input<typeof PromotionBody>, serviceNames: Record<string, string>, short = true,
): string {
  const services = b.serviceIds ? promotionList(b.serviceIds, serviceNames) : "cualquier servicio";
  const pesos = formatPesos(b.rewardValue ?? 0);
  const scope = short && !b.serviceIds ? "" : ` en ${services}`;
  return {
    percent: `${b.rewardValue} % de descuento${scope}`,
    amount: `${pesos} de descuento${scope}`,
    fixed_price: `${services} a ${pesos}`,
    free: `${services} gratis`,
  }[b.rewardKind];
}

/** Misma frase en la vista previa y en la API. Los nombres se resuelven al leer la promoción. */
export function promotionSummary(
  b: z.input<typeof PromotionBody>,
  names: { services: Record<string, string>; barbers: Record<string, string> },
): string {
  const days = b.weekdays ? promotionDays(b.weekdays) : "";
  const n = b.conditionValue;
  const condition = {
    always: days,
    visits: `al completar ${n} visitas`,
    birthday: "en su cumpleaños" + (n ? ` (${n} ${n === 1 ? "día" : "días"} antes o después)` : ""),
    first_visit: "en su primera visita",
    win_back: `si no viene hace ${n} días`,
    advance: `si reserva con ${n} ${n === 1 ? "hora" : "horas"} de anticipación`,
  }[b.conditionKind];
  const reward = promotionRewardSummary(b, names.services, false);
  const parts = [condition, reward];
  if (b.barberIds) parts.push(`con ${promotionList(b.barberIds, names.barbers)}`);
  if (days && b.conditionKind !== "always") parts.push(days);
  if (b.startMin != null && b.endMin != null) parts.push(`de ${promotionTime(b.startMin)} a ${promotionTime(b.endMin)}`);
  parts.push(promotionDates(b.validFrom, b.validTo));
  if (b.stampsRewardOn === "completing") parts.push(`el premio llega en la ${n}.ª visita`);
  if (b.redeemVisitEarnsStamp) parts.push("el canje suma un sello a la tarjeta nueva");
  if (b.stampsExpiryMode === "card") parts.push("los sellos vencen todos juntos");
  if (b.walkInWithClientCap === "deny") parts.push("no aplica a clientes de paso");
  if (b.discountRounding && b.discountRounding !== 1) {
    parts.push(`descuento redondeado hacia abajo a ${formatPesos(b.discountRounding)}`);
  }
  const text = parts.filter(Boolean).join(", ");
  const times = (count: number) => `${count} ${count === 1 ? "vez" : "veces"}`;
  const limits = [];
  if (b.maxUsesTotal) limits.push(`${times(b.maxUsesTotal)} en total`);
  if (b.maxUsesPerClient) limits.push(`${times(b.maxUsesPerClient)} por cliente`);
  return text.charAt(0).toUpperCase() + text.slice(1) + (text.endsWith(".") ? "" : ".")
    + (limits.length ? ` Máximo ${promoList.format(limits)}.` : "");
}

// R8. El contador incluye también los no leídos que no caben en la lista.
export const NotificationKind = z.enum([
  "appointment.client_cancelled", "appointment.client_moved", "appointment.booked", "appointment.cancelled", "rating.low",
  "promotion.activated", "promotion.paused", "promotion.off", "promotion.updated", "promotion.deleted",
  "promotions.enabled", "promotions.disabled", "no_show.report", "charge.manual", "charge.void", "barber.day_off",
]);
export type NotificationKind = z.infer<typeof NotificationKind>;
export const ReadNotificationsBody = z.union([
  z.strictObject({ ids: z.array(z.uuid()).min(1).max(100) }),
  z.strictObject({ all: z.literal(true) }),
]);
export type ReadNotificationsBody = z.infer<typeof ReadNotificationsBody>;
export const ReadNotificationsResponse = z.object({ unread: z.int().nonnegative() });
export const NotificationsResponse = ReadNotificationsResponse.extend({
  notifications: z.array(z.object({
    id: z.uuid(), kind: NotificationKind, text: z.string().min(1),
    createdAt: z.iso.datetime(), readAt: z.iso.datetime().nullable(),
    appointmentId: z.string().optional(), appointmentDate: z.iso.date().optional(),
    promotionId: z.uuid().optional(), barberId: z.string().optional(),
  })).max(100),
});
export type NotificationsResponse = z.infer<typeof NotificationsResponse>;

// R5. El enlace es privado y nunca forma parte de las respuestas.
export const RatingBody = z.strictObject({
  stars: z.int().min(1).max(5),
  comment: z.string().trim().min(1).max(500).optional(),
});
export type RatingBody = z.infer<typeof RatingBody>;
export const RatingLinkResponse = z.object({
  shop: PublicShop.pick({ slug: true, name: true, theme: true }),
  barber: z.string(), service: z.string(), start: BogotaDateTime, rated: z.boolean(),
});
export type RatingLinkResponse = z.infer<typeof RatingLinkResponse>;
export const RatingCreatedResponse = z.object({ rated: z.literal(true) });
export const RatingsQuery = z.object({ limit: z.coerce.number().int().min(1).max(100).default(10) });
export const RatingsSummaryQuery = z.object({ desde: z.iso.date(), hasta: z.iso.date() })
  .refine(({ desde, hasta }) => desde <= hasta, "Revisa el intervalo de fechas.");
const RatingStats = z.object({ average: z.number().min(1).max(5).nullable(), count: z.int().nonnegative() });
export const RatingsSummaryResponse = RatingStats.extend({
  byBarber: z.array(RatingStats.extend({ barberId: z.string(), barberName: z.string() })),
});
export type RatingsSummaryResponse = z.infer<typeof RatingsSummaryResponse>;
export const RatingsResponse = z.object({
  ratings: z.array(z.object({
    appointmentId: z.string(), clientName: z.string(), barberId: z.string(), barberName: z.string(),
    serviceName: z.string(), stars: RatingBody.shape.stars, comment: z.string().nullable(), createdAt: z.iso.datetime(),
  })),
});
export type RatingsResponse = z.infer<typeof RatingsResponse>;
