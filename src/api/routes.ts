// Endpoints HTTP. Cada ruta hace siempre lo mismo:
// 1) valida la entrada con el MISMO esquema Zod que usa el agente,
// 2) llama a booking.service.ts,
// 3) traduce el resultado a HTTP (status + JSON).
// Ninguna regla de negocio vive aquí.

import { Router, type Request, type Response } from "express";
import { z } from "zod";
import {
  type AppointmentView,
  cancelarCita,
  listarBarberosYServicios,
  listarHorarios,
  misCitas,
  reservarCita,
} from "./booking.service";
import { SessionBookingBody, SessionParams } from "./contract";
import { pool } from "./db";
import { catalogo } from "./catalog.service";
import { perfilPublico } from "./profile.service";
import { httpStatusFor } from "./http-errors";
import { leerSesion, reservarConSesion, sessionShop, type SessionResult } from "./sessions.service";
import { findShopBySlug, getDefaultShop } from "./shops";
import {
  CancelarCitaArgs,
  ListarHorariosArgs,
  MisCitasArgs,
  ReservarCitaArgs,
} from "./schemas";


/** Valida con Zod. Si falla, responde 400 y devuelve null. */
function parse<T>(schema: z.ZodType<T>, input: unknown, res: Response): T | null {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_arguments", details: z.flattenError(parsed.error) });
    return null;
  }
  return parsed.data;
}

/** Envía el resultado del servicio: data con el status de éxito, o el error con su status HTTP. */
// SessionResult incluye los errores de booking.service y los de sesión (SESSION_EXPIRED...).
function send<T>(res: Response, result: SessionResult<T>, okStatus = 200): void {
  if (result.ok) {
    res.status(okStatus).json(result.data);
  } else {
    res.status(httpStatusFor(result.code)).json({ error: result.code, message: result.message });
  }
}

/**
 * La barbería de la petición: ?shop=<slug>, o la de por defecto (DEFAULT_SHOP_SLUG).
 * Si el slug no existe responde 404 y devuelve null. Las rutas de sesión no la usan: la sesión ya sabe su barbería.
 */
async function shopFor(req: Request, res: Response): Promise<string | null> {
  const slug = typeof req.query.shop === "string" ? req.query.shop : undefined;
  const shop = slug ? await findShopBySlug(slug) : await getDefaultShop();
  if (!shop) {
    res.status(404).json({ error: "SHOP_NOT_FOUND", message: `No existe la barbería '${slug}'.` });
    return null;
  }
  return shop.id;
}

export interface RouterOptions {
  /**
   * Se llama DESPUÉS de responder 201 a una reserva hecha con un enlace de WhatsApp (A5):
   * ahí se manda la confirmación al chat. Si falla, la reserva no se ve afectada.
   */
  onSessionBooked?: (appointment: AppointmentView, shopId: string) => void | Promise<void>;
}

export function createRouter(options: RouterOptions = {}): Router {
  const router = Router();

  // Para Docker y monitoreo: responde 200 solo si Postgres contesta.
  router.get("/health", async (_req, res) => {
    await pool.query("SELECT 1");
    res.json({ status: "ok" });
  });

  // Todas aceptan ?shop=<slug> (sin él, la barbería por defecto).
  router.get("/barbers", async (req, res) => {
    const shopId = await shopFor(req, res);
    if (!shopId) return;
    const result = await listarBarberosYServicios(shopId);
    res.json(result.data);
  });

  // Para la web de reservas: barberos y servicios con fotos y descripciones (contrato en contract.ts).
  router.get("/catalog", async (req, res) => {
    const shopId = await shopFor(req, res);
    if (!shopId) return;
    res.json(await catalogo(shopId));
  });

  // Perfil público de la barbería (fase 5b): nombre, dirección, contacto, horario y tema.
  router.get("/shop", async (req, res) => {
    const shopId = await shopFor(req, res);
    if (!shopId) return;
    res.json(await perfilPublico(shopId));
  });

  // GET /slots?barberId=carlos&serviceId=corte&date=2026-12-15
  router.get("/slots", async (req, res) => {
    const args = parse(ListarHorariosArgs, req.query, res);
    if (!args) return;
    const shopId = await shopFor(req, res);
    if (!shopId) return;
    send(res, await listarHorarios(shopId, args));
  });

  // POST /appointments  { barberId, serviceId, start, clientName, clientPhone }
  router.post("/appointments", async (req, res) => {
    const args = parse(ReservarCitaArgs, req.body, res);
    if (!args) return;
    const shopId = await shopFor(req, res);
    if (!shopId) return;
    send(res, await reservarCita(shopId, args), 201);
  });

  // GET /appointments?clientPhone=3001234567
  router.get("/appointments", async (req, res) => {
    const args = parse(MisCitasArgs, req.query, res);
    if (!args) return;
    const shopId = await shopFor(req, res);
    if (!shopId) return;
    send(res, await misCitas(shopId, args));
  });

  // POST /appointments/A001/cancel  (no es DELETE: la cita no se borra, queda como 'cancelled')
  router.post("/appointments/:appointmentId/cancel", async (req, res) => {
    const args = parse(CancelarCitaArgs, req.params, res);
    if (!args) return;
    const shopId = await shopFor(req, res);
    if (!shopId) return;
    send(res, await cancelarCita(shopId, args));
  });

  // ---------------------------------------------------------------------------
  // Sesiones de reserva: el enlace que manda el bot de WhatsApp (A1 de PLAN-WHATSAPP.md).
  // La web nunca envía el teléfono: sale de la sesión.
  // ---------------------------------------------------------------------------

  // GET /sessions/<token>  -> { clientName, expiresAt }
  router.get("/sessions/:token", async (req, res) => {
    const params = parse(SessionParams, req.params, res);
    if (!params) return;
    send(res, await leerSesion(params.token));
  });

  // POST /sessions/<token>/appointments  { barberId, serviceId, start }
  router.post("/sessions/:token/appointments", async (req, res) => {
    const params = parse(SessionParams, req.params, res);
    if (!params) return;
    const body = parse(SessionBookingBody, req.body, res);
    if (!body) return;
    const result = await reservarConSesion(params.token, body);
    send(res, result, 201);
    // La respuesta ya salió: la web no espera a WhatsApp. Un error aquí solo va al log.
    if (result.ok && options.onSessionBooked) {
      const appointment = result.data;
      // Fase 6a: la barbería del enlace decide desde qué número de WhatsApp se confirma.
      void sessionShop(params.token)
        .then((shopId) => shopId && options.onSessionBooked!(appointment, shopId))
        .catch((err) => console.error("[api] onSessionBooked falló:", err));
    }
  });

  return router;
}
