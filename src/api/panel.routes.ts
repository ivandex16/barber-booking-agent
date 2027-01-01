// Rutas del panel del dueño: agenda (fase 3 de PLAN-SAAS.md).
// Todas pasan por requireOwner (sesión) y requireShop (la barbería :slug es del dueño):
// el shopId sale de la sesión, nunca de un dato que mande el navegador. Debajo, RLS (withShop).
//
//   GET  /panel/api/shops/:slug/agenda?from&to             barberos, servicios, horario y citas
//   GET  /panel/api/shops/:slug/slots?barberId&serviceId&date   horas libres (para crear una cita)
//   POST /panel/api/shops/:slug/appointments                cita creada desde el panel
//   POST /panel/api/shops/:slug/appointments/:id/cancel     cancelar
//   POST /panel/api/shops/:slug/appointments/:id/charge     cobrar (dueño o empleado)
//   GET  /panel/api/shops/:slug/appointments/:id/promotions descuentos disponibles
//   DELETE /panel/api/shops/:slug/appointments/:id/charge   anular cobro (charges.void, solo hoy salvo el dueño)
//   POST /panel/api/shops/:slug/appointments/:id/no-show    "no vino"
//
// Clientes (R1, clients.manage o búsqueda desde Nueva cita):
//   POST  …/clients/search          buscar por nombre o celular
//   GET   …/clients/:clientId       ficha, próximas citas e historial
//   POST  …/clients                 crear con autorización
//   PATCH …/clients/:clientId       corregir nombre, cumpleaños o registrar autorización
//
// Promociones (R2, promotions.manage para editar):
//   GET   …/promotions             interruptor y lista (también empleado)
//   GET   …/promotions/results?from&to  usos, montos y clientes nuevos por promoción (promotions.results)
//   POST  …/promotions             crear (201)
//   PUT   …/promotions/enabled     encender o apagar el uso en la barbería
//   PUT   …/promotions/:id         reemplazar el formulario
//   DELETE …/promotions/:id        eliminar si nunca se usó (204)
//   PATCH …/promotions/:id/status  activar, pausar o apagar
//
// Barberos (fase 4, barbers.manage para editar):
//   GET    …/barbers                               todos, con horario, ausencias y citas por delante
//   POST   …/barbers                               nuevo (id generado del nombre)
//   PATCH  …/barbers/:barberId                     nombre, especialidad, activo
//   PUT    …/barbers/:barberId/hours               horario completo de la semana
//   POST y DELETE …/barbers/:barberId/day-off     marcar o quitar «Faltó hoy»
//   POST   …/barbers/:barberId/time-off            nueva ausencia
//   DELETE …/barbers/:barberId/time-off/:timeOffId quitar una ausencia
//
// Servicios (fase 5a; ver lo pueden todos, cambiar con services.manage):
//   GET    …/services              todos, con quién los hace y citas por delante
//   POST   …/services              nuevo (id generado del nombre)
//   PATCH  …/services/:serviceId   nombre, descripción, duración, precio, activo, barberos
//
// Ajustes de la barbería (fase 5b; ver todos, cambiar con profile.manage):
//   GET    …/profile               nombre, dirección, contacto, redes, horario en palabras, tema
//   PATCH  …/profile               solo lo que cambia
//
// Fotos y logo (fase 5c, profile.manage). Body: la imagen cruda (Content-Type image/jpeg, png o webp, ≤ 1 MB):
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
import { requireBarber, requireOwner, requireShop, requireShopMember } from "./auth.routes";
import type { OwnerShop, OwnerView } from "./auth.service";
import { audit } from "./audit";
import { marcarFalta, quitarFalta, actualizarBarbero, agregarAusencia, borrarAusencia, cambiarHorario, crearBarbero, listarBarberosPanel } from "./barbers.service";
import { barberAppointments, reportNoShow, dismissReport, agenda, anularCobro, cancelarDesdePanel, cobrarCita, listarHorarios, marcarNoVino, reservarDesdePanel, type Result } from "./booking.service";
import { actualizarCliente, buscarClientes, crearCliente, detalleCliente } from "./clients.service";
import { changeMember, invite, revoke, team } from "./team.service";
import { MyAppointmentsQuery, ResolveReportBody, NewInvitationBody, UpdateMemberBody, type Permission } from "./contract";
import { ClientSearchBody, NewClientBody, UpdateClientBody } from "./contract";
import { AgendaQuery, HoursBody, NewBarberBody, NewServiceBody, PanelBookingBody, WALK_IN_NAME, TimeOffBody, UpdateBarberBody, UpdateServiceBody } from "./contract";
import { listNotifications, readNotifications } from "./notifications.service";
import { ReadNotificationsBody, ChargeBody, PromotionBody, PromotionResultsQuery, PromotionsEnabledBody, PromotionStatusBody } from "./contract";
import { cambiarEstadoPromocion, eliminarPromocion, guardarPromocion, habilitarPromociones, listarPromociones, promocionesDeCita, resultadosPromociones } from "./promotions.service";
import { actualizarServicio, crearServicio, listarServiciosPanel } from "./services.service";
import { actualizarPerfil, perfilPanel } from "./profile.service";
import { quitarImagen, subirImagen, type MediaTarget } from "./media.service";
import { MAX_IMAGE_BYTES } from "./images";
import { conectarWhatsApp, desconectarWhatsApp, estadoWhatsApp } from "./whatsapp.service";
import { ConnectWhatsAppBody, SetupBody } from "./contract";
import { completarAlta, saltarAlta } from "./setup.service";
import { latestRatings, ratingsSummary, type OnCharged } from "./ratings.service";
import { RatingsQuery, RatingsSummaryQuery, UpdateShopProfileBody } from "./contract";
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

function noticeActor(res: Response) {
  const { id, name } = res.locals.owner as OwnerView;
  return { id, name, role: (res.locals.shop as OwnerShop).role };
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

function requirePermission(...keys: Permission[]) {
  return (_req: Request, res: Response, next: NextFunction) => {
    const shop = res.locals.shop as OwnerShop;
    if (shop.role === "owner" || keys.some((key) => shop.permissions.includes(key))) return next();
    res.status(403).json({ error: "FORBIDDEN", message: "No tienes permiso para esta acción. Pídeselo al dueño." });
  };
}

// Agenda, citas, fichas y conflictos de horario. El teléfono del perfil comercial sigue siendo público.
// Incluye citas anidadas en historial, cobros y respuestas de escritura.
function canViewRatings(shop: OwnerShop) {
  return shop.role === "owner" || (shop.role === "staff" && shop.permissions.includes("ratings.view"));
}

function protectCustomer(_req: Request, res: Response, next: NextFunction) {
  const shop = res.locals.shop as OwnerShop;
  const phone = shop.permissions.includes("clients.view_phone");
  const ratings = canViewRatings(shop);
  function redact(value: unknown): unknown {
    if (Array.isArray(value)) return value.map(redact);
    if (!value || typeof value !== "object" || value instanceof Date) return value;
    return Object.fromEntries(Object.entries(value)
      .filter(([key]) => ratings || key !== "rating")
      .map(([key, item]) => [key, !phone && (key === "phone" || key === "clientPhone") ? null : redact(item)]));
  }
  if (!phone || !ratings) {
    const json = res.json.bind(res);
    res.json = (value) => json(redact(value));
  }
  next();
}

const BarberParams = z.object({ barberId: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(40) });
const TimeOffParams = BarberParams.extend({ timeOffId: z.uuid() });

export function createPanelRouter(webUrl = "http://localhost:5173", onCharged?: OnCharged): Router {
  const router = Router();
  const base = "/panel/api/shops/:slug";
  const guard = [requireOwner, requireShop];
  const ownerOnly = [...guard, requirePermission()];
  const allowed = (...keys: Permission[]) => [...guard, requirePermission(...keys)];
  const customer = (...keys: Permission[]) => [...allowed(...keys), protectCustomer];

  router.get(`${base}/ratings/summary`, ...allowed("ratings.view"), async (req, res) => {
    const q = parse(RatingsSummaryQuery, req.query, res);
    if (q) res.json(await ratingsSummary(shopIdOf(res), q.desde, q.hasta));
  });
  router.get(`${base}/ratings`, ...allowed("ratings.view"), async (req, res) => {
    const q = parse(RatingsQuery, req.query, res);
    if (q) res.json(await latestRatings(shopIdOf(res), q.limit));
  });

  const member = [requireOwner, requireShopMember];
  router.get(`${base}/notifications`, ...member, async (_req, res) => {
    res.json(await listNotifications(shopIdOf(res), res.locals.owner.id, res.locals.shop.barberId, canViewRatings(res.locals.shop)));
  });
  router.post(`${base}/notifications/read`, ...member, async (req, res) => {
    const body = parse(ReadNotificationsBody, req.body, res);
    if (body) res.json(await readNotifications(shopIdOf(res), res.locals.owner.id, body, res.locals.shop.barberId, canViewRatings(res.locals.shop)));
  });

  const barberOnly = [requireOwner, requireBarber];
  router.get(`${base}/my/appointments`, ...barberOnly, async (req, res) => {
    const q = parse(MyAppointmentsQuery, req.query, res);
    if (q) send(res, await barberAppointments(shopIdOf(res), res.locals.shop.barberId, q.date));
  });

  router.post(`${base}/my/appointments/:appointmentId/no-show-report`, ...barberOnly, async (req, res) => {
    const args = parse(CancelarCitaArgs, req.params, res);
    if (!args) return;
    const result = await reportNoShow(shopIdOf(res), args.appointmentId, res.locals.shop.barberId, res.locals.owner.id, noticeActor(res));
    await done(req, res, result, "no_show.report", args.appointmentId);
  });

  router.post(`${base}/appointments/:appointmentId/no-show-report/resolve`, ...customer("appointments.no_show"), async (req, res) => {
    const args = parse(CancelarCitaArgs, req.params, res);
    if (!args) return;
    const body = parse(ResolveReportBody, req.body, res);
    if (!body) return;
    const confirm = body.resolution === "confirmed";
    const result = confirm
      ? await marcarNoVino(shopIdOf(res), args.appointmentId, new Date(), res.locals.owner.id, true)
      : await dismissReport(shopIdOf(res), args.appointmentId, res.locals.owner.id);
    await done(req, res, result, confirm ? "no_show.confirm" : "no_show.dismiss", args.appointmentId);
  });

  // Equipo: el enlace solo sale al crear, nunca al listar.
  const baseTeam = `${base}/team`;
  const TeamParams = z.object({ id: z.uuid() });
  router.get(baseTeam, ...ownerOnly, async (_req, res) => {
    res.json(await team(shopIdOf(res)));
  });

  router.post(`${baseTeam}/invitations`, ...ownerOnly, async (req, res) => {
    const body = parse(NewInvitationBody, req.body, res);
    if (!body) return;
    const { revoked, invitation, url } = await invite(shopIdOf(res), res.locals.owner.id, body, webUrl.replace(/\/$/, ""));
    for (const previous of revoked) await record(req, res, "team.invite_revoke", previous.id);
    await record(req, res, "team.invite", invitation.id);
    res.status(201).set("Cache-Control", "no-store").json({ invitation, url });
  });

  router.delete(`${baseTeam}/invitations/:id`, ...ownerOnly, async (req, res) => {
    const p = parse(TeamParams, req.params, res);
    if (!p) return;
    await revoke(shopIdOf(res), p.id);
    await record(req, res, "team.invite_revoke", p.id);
    res.status(204).end();
  });

  router.patch(`${baseTeam}/:id`, ...ownerOnly, async (req, res) => {
    const p = parse(TeamParams, req.params, res);
    const body = p && parse(UpdateMemberBody, req.body, res);
    if (!p || !body) return;
    await changeMember(shopIdOf(res), res.locals.owner.id, p.id, body);
    await record(req, res, "team.update", p.id);
    res.status(204).end();
  });

  router.delete(`${baseTeam}/:id`, ...ownerOnly, async (req, res) => {
    const p = parse(TeamParams, req.params, res);
    if (!p) return;
    await changeMember(shopIdOf(res), res.locals.owner.id, p.id);
    await record(req, res, "team.remove", p.id);
    res.status(204).end();
  });

  router.get(`${base}/agenda`, ...guard, protectCustomer, async (req, res) => {
    const q = parse(AgendaQuery, req.query, res);
    if (!q) return;
    res.json(await agenda(shopIdOf(res), q.from, q.to));
  });

  router.get(`${base}/slots`, ...guard, async (req, res) => {
    const q = parse(ListarHorariosArgs, req.query, res);
    if (!q) return;
    send(res, await listarHorarios(shopIdOf(res), q));
  });

  router.post(`${base}/appointments`, ...customer("appointments.create"), async (req, res) => {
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

  router.post(`${base}/appointments/:appointmentId/cancel`, ...customer("appointments.cancel"), async (req, res) => {
    const args = parse(CancelarCitaArgs, { appointmentId: req.params.appointmentId }, res);
    if (!args) return;
    await done(req, res, await cancelarDesdePanel(shopIdOf(res), args.appointmentId, res.locals.owner.id), "appointment.cancel", args.appointmentId);
  });

  router.post(`${base}/appointments/:appointmentId/no-show`, ...customer("appointments.no_show"), async (req, res) => {
    const args = parse(CancelarCitaArgs, { appointmentId: req.params.appointmentId }, res);
    if (!args) return;
    await done(req, res, await marcarNoVino(shopIdOf(res), args.appointmentId, new Date(), res.locals.owner.id), "appointment.no_show", args.appointmentId);
  });

  router.get(`${base}/appointments/:appointmentId/promotions`, ...customer("appointments.charge"), async (req, res) => {
    const args = parse(CancelarCitaArgs, req.params, res);
    if (!args) return;
    send(res, await promocionesDeCita(shopIdOf(res), args.appointmentId));
  });

  router.post(`${base}/appointments/:appointmentId/charge`, ...customer("appointments.charge"), async (req, res) => {
    const args = parse(CancelarCitaArgs, req.params, res);
    if (!args) return;
    const body = parse(ChargeBody, req.body, res);
    if (!body) return;
    const shop = res.locals.shop as OwnerShop;
    // ownerFromSession vuelve a cargar los permisos y el tope en cada petición.
    const result = await cobrarCita(shop.id, args.appointmentId, (res.locals.owner as OwnerView).id, shop, body, new Date(), noticeActor(res), onCharged);
    await done(req, res, result, "appointment.charge", args.appointmentId, 201);
  });

  router.delete(`${base}/appointments/:appointmentId/charge`, ...allowed("charges.void"), protectCustomer, async (req, res) => {
    const args = parse(CancelarCitaArgs, req.params, res);
    if (!args) return;
    const result = await anularCobro(shopIdOf(res), args.appointmentId, (res.locals.shop as OwnerShop).role, new Date(), noticeActor(res));
    await done(req, res, result, "appointment.charge_void", args.appointmentId);
  });

  // --- Clientes (R1) ----------------------------------------------------------------------
  const ClientParams = z.object({ clientId: z.uuid() });

  router.post(`${base}/clients/search`, ...customer("clients.manage", "appointments.create"), async (req, res) => {
    const body = parse(ClientSearchBody, req.body, res);
    if (!body) return;
    res.json(await buscarClientes(shopIdOf(res), body.q));
  });

  router.get(`${base}/clients/:clientId`, ...customer("clients.manage"), async (req, res) => {
    const p = parse(ClientParams, req.params, res);
    if (!p) return;
    send(res, await detalleCliente(shopIdOf(res), p.clientId));
  });

  router.post(`${base}/clients`, ...customer("clients.manage"), async (req, res) => {
    const body = parse(NewClientBody, req.body, res);
    if (!body) return;
    await done(req, res, await crearCliente(shopIdOf(res), body), "client.create", undefined, 201);
  });

  router.patch(`${base}/clients/:clientId`, ...customer("clients.manage"), async (req, res) => {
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

  router.get(`${promotions}/results`, ...allowed("promotions.results"), async (req, res) => {
    const query = parse(PromotionResultsQuery, req.query, res);
    if (!query) return;
    res.json(await resultadosPromociones(shopIdOf(res), query, (res.locals.shop as OwnerShop).role === "owner"));
  });

  router.post(promotions, ...allowed("promotions.manage"), async (req, res) => {
    const body = parse(PromotionBody, req.body, res);
    if (!body) return;
    await done(req, res, await guardarPromocion(shopIdOf(res), body, undefined, noticeActor(res)), "promotion.create", undefined, 201);
  });

  router.put(`${promotions}/enabled`, ...ownerOnly, async (req, res) => {
    const body = parse(PromotionsEnabledBody, req.body, res);
    if (!body) return;
    const data = await habilitarPromociones(shopIdOf(res), body.enabled, noticeActor(res));
    await record(req, res, "promotions.enabled");
    res.json(data);
  });

  router.put(`${promotions}/:id`, ...allowed("promotions.manage"), async (req, res) => {
    const p = parse(PromotionParams, req.params, res);
    const body = p && parse(PromotionBody, req.body, res);
    if (!p || !body) return;
    await done(req, res, await guardarPromocion(shopIdOf(res), body, p.id, noticeActor(res)), "promotion.update", p.id);
  });

  router.delete(`${promotions}/:id`, ...allowed("promotions.manage"), async (req, res) => {
    const p = parse(PromotionParams, req.params, res);
    if (!p) return;
    await done(req, res, await eliminarPromocion(shopIdOf(res), p.id, noticeActor(res)), "promotion.delete", p.id, 204);
  });

  router.patch(`${promotions}/:id/status`, ...allowed("promotions.manage"), async (req, res) => {
    const p = parse(PromotionParams, req.params, res);
    const body = p && parse(PromotionStatusBody, req.body, res);
    if (!p || !body) return;
    await done(req, res, await cambiarEstadoPromocion(shopIdOf(res), p.id, body.status, noticeActor(res)), "promotion.status", p.id);
  });

  // --- Barberos (fase 4) -----------------------------------------------------------------

  router.get(`${base}/barbers`, ...guard, async (_req, res) => {
    res.json(await listarBarberosPanel(shopIdOf(res)));
  });

  router.post(`${base}/barbers`, ...allowed("barbers.manage"), async (req, res) => {
    const body = parse(NewBarberBody, req.body, res);
    if (!body) return;
    await done(req, res, await crearBarbero(shopIdOf(res), body), "barber.create", undefined, 201);
  });

  router.patch(`${base}/barbers/:barberId`, ...allowed("barbers.manage"), async (req, res) => {
    const p = parse(BarberParams, req.params, res);
    const body = p && parse(UpdateBarberBody, req.body, res);
    if (!p || !body) return;
    await done(req, res, await actualizarBarbero(shopIdOf(res), p.barberId, body), "barber.update", p.barberId);
  });

  router.put(`${base}/barbers/:barberId/hours`, ...customer("barbers.manage"), async (req, res) => {
    const p = parse(BarberParams, req.params, res);
    const body = p && parse(HoursBody, req.body, res);
    if (!p || !body) return;
    await done(req, res, await cambiarHorario(shopIdOf(res), p.barberId, body.hours), "barber.hours", p.barberId);
  });

  const dayOff = `${base}/barbers/:barberId/day-off`;
  router.post(dayOff, ...allowed("barbers.manage", "barbers.day_off"), protectCustomer, async (req, res) => {
    const p = parse(BarberParams, req.params, res);
    if (p) await done(req, res, await marcarFalta(shopIdOf(res), p.barberId, new Date(), noticeActor(res)), "time_off.add", p.barberId, 201);
  });
  router.delete(dayOff, ...allowed("barbers.manage", "barbers.day_off"), async (req, res) => {
    const p = parse(BarberParams, req.params, res);
    if (p) await done(req, res, await quitarFalta(shopIdOf(res), p.barberId), "time_off.remove", p.barberId);
  });

  router.post(`${base}/barbers/:barberId/time-off`, ...customer("barbers.manage"), async (req, res) => {
    const p = parse(BarberParams, req.params, res);
    const body = p && parse(TimeOffBody, req.body, res);
    if (!p || !body) return;
    await done(req, res, await agregarAusencia(shopIdOf(res), p.barberId, body), "time_off.add", p.barberId, 201);
  });

  router.delete(`${base}/barbers/:barberId/time-off/:timeOffId`, ...allowed("barbers.manage"), async (req, res) => {
    const p = parse(TimeOffParams, req.params, res);
    if (!p) return;
    await done(req, res, await borrarAusencia(shopIdOf(res), p.barberId, p.timeOffId), "time_off.remove", p.barberId);
  });

  // --- Servicios (fase 5a) -----------------------------------------------------------------
  const ServiceParams = z.object({ serviceId: z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(40) });

  router.get(`${base}/services`, ...guard, async (_req, res) => {
    res.json(await listarServiciosPanel(shopIdOf(res)));
  });

  router.post(`${base}/services`, ...allowed("services.manage"), async (req, res) => {
    const body = parse(NewServiceBody, req.body, res);
    if (!body) return;
    await done(req, res, await crearServicio(shopIdOf(res), body), "service.create", undefined, 201);
  });

  router.patch(`${base}/services/:serviceId`, ...allowed("services.manage"), async (req, res) => {
    const p = parse(ServiceParams, req.params, res);
    const body = p && parse(UpdateServiceBody, req.body, res);
    if (!p || !body) return;
    await done(req, res, await actualizarServicio(shopIdOf(res), p.serviceId, body), "service.update", p.serviceId);
  });

  // --- Ajustes de la barbería (fase 5b) ----------------------------------------------------
  router.get(`${base}/profile`, ...guard, async (_req, res) => {
    const { askRating, ...profile } = await perfilPanel(shopIdOf(res));
    res.json(res.locals.shop.permissions.includes("profile.manage") ? { ...profile, askRating } : profile);
  });

  router.patch(`${base}/profile`, ...allowed("profile.manage"), async (req, res) => {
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
    router.put(`${base}${path}`, ...allowed("profile.manage"), rawImage, async (req, res) => {
      const t = target(req, res);
      if (t) await done(req, res, await subirImagen(shopIdOf(res), t, req.body), "image.upload", imageTarget(t));
    });
    router.delete(`${base}${path}`, ...allowed("profile.manage"), async (req, res) => {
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
