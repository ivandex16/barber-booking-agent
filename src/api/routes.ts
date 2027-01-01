// Endpoints HTTP. Cada ruta hace siempre lo mismo:
// 1) valida la entrada con el MISMO esquema Zod que usa el agente,
// 2) llama a booking.service.ts,
// 3) traduce el resultado a HTTP (status + JSON).
// Ninguna regla de negocio vive aquí.

import { Router, type Request, type Response } from "express";
import { z } from "zod";
import { ofertasPorHora } from "./promotions.service";
import { type AppointmentView, listarHorarios } from "./booking.service";
import { ratingLink, type OnCharged } from "./ratings.service";
import { RatingBody, ClientAppointmentParams, ClientMoveBody, SessionBookingBody, SessionParams } from "./contract";
import { cancelarCitaCliente, moverCitaCliente, verCitasDelCliente, type ClientChangedEvent } from "./client-links.service";
import { pool } from "./db";
import { catalogo } from "./catalog.service";
import { perfilPublico } from "./profile.service";
import { httpStatusFor } from "./http-errors";
import { leerSesion, reservarConSesion, sessionShop, type SessionResult } from "./sessions.service";
import { findShopBySlug, getDefaultShop } from "./shops";
import { ListarHorariosArgs } from "./schemas";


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
  onCharged?: OnCharged;
  onClientChanged?: (event: ClientChangedEvent, shopId: string) => void | Promise<void>;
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

  // Rutas PÚBLICAS (sin sesión): solo lectura de lo que la web de reservas muestra a cualquiera.
  // Aceptan ?shop=<slug> (sin él, la barbería por defecto).
  //
  // Seguridad (SEC-01): aquí NO hay rutas para crear, listar por celular ni cancelar citas. Eran públicas y sin
  // autenticación (cualquiera podía cancelar la cita A001 o listar las citas de un celular). Reservar solo se
  // hace con el enlace de sesión (/sessions/:token/appointments) o desde el panel del dueño (/panel/api/...).
  // El agente de WhatsApp y el MCP llaman a booking.service directo, no por estas rutas.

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
    const result = await listarHorarios(shopId, args);
    if (!result.ok) return send(res, result);
    const offers = await ofertasPorHora(shopId, args, result.data.slots);
    send(res, { ok: true, data: offers.length ? { ...result.data, offers } : result.data });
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

  // Solo el enlace personal autoriza estas operaciones. No se acepta un celular en la petición.
  router.use(["/client-links", "/ratings"], (_req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });
  router.get("/ratings/:token", async (req, res) => {
    const params = parse(SessionParams, req.params, res);
    if (params) send(res, await ratingLink(params.token, req.query.shop?.toString()));
  });
  router.post("/ratings/:token", async (req, res) => {
    const params = parse(SessionParams, req.params, res);
    const body = params && parse(RatingBody, req.body, res);
    if (params && body) send(res, await ratingLink(params.token, req.query.shop?.toString(), body), 201);
  });

  router.get("/client-links/:token", async (req, res) => {
    const params = parse(SessionParams, req.params, res);
    if (params) send(res, await verCitasDelCliente(params.token));
  });

  function respondChange(res: Response, result: Awaited<ReturnType<typeof cancelarCitaCliente>>) {
    send(res, result);
    if (result.ok && options.onClientChanged) {
      void Promise.resolve().then(() => options.onClientChanged!(result.event, result.shopId))
        .catch(() => console.error("[api] onClientChanged falló."));
    }
  }
  router.post("/client-links/:token/appointments/:id/cancel", async (req, res) => {
    const params = parse(ClientAppointmentParams, req.params, res);
    if (params) respondChange(res, await cancelarCitaCliente(params.token, params.id));
  });
  router.post("/client-links/:token/appointments/:id/move", async (req, res) => {
    const params = parse(ClientAppointmentParams, req.params, res);
    if (!params) return;
    const body = parse(ClientMoveBody, req.body, res);
    if (body) respondChange(res, await moverCitaCliente(params.token, params.id, body.start));
  });

  return router;
}
