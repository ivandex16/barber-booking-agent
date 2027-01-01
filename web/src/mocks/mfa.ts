// Simulación de la cuenta y la verificación en dos pasos (SEC-03b), solo para `npm run dev` con VITE_USE_MOCKS=true.
// TODO es falso a propósito: correo @example.invalid, clave "SIMULADO…", códigos "FAKE-CODE-…".
// No entra al build de producción: main.tsx solo importa ./browser en desarrollo (import.meta.env.DEV).
//
// Cómo probar:
//   correo mfa@example.invalid (con verificación) o dueno@example.invalid (sin ella), contraseña: clave-de-prueba
//   código 123456 = válido · 000000 = inválido · 999999 = demasiados intentos (Retry-After 30 s)
//   cualquier código FAKE-CODE-AAAA … FAKE-CODE-AAAJ = de recuperación

import { delay, http, HttpResponse } from "msw";
import { ALL_PERMISSIONS, STAFF_CAP, STAFF_PERMISSIONS, type OwnerResponse, type TeamMember } from "@contract";
import { promotionSettings } from "./fixtures";

const FAKE_PASSWORD = "clave-de-prueba";
const FAKE_SECRET = "SIMULADOSIMULADOSIMULADOSIMULADO";
export const FAKE_CHALLENGE = "reto-simulado-no-es-real-000000000000000000".slice(0, 43);
const fakeCodes = () => "ABCDEFGHIJ".split("").map((c) => `FAKE-CODE-AAA${c}`);

let session: string | null = null;
const joined = new Map<string, TeamMember>();
// En Norte, sin-celular@example.invalid permite revisar el panel sin permiso de contacto.
export const hidePhone = (slug: unknown) => slug === "norte" && session === "sin-celular@example.invalid";
export const currentAccount = () => session;
export const mockOwner = (slug: unknown) => slug === "filo" && !!session && !joined.has(session);

function me(email: string) {
  const member = joined.get(email);
  const isBarber = email === "andres@example.invalid";
  const shops: OwnerResponse["shops"] = [
    { id: "00000000-0000-4000-8000-0000000000aa", slug: "filo", name: "Barbería de prueba", role: member?.role ?? "owner",
      barberId: member?.barberId ?? undefined, permissions: member?.permissions ?? ALL_PERMISSIONS, discountCapPct: member?.discountCapPct ?? null,
      setupDone: true, promotionsEnabled: promotionSettings.enabled },
    { id: "00000000-0000-4000-8000-0000000000bb", slug: "norte", name: "Barbería Norte", role: "staff",
      permissions: [...STAFF_PERMISSIONS.filter((p) => !hidePhone("norte") || p !== "clients.view_phone"), "charges.void" as const],
      discountCapPct: STAFF_CAP, setupDone: true, promotionsEnabled: promotionSettings.enabled },
    { id: "00000000-0000-4000-8000-0000000000cc", slug: "sur", name: "Barbería Sur", role: "barber",
      barberId: "andres", permissions: [], discountCapPct: null, setupDone: true, promotionsEnabled: false },
  ];
  return { id: member?.id ?? "00000000-0000-4000-8000-000000000001", name: member?.name ?? (isBarber ? "Andrés" : "Dueño de prueba"),
    email, shops: member ? shops.slice(0, 1) : isBarber ? [shops[2]!, shops[1]!] : shops };
}

export const mockShopAccess = (slug: unknown) => session ? me(session).shops.find((shop) => shop.slug === slug) : undefined;

export function joinTeam(member: TeamMember) {
  session = member.email;
  joined.set(session, member);
  return me(session);
}

const state = { enabled: false, setupPending: false, codesLeft: 0 };

const error = (status: number, code: string, message: string, headers?: Record<string, string>) =>
  HttpResponse.json({ error: code, message }, { status, headers });
const noSession = () => error(401, "UNAUTHENTICATED", "Inicia sesión para continuar.");

/** Un código de la app o de recuperación. Devuelve el error a responder, o null si pasó. */
function checkCode(raw: string) {
  const code = raw.replace(/\s/g, "").toUpperCase();
  if (code === "999999") return error(429, "TOO_MANY_ATTEMPTS", "Demasiados intentos.", { "Retry-After": "30" });
  if (code === "123456") return null;
  if (state.enabled && /^FAKE-CODE-AAA[A-J]$/.test(code) && state.codesLeft > 0) {
    state.codesLeft--;
    return null;
  }
  return error(401, "MFA_INVALID_CODE", "El código no es válido. Revisa la hora de tu celular e inténtalo de nuevo.");
}

export const mfaHandlers = [
  http.all(/\/api\/panel\/api\/shops\/[^/]+(?:\/.*)?$/, ({ request }) => {
    const [, slug, section] = new URL(request.url).pathname.match(/\/shops\/([^/]+)(?:\/([^/]+))?/) ?? [];
    const shop = mockShopAccess(slug);
    if (!shop && session) return error(404, "SHOP_NOT_FOUND", "No encontramos esa barbería.");
    if (section !== "notifications" && (shop?.role === "barber") !== (section === "my")) return error(403, "FORBIDDEN", "No tienes acceso a esta sección.");
  }),
  http.get("/api/panel/api/shops/:slug", ({ params }) => {
    if (!session) return noSession();
    const shop = me(session).shops.find((s) => s.slug === params.slug);
    return shop ? HttpResponse.json(shop) : error(404, "SHOP_NOT_FOUND", "No encontramos esa barbería.");
  }),
  http.get("/api/auth/me", async () => {
    await delay(150);
    return session ? HttpResponse.json(me(session)) : noSession();
  }),

  http.post("/api/auth/login", async ({ request }) => {
    await delay(400);
    const { email, password } = (await request.json()) as { email: string; password: string };
    if (password !== FAKE_PASSWORD) return error(401, "INVALID_CREDENTIALS", "Correo o contraseña incorrectos.");
    if (email === "mfa@example.invalid") {
      state.enabled = true;
      state.codesLeft ||= 10;
      return HttpResponse.json({ mfaRequired: true, challenge: FAKE_CHALLENGE });
    }
    session = email;
    return HttpResponse.json(me(email));
  }),

  http.post("/api/auth/mfa/verify", async ({ request }) => {
    await delay(300);
    const { challenge, code } = (await request.json()) as { challenge: string; code: string };
    if (challenge !== FAKE_CHALLENGE) return error(401, "MFA_CHALLENGE_EXPIRED", "Pasó demasiado tiempo. Vuelve a escribir tu correo y contraseña.");
    const bad = checkCode(code);
    if (bad) return bad;
    session = "mfa@example.invalid";
    return HttpResponse.json(me(session));
  }),

  http.get("/api/auth/mfa", async () => {
    await delay(200);
    if (!session) return noSession();
    return HttpResponse.json({ available: true, enabled: state.enabled, recoveryCodesLeft: state.enabled ? state.codesLeft : 0 });
  }),

  http.post("/api/auth/mfa/setup", async ({ request }) => {
    await delay(300);
    if (!session) return noSession();
    const { password } = (await request.json()) as { password: string };
    if (password !== FAKE_PASSWORD) return error(403, "WRONG_PASSWORD", "La contraseña no es correcta.");
    if (state.enabled) return error(409, "MFA_ALREADY_ENABLED", "La verificación en dos pasos ya está activada.");
    state.setupPending = true;
    return HttpResponse.json({
      secret: FAKE_SECRET,
      otpauthUrl: `otpauth://totp/Simulado:${encodeURIComponent(session)}?secret=${FAKE_SECRET}&issuer=Simulado`,
    });
  }),

  http.post("/api/auth/mfa/enable", async ({ request }) => {
    await delay(300);
    if (!session) return noSession();
    if (state.enabled) return error(409, "MFA_ALREADY_ENABLED", "La verificación en dos pasos ya está activada.");
    if (!state.setupPending) return error(409, "MFA_NOT_ENABLED", "Primero pide el código para tu app.");
    const { code } = (await request.json()) as { code: string };
    const bad = checkCode(code);
    if (bad) return bad;
    Object.assign(state, { enabled: true, setupPending: false, codesLeft: 10 });
    return HttpResponse.json({ recoveryCodes: fakeCodes() });
  }),

  http.post("/api/auth/mfa/disable", async ({ request }) => {
    await delay(300);
    if (!session) return noSession();
    const { password, code } = (await request.json()) as { password: string; code: string };
    if (password !== FAKE_PASSWORD) return error(403, "WRONG_PASSWORD", "La contraseña no es correcta.");
    if (!state.enabled) return error(409, "MFA_NOT_ENABLED", "La verificación en dos pasos no está activada.");
    const bad = checkCode(code);
    if (bad) return bad;
    Object.assign(state, { enabled: false, codesLeft: 0 });
    return new HttpResponse(null, { status: 204 });
  }),

  http.post("/api/auth/logout", () => {
    session = null;
    return new HttpResponse(null, { status: 204 });
  }),
];
