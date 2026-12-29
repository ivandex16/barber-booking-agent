// Rutas del panel del dueño: agenda (fase 3 de PLAN-SAAS.md).
// Todas pasan por requireOwner (sesión) y requireShop (la barbería :slug es del dueño):
// el shopId sale de la sesión, nunca de un dato que mande el navegador. Debajo, RLS (withShop).
//
//   GET  /panel/api/shops/:slug/agenda?from&to             barberos, servicios, horario y citas
//   GET  /panel/api/shops/:slug/slots?barberId&serviceId&date   horas libres (para crear una cita)
//   POST /panel/api/shops/:slug/appointments                cita creada por el dueño
//   POST /panel/api/shops/:slug/appointments/:id/cancel     cancelar
//   POST /panel/api/shops/:slug/appointments/:id/charge     cobrar (dueño o empleado)
//   GET  /panel/api/shops/:slug/appointments/:id/promotions descuentos disponibles
//   DELETE /panel/api/shops/:slug/appointments/:id/charge   anular cobro (solo dueño)
//   POST /panel/api/shops/:slug/appointments/:id/no-show    "no vino"
//
// Clientes (R1, dueño y empleado):
//   POST  …/clients/search          buscar por nombre o celular
//   GET   …/clients/:clientId       ficha, próximas citas e historial
//   POST  …/clients                 crear con autorización
//   PATCH …/clients/:clientId       corregir nombre, cumpleaños o registrar autorización
//
// Promociones (R2, solo el dueño escribe):
//   GET   …/promotions             interruptor y lista (también empleado)
//   GET   …/promotions/results?from&to  usos, montos y clientes nuevos por promoción (solo dueño)
//   POST  …/promotions             crear (201)
//   PUT   …/promotions/enabled     encender o apagar el uso en la barbería
//   PUT   …/promotions/:id         reemplazar el formulario
//   PATCH …/promotions/:id/status  activar, pausar o apagar
//
// Barberos (fase 4, solo el rol owner):
//   GET    …/barbers                               todos, con horario, ausencias y citas por delante
//   POST   …/barbers                               nuevo (id generado del nombre)
//   PATCH  …/barbers/:barberId                     nombre, especialidad, activo
//   PUT    …/barbers/:barberId/hours               horario completo de la semana
//   POST   …/barbers/:barberId/time-off            nueva ausencia
//   DELETE …/barbers/:barberId/time-off/:timeOffId quitar una ausencia
//
// Servicios (fase 5a; ver lo pueden todos, cambiar solo el owner):
//   GET    …/services              todos, con quién los hace y citas por delante
//   POST   …/services              nuevo (id generado del nombre)
//   PATCH  …/services/:serviceId   nombre, descripción, duración, precio, activo, barberos
//
// Ajustes de la barbería (fase 5b; ver todos, cambiar solo el owner):
//   GET    …/profile               nombre, dirección, contacto, redes, horario en palabras, tema
//   PATCH  …/profile               solo lo que cambia
//
// Fotos y logo (fase 5c, solo el owner). Body: la imagen cruda (Content-Type image/jpeg, png o webp, ≤ 1 MB):
//   PUT|DELETE …/barbers/:barberId/photo
//   PUT|DELETE …/services/:serviceId/image
//   PUT|DELETE …/profile/logo
//
// WhatsApp de la barbería (fase 6a; ver todos, cambiar solo el owner). El token nunca se devuelve:
//   GET    …/whatsapp
//   PUT    …/whatsapp     { phoneNumberId, token } → se verifica con Meta y se guarda cifrado
//   DELETE …/whatsapp
//
// Alta guiada (fase 7a, solo el owner):
//   POST   …/setup        datos, barberos, servicios y horario en un envío (todo o nada)
//   POST   …/setup/skip   "lo configuro después"

import express, { Router, type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { requireOwner, requireShop } from "./auth.routes";
import type { OwnerShop, OwnerView } from "./auth.service";
import { audit } from "./audit";
import { actualizarBarbero, agregarAusencia, borrarAusencia, cambiarHorario, crearBarbero, listarBarberosPanel } from "./barbers.service";
import { agenda, anularCobro, cancelarDesdePanel, cobrarCita, listarHorarios, marcarNoVino, reservarDesdePanel, type Result } from "./booking.service";
import { actualizarCliente, buscarClientes, crearCliente, detalleCliente } from "./clients.service";
import { ClientSearchBody, NewClientBody, UpdateClientBody } from "./contract";
import { AgendaQuery, HoursBody, NewBarberBody, NewServiceBody, PanelBookingBody, WALK_IN_NAME, TimeOffBody, UpdateBarberBody, UpdateServiceBody } from "./contract";
import { ChargeBody, PromotionBody, PromotionResultsQuery, PromotionsEnabledBody, PromotionStatusBody } from "./contract";
import { cambiarEstadoPromocion, guardarPromocion, habilitarPromociones, listarPromociones, promocionesDeCita, resultadosPromociones } from "./promotions.service";
import { actualizarServicio, crearServicio, listarServiciosPanel } from "./services.service";
import { actualizarPerfil, perfilPanel } from "./profile.service";
import { quitarImagen, subirImagen, type MediaTarget } from "./media.service";
import { MAX_IMAGE_BYTES } from "./images";
import { conectarWhatsApp, desconectarWhatsApp, estadoWhatsApp } from "./whatsapp.service";
import { ConnectWhatsAppBody, SetupBody } from "./contract";
import { completarAlta, saltarAlta } from "./setup.service";
import { UpdateShopProfileBody } from "./contract";
import { httpStatusFor } from "./http-errors";
import { CancelarCitaArgs, ListarHorariosArgs } from "./schemas";

function parse<T>(schema: z.ZodType<T>, input: unknown, res: Response): T | null {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    res.status(400).json({ error: "invalid_arguments", details: z.flattenError(parsed.error) });
    return null;
  }
  return parsed.data;
}

function send<T>(res: Response, result: Result<T>, okStatus = 200) {
  if (result.ok) res.status(okStatus).json(result.data);
  else res.status(httpStatusFor(result.code)).json({ error: result.code, message: result.message });
}

const shopIdOf = (res: Response) => (res.locals.shop as OwnerShop).id;

const record = (req: Request, res: Response, action: string, target?: string) =>
  audit({ action, target, shopId: shopIdOf(res), ownerId: (res.locals.owner as OwnerView).id, ip: req.ip });

/** Responde y, si la acción se hizo, la deja en el registro. `target` falta al crear: se toma el id de la respuesta. */
async function done<T>(req: Request, res: Response, result: Result<T>, action: string, target?: string, okStatus = 200) {
  if (result.ok) {
    const data = result.data as { id?: string; appointmentId?: string; appointment?: { id?: string } } | undefined;
    await record(req, res, action, target ?? data?.id ?? data?.appointmentId ?? data?.appointment?.id);
  }
  send(res, result, okStatus);
}

/** El empleado puede cobrar sin descuento o con promoción. Solo el dueño da descuentos puntuales y anula cobros. */
function requireOwnerRole(_req: Request, res: Response, next: NextFunction) {
  if ((res.locals.shop as OwnerShop).role !== "owner") {
    res.status(403).json({ error: "FORBIDDEN", message: "Solo el dueño puede realizar esta acción." });
    return;
  }
  next();
}

const BarberParams = z.object({ barberId: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(40) });
const TimeOffParams = BarberParams.extend({ timeOffId: z.uuid() });

export function createPanelRouter(): Router {
  const router = Router();
  const base = "/panel/api/shops/:slug";
  const guard = [requireOwner, requireShop];
  const ownerOnly = [...guard, requireOwnerRole];

  router.get(`${base}/agenda`, ...guard, async (req, res) => {
    const q = parse(AgendaQuery, req.query, res);
    if (!q) return;
    res.json(await agenda(shopIdOf(res), q.from, q.to));
  });

  router.get(`${base}/slots`, ...guard, async (req, res) => {
    const q = parse(ListarHorariosArgs, req.query, res);
    if (!q) return;
    send(res, await listarHorarios(shopIdOf(res), q));
  });

  router.post(`${base}/appointments`, ...guard, async (req, res) => {
    const body = parse(PanelBookingBody, req.body, res);
    if (!body) return;
    const { barberId, serviceId, start } = body;
    const slot = { barberId, serviceId, start };
    const result = body.walkIn
      ? await reservarDesdePanel(shopIdOf(res), { ...slot, clientPhone: null, clientName: body.clientName ?? WALK_IN_NAME })
      : await reservarDesdePanel(shopIdOf(res), {
          ...slot, clientName: body.clientName, clientPhone: body.clientPhone,
          ...(body.consent === true ? { consentSource: "panel" } : {}),
        });
    await done(req, res, result, "appointment.create", undefined, 201);
  });

  router.post(`${base}/appointments/:appointmentId/cancel`, ...guard, async (req, res) => {
    const args = parse(CancelarCitaArgs, { appointmentId: req.params.appointmentId }, res);
    if (!args) return;
    await done(req, res, await cancelarDesdePanel(shopIdOf(res), args.appointmentId), "appointment.cancel", args.appointmentId);
  });

  router.post(`${base}/appointments/:appointmentId/no-show`, ...guard, async (req, res) => {
    const args = parse(CancelarCitaArgs, { appointmentId: req.params.appointmentId }, res);
    if (!args) return;
    await done(req, res, await marcarNoVino(shopIdOf(res), args.appointmentId), "appointment.no_show", args.appointmentId);
  });

  router.get(`${base}/appointments/:appointmentId/promotions`, ...guard, async (req, res) => {
    const args = parse(CancelarCitaArgs, req.params, res);
    if (!args) return;
    send(res, await promocionesDeCita(shopIdOf(res), args.appointmentId));
  });

  router.post(`${base}/appointments/:appointmentId/charge`, ...guard, async (req, res) => {
    const args = parse(CancelarCitaArgs, req.params, res);
    if (!args) return;
    const body = parse(ChargeBody, req.body, res);
    if (!body) return;
    const shop = res.locals.shop as OwnerShop;
    const result = await cobrarCita(shop.id, args.appointmentId, (res.locals.owner as OwnerView).id, shop.role, body);
    await done(req, res, result, "appointment.charge", args.appointmentId, 201);
  });

  router.delete(`${base}/appointments/:appointmentId/charge`, ...ownerOnly, async (req, res) => {
    const args = parse(CancelarCitaArgs, req.params, res);
    if (!args) return;
    const result = await anularCobro(shopIdOf(res), args.appointmentId);
    await done(req, res, result, "appointment.charge_void", args.appointmentId);
  });

  // --- Clientes (R1) ----------------------------------------------------------------------
  const ClientParams = z.object({ clientId: z.uuid() });

  router.post(`${base}/clients/search`, ...guard, async (req, res) => {
    const body = parse(ClientSearchBody, req.body, res);
    if (!body) return;
    res.json(await buscarClientes(shopIdOf(res), body.q));
  });

  router.get(`${base}/clients/:clientId`, ...guard, async (req, res) => {
    const p = parse(ClientParams, req.params, res);
    if (!p) return;
    send(res, await detalleCliente(shopIdOf(res), p.clientId));
  });

  router.post(`${base}/clients`, ...guard, async (req, res) => {
    const body = parse(NewClientBody, req.body, res);
    if (!body) return;
    await done(req, res, await crearCliente(shopIdOf(res), body), "client.create", undefined, 201);
  });

  router.patch(`${base}/clients/:clientId`, ...guard, async (req, res) => {
    const p = parse(ClientParams, req.params, res);
    const body = p && parse(UpdateClientBody, req.body, res);
    if (!p || !body) return;
    await done(req, res, await actualizarCliente(shopIdOf(res), p.clientId, body), "client.update", p.clientId);
  });

  // --- Promociones (R2) ------------------------------------------------------------------
  const promotions = `${base}/promotions`;
  const PromotionParams = z.object({ id: z.uuid() });

  router.get(promotions, ...guard, async (_req, res) => {
    const shop = res.locals.shop as OwnerShop;
    res.json({ enabled: shop.promotionsEnabled, promotions: await listarPromociones(shop.id) });
  });

  router.get(`${promotions}/results`, ...ownerOnly, async (req, res) => {
    const query = parse(PromotionResultsQuery, req.query, res);
    if (!query) return;
    res.json(await resultadosPromociones(shopIdOf(res), query));
  });

  router.post(promotions, ...ownerOnly, async (req, res) => {
    const body = parse(PromotionBody, req.body, res);
    if (!body) return;
    await done(req, res, await guardarPromocion(shopIdOf(res), body), "promotion.create", undefined, 201);
  });

  router.put(`${promotions}/enabled`, ...ownerOnly, async (req, res) => {
    const body = parse(PromotionsEnabledBody, req.body, res);
    if (!body) return;
    const data = await habilitarPromociones(shopIdOf(res), body.enabled);
    await record(req, res, "promotions.enabled");
    res.json(data);
  });

  router.put(`${promotions}/:id`, ...ownerOnly, async (req, res) => {
    const p = parse(PromotionParams, req.params, res);
    const body = p && parse(PromotionBody, req.body, res);
    if (!p || !body) return;
    await done(req, res, await guardarPromocion(shopIdOf(res), body, p.id), "promotion.update", p.id);
  });

  router.patch(`${promotions}/:id/status`, ...ownerOnly, async (req, res) => {
    const p = parse(PromotionParams, req.params, res);
    const body = p && parse(PromotionStatusBody, req.body, res);
    if (!p || !body) return;
    await done(req, res, await cambiarEstadoPromocion(shopIdOf(res), p.id, body.status), "promotion.status", p.id);
  });

  // --- Barberos (fase 4) -----------------------------------------------------------------

  router.get(`${base}/barbers`, ...guard, async (_req, res) => {
    res.json(await listarBarberosPanel(shopIdOf(res)));
  });

  router.post(`${base}/barbers`, ...ownerOnly, async (req, res) => {
    const body = parse(NewBarberBody, req.body, res);
    if (!body) return;
    await done(req, res, await crearBarbero(shopIdOf(res), body), "barber.create", undefined, 201);
  });

  router.patch(`${base}/barbers/:barberId`, ...ownerOnly, async (req, res) => {
    const p = parse(BarberParams, req.params, res);
    const body = p && parse(UpdateBarberBody, req.body, res);
    if (!p || !body) return;
    await done(req, res, await actualizarBarbero(shopIdOf(res), p.barberId, body), "barber.update", p.barberId);
  });

  router.put(`${base}/barbers/:barberId/hours`, ...ownerOnly, async (req, res) => {
    const p = parse(BarberParams, req.params, res);
    const body = p && parse(HoursBody, req.body, res);
    if (!p || !body) return;
    await done(req, res, await cambiarHorario(shopIdOf(res), p.barberId, body.hours), "barber.hours", p.barberId);
  });

  router.post(`${base}/barbers/:barberId/time-off`, ...ownerOnly, async (req, res) => {
    const p = parse(BarberParams, req.params, res);
    const body = p && parse(TimeOffBody, req.body, res);
    if (!p || !body) return;
    await done(req, res, await agregarAusencia(shopIdOf(res), p.barberId, body), "time_off.add", p.barberId, 201);
  });

  router.delete(`${base}/barbers/:barberId/time-off/:timeOffId`, ...ownerOnly, async (req, res) => {
    const p = parse(TimeOffParams, req.params, res);
    if (!p) return;
    await done(req, res, await borrarAusencia(shopIdOf(res), p.barberId, p.timeOffId), "time_off.remove", p.barberId);
  });

  // --- Servicios (fase 5a) -----------------------------------------------------------------
  const ServiceParams = z.object({ serviceId: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(40) });

  router.get(`${base}/services`, ...guard, async (_req, res) => {
    res.json(await listarServiciosPanel(shopIdOf(res)));
  });

  router.post(`${base}/services`, ...ownerOnly, async (req, res) => {
    const body = parse(NewServiceBody, req.body, res);
    if (!body) return;
    await done(req, res, await crearServicio(shopIdOf(res), body), "service.create", undefined, 201);
  });

  router.patch(`${base}/services/:serviceId`, ...ownerOnly, async (req, res) => {
    const p = parse(ServiceParams, req.params, res);
    const body = p && parse(UpdateServiceBody, req.body, res);
    if (!p || !body) return;
    await done(req, res, await actualizarServicio(shopIdOf(res), p.serviceId, body), "service.update", p.serviceId);
  });

  // --- Ajustes de la barbería (fase 5b) ----------------------------------------------------
  router.get(`${base}/profile`, ...guard, async (_req, res) => {
    res.json(await perfilPanel(shopIdOf(res)));
  });

  router.patch(`${base}/profile`, ...ownerOnly, async (req, res) => {
    const body = parse(UpdateShopProfileBody, req.body, res);
    if (!body) return;
    const profile = await actualizarPerfil(shopIdOf(res), body);
    await record(req, res, "profile.update", Object.keys(body).join(","));
    res.json(profile);
  });

  // --- Fotos y logo (fase 5c) ----------------------------------------------------------------
  // express.raw solo en estas rutas: el body llega como Buffer. Si pasa de 1 MB responde 413 (app.ts).
  const rawImage = express.raw({ type: ["image/jpeg", "image/png", "image/webp"], limit: MAX_IMAGE_BYTES });
  const imageTarget = (t: MediaTarget) => ("id" in t ? `${t.kind}:${t.id}` : t.kind);
  const media = (path: string, target: (req: Request, res: Response) => MediaTarget | null) => {
    router.put(`${base}${path}`, ...ownerOnly, rawImage, async (req, res) => {
      const t = target(req, res);
      if (t) await done(req, res, await subirImagen(shopIdOf(res), t, req.body), "image.upload", imageTarget(t));
    });
    router.delete(`${base}${path}`, ...ownerOnly, async (req, res) => {
      const t = target(req, res);
      if (t) await done(req, res, await quitarImagen(shopIdOf(res), t), "image.remove", imageTarget(t));
    });
  };
  media("/barbers/:barberId/photo", (req, res) => {
    const p = parse(BarberParams, req.params, res);
    return p && { kind: "barber", id: p.barberId };
  });
  media("/services/:serviceId/image", (req, res) => {
    const p = parse(ServiceParams, req.params, res);
    return p && { kind: "service", id: p.serviceId };
  });
  media("/profile/logo", () => ({ kind: "logo" }));

  // --- WhatsApp de la barbería (fase 6a) -----------------------------------------------------
  router.get(`${base}/whatsapp`, ...guard, async (_req, res) => {
    res.json(await estadoWhatsApp(shopIdOf(res)));
  });
  router.put(`${base}/whatsapp`, ...ownerOnly, async (req, res) => {
    const body = parse(ConnectWhatsAppBody, req.body, res);
    if (body) await done(req, res, await conectarWhatsApp(shopIdOf(res), body), "whatsapp.connect", body.phoneNumberId);
  });
  router.delete(`${base}/whatsapp`, ...ownerOnly, async (req, res) => {
    await done(req, res, await desconectarWhatsApp(shopIdOf(res)), "whatsapp.disconnect");
  });

  // --- Alta guiada (fase 7a) -------------------------------------------------------------------
  router.post(`${base}/setup`, ...ownerOnly, async (req, res) => {
    const body = parse(SetupBody, req.body, res);
    if (body) await done(req, res, await completarAlta(shopIdOf(res), body), "setup.complete");
  });
  router.post(`${base}/setup/skip`, ...ownerOnly, async (req, res) => {
    await saltarAlta(shopIdOf(res));
    await record(req, res, "setup.skip");
    res.json({ setupDone: true });
  });

  return router;
}
