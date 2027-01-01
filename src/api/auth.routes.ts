// Rutas de cuentas y del panel del dueño (fase 2 de PLAN-SAAS.md).
//
//   GET  /auth/invitations/:token          datos públicos de la invitación
//   POST /auth/invitations/:token/accept   une la cuenta y sigue el mismo flujo de sesión del login
//   POST /auth/register          crea dueño + barbería y abre sesión
//   POST /auth/login             abre sesión (límite de intentos); con MFA devuelve un reto en vez de sesión
//   POST /auth/mfa/verify        reto + código → sesión
//   GET  /auth/mfa               estado de la verificación en dos pasos
//   POST /auth/mfa/setup         empieza a activarla (pide la contraseña)
//   POST /auth/mfa/enable        la activa con el primer código; devuelve los códigos de recuperación
//   POST /auth/mfa/disable       la apaga (contraseña + código)
//   POST /auth/logout            cierra la sesión
//   GET  /auth/me                quién soy y qué barberías administro
//   POST /auth/password/forgot   manda el enlace para cambiar la contraseña
//   POST /auth/password/reset    cambia la contraseña con ese enlace
//   GET  /panel/api/shops/:slug  datos de una barbería MÍA (base de las rutas del panel)
//
// La sesión va en una cookie httpOnly. La barbería del panel sale de la sesión del dueño
// (shop_members), nunca de un dato que el navegador pueda inventar.

import { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import {
  createSession,
  deleteSession,
  login,
  ownerFromSession,
  register,
  requestPasswordReset,
  RESET_TTL_MIN,
  resetPassword,
  SESSION_DAYS,
  type AuthErrorCode,
  type AuthResult,
  type OwnerShop,
  type OwnerView,
} from "./auth.service";
import { acceptInvitation, previewInvitation } from "./team.service";
import { AcceptInvitationBody, ForgotPasswordBody, LoginBody, MfaDisableBody, MfaEnableBody, MfaSetupBody, MfaVerifyBody, RegisterBody, ResetPasswordBody } from "./contract";
import { isHttps, readCookie, serializeCookie } from "./cookies";
import { mailerFromEnv, type Mailer } from "./mailer";
import { audit } from "./audit";
import { createMfaChallenge, disableMfa, enableMfa, hasMfa, mfaStatus, startMfaSetup, verifyMfaChallenge } from "./mfa.service";

export const SESSION_COOKIE = "filo_panel";

export interface AuthRouterOptions {
  mailer?: Mailer;
  /** Dirección de la web (para el enlace de "olvidé mi contraseña"). */
  webUrl?: string;
}

const STATUS: Record<AuthErrorCode, number> = {
  EMAIL_TAKEN: 409,
  INVALID_CREDENTIALS: 401,
  TOO_MANY_ATTEMPTS: 429,
  INVALID_RESET_TOKEN: 400,
  // 403 y no 401: la sesión sigue siendo válida, lo que está mal es lo que acaba de escribir.
  WRONG_PASSWORD: 403,
  MFA_INVALID_CODE: 401,
  MFA_CHALLENGE_EXPIRED: 401,
  MFA_ALREADY_ENABLED: 409,
  MFA_NOT_ENABLED: 409,
  MFA_UNAVAILABLE: 503,
};

function parse<T>(schema: z.ZodType<T>, input: unknown, res: Response): T | null {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_arguments", details: z.flattenError(parsed.error) });
    return null;
  }
  return parsed.data;
}

function sendError(res: Response, result: Extract<AuthResult<unknown>, { ok: false }>) {
  if (result.retryAfterSec) res.setHeader("Retry-After", String(result.retryAfterSec));
  res.status(STATUS[result.code]).json({ error: result.code, message: result.message });
}

function setSessionCookie(req: Request, res: Response, token: string) {
  res.setHeader("Set-Cookie", serializeCookie(SESSION_COOKIE, token, { maxAgeSec: SESSION_DAYS * 86_400, secure: isHttps(req) }));
}

const sessionToken = (req: Request) => readCookie(req.headers.cookie, SESSION_COOKIE);

/** Middleware: exige una sesión válida y deja al dueño en res.locals.owner. 401 si no hay. */
export async function requireOwner(req: Request, res: Response, next: NextFunction) {
  const owner = await ownerFromSession(sessionToken(req));
  if (!owner) {
    res.status(401).json({ error: "UNAUTHENTICATED", message: "Inicia sesión para continuar." });
    return;
  }
  res.locals.owner = owner;
  next();
}

/**
 * Middleware (después de requireOwner): la barbería :slug debe ser del dueño. Deja res.locals.shop.
 * Si no es suya responde 404, igual que si no existiera: no revela qué barberías existen.
 */
export const requireShop = shopGuard(false);
export const requireBarber = shopGuard(true);

export const requireShopMember = shopGuard(null);

function shopGuard(barber: boolean | null) {
  return (req: Request, res: Response, next: NextFunction) => {
    const owner = res.locals.owner as OwnerView;
    const shop = owner.shops.find((s) => s.slug === req.params.slug);
    if (!shop) {
      res.status(404).json({ error: "SHOP_NOT_FOUND", message: "No encontramos esa barbería en tu cuenta." });
      return;
    }
    if (barber !== null && (shop.role === "barber") !== barber) {
      res.status(403).json({ error: "FORBIDDEN", message: "No tienes acceso a esta sección." });
      return;
    }
    res.locals.shop = shop;
    next();
  };
}

export function createAuthRouter(options: AuthRouterOptions = {}): Router {
  const router = Router();
  const mailer = options.mailer ?? mailerFromEnv();
  const webUrl = (options.webUrl ?? "http://localhost:5173").replace(/\/$/, "");

  router.post("/auth/register", async (req, res) => {
    const body = parse(RegisterBody, req.body, res);
    if (!body) return;
    const result = await register(body);
    if (!result.ok) return sendError(res, result);
    const { token } = await createSession(result.data.ownerId, req.headers["user-agent"]);
    setSessionCookie(req, res, token);
    await audit({ action: "account.register", ownerId: result.data.ownerId, shopId: result.data.shop.id, ip: req.ip });
    res.status(201).json(await ownerFromSession(token));
  });

  /** Abre la sesión y responde con el dueño. */
  async function openSession(req: Request, res: Response, ownerId: string) {
    const { token } = await createSession(ownerId, req.headers["user-agent"]);
    setSessionCookie(req, res, token);
    await audit({ action: "login", ownerId, ip: req.ip });
    res.json(await ownerFromSession(token));
  }

  router.post("/auth/login", async (req, res) => {
    const body = parse(LoginBody, req.body, res);
    if (!body) return;
    const result = await login(body.email, body.password, new Date(), req.ip);
    if (!result.ok) return sendError(res, result);
    await finishLogin(req, res, result.data.ownerId);
  });

  async function finishLogin(req: Request, res: Response, ownerId: string) {
    // Con verificación en dos pasos la contraseña sola no crea sesión.
    if (await hasMfa(ownerId)) {
      res.json({ mfaRequired: true, challenge: await createMfaChallenge(ownerId) });
      return;
    }
    await openSession(req, res, ownerId);
  }

  router.get("/auth/invitations/:token", async (req, res) => {
    res.set("Cache-Control", "no-store").json(await previewInvitation(req.params.token));
  });

  router.post("/auth/invitations/:token/accept", async (req, res) => {
    const owner = await ownerFromSession(sessionToken(req));
    if (!owner) await previewInvitation(req.params.token);
    const body = owner ? undefined : parse(AcceptInvitationBody, req.body, res);
    if (body === null) return;
    const { ownerId, shopId } = await acceptInvitation(req.params.token, owner, body);
    await audit({ action: "team.join", ownerId, shopId, target: ownerId, ip: req.ip });
    await finishLogin(req, res, ownerId);
  });

  router.post("/auth/mfa/verify", async (req, res) => {
    const body = parse(MfaVerifyBody, req.body, res);
    if (!body) return;
    const result = await verifyMfaChallenge(body.challenge, body.code, req.ip ?? "sin-ip");
    if (!result.ok) return sendError(res, result);
    await openSession(req, res, result.data.ownerId);
  });

  router.get("/auth/mfa", requireOwner, async (_req, res) => {
    res.json(await mfaStatus((res.locals.owner as OwnerView).id));
  });

  router.post("/auth/mfa/setup", requireOwner, async (req, res) => {
    const body = parse(MfaSetupBody, req.body, res);
    if (!body) return;
    const result = await startMfaSetup(res.locals.owner as OwnerView, body.password, req.ip ?? "sin-ip");
    if (!result.ok) return sendError(res, result);
    res.json(result.data);
  });

  router.post("/auth/mfa/enable", requireOwner, async (req, res) => {
    const body = parse(MfaEnableBody, req.body, res);
    if (!body) return;
    const result = await enableMfa((res.locals.owner as OwnerView).id, body.code, sessionToken(req)!, req.ip ?? "sin-ip");
    if (!result.ok) return sendError(res, result);
    await audit({ action: "mfa.enable", ownerId: (res.locals.owner as OwnerView).id, ip: req.ip });
    res.json(result.data);
  });

  router.post("/auth/mfa/disable", requireOwner, async (req, res) => {
    const body = parse(MfaDisableBody, req.body, res);
    if (!body) return;
    const result = await disableMfa((res.locals.owner as OwnerView).id, body.password, body.code, req.ip ?? "sin-ip");
    if (!result.ok) return sendError(res, result);
    await audit({ action: "mfa.disable", ownerId: (res.locals.owner as OwnerView).id, ip: req.ip });
    res.status(204).end();
  });

  router.post("/auth/logout", async (req, res) => {
    const token = sessionToken(req);
    if (token) await deleteSession(token);
    res.setHeader("Set-Cookie", serializeCookie(SESSION_COOKIE, "", { maxAgeSec: 0, secure: isHttps(req) }));
    res.status(204).end();
  });

  router.get("/auth/me", requireOwner, (_req, res) => {
    res.json(res.locals.owner);
  });

  router.post("/auth/password/forgot", async (req, res) => {
    const body = parse(ForgotPasswordBody, req.body, res);
    if (!body) return;
    const reset = await requestPasswordReset(body.email);
    if (reset) {
      const link = `${webUrl}/panel/restablecer?t=${reset.token}`;
      // Si el correo falla, el dueño igual ve la misma respuesta; el error queda en el log.
      await mailer
        .send({
          to: reset.email,
          subject: "Cambia tu contraseña",
          text: `Hola, ${reset.name}.\n\nPara cambiar tu contraseña abre este enlace (vence en ${RESET_TTL_MIN} minutos y sirve una sola vez):\n${link}\n\nSi no lo pediste, ignora este correo.`,
        })
        .catch((err) => console.error("[auth] no se pudo enviar el correo:", (err as Error).message));
    }
    // La misma respuesta exista o no la cuenta.
    res.json({ ok: true, message: "Si ese correo tiene cuenta, te enviamos un enlace para cambiar la contraseña." });
  });

  router.post("/auth/password/reset", async (req, res) => {
    const body = parse(ResetPasswordBody, req.body, res);
    if (!body) return;
    const result = await resetPassword(body.token, body.password);
    if (!result.ok) return sendError(res, result);
    await audit({ action: "password.reset", ownerId: result.data.ownerId, ip: req.ip });
    res.json({ ok: true, message: "Listo: ya puedes iniciar sesión con tu nueva contraseña." });
  });

  // Base de las rutas del panel: todo lo que cuelgue de /panel/api/shops/:slug ya trae dueño y barbería verificados.
  router.get("/panel/api/shops/:slug", requireOwner, requireShop, (_req, res) => {
    res.json(res.locals.shop as OwnerShop);
  });

  return router;
}
