// Rutas del panel del dueño: agenda (fase 3 de PLAN-SAAS.md).
// Todas pasan por requireOwner (sesión) y requireShop (la barbería :slug es del dueño):
// el shopId sale de la sesión, nunca de un dato que mande el navegador. Debajo, RLS (withShop).
//
//   GET  /panel/api/shops/:slug/agenda?from&to             barberos, servicios, horario y citas
//   GET  /panel/api/shops/:slug/slots?barberId&serviceId&date   horas libres (para crear una cita)
//   POST /panel/api/shops/:slug/appointments                cita creada por el dueño
//   POST /panel/api/shops/:slug/appointments/:id/cancel     cancelar
//   POST /panel/api/shops/:slug/appointments/:id/no-show    "no vino"

import { Router, type Response } from "express";
import { z } from "zod";
import { requireOwner, requireShop } from "./auth.routes";
import type { OwnerShop } from "./auth.service";
import { agenda, cancelarDesdePanel, listarHorarios, marcarNoVino, reservarDesdePanel, type Result } from "./booking.service";
import { AgendaQuery, PanelBookingBody } from "./contract";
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

export function createPanelRouter(): Router {
  const router = Router();
  const base = "/panel/api/shops/:slug";
  const guard = [requireOwner, requireShop];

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
    send(res, await reservarDesdePanel(shopIdOf(res), body), 201);
  });

  router.post(`${base}/appointments/:appointmentId/cancel`, ...guard, async (req, res) => {
    const args = parse(CancelarCitaArgs, { appointmentId: req.params.appointmentId }, res);
    if (!args) return;
    send(res, await cancelarDesdePanel(shopIdOf(res), args.appointmentId));
  });

  router.post(`${base}/appointments/:appointmentId/no-show`, ...guard, async (req, res) => {
    const args = parse(CancelarCitaArgs, { appointmentId: req.params.appointmentId }, res);
    if (!args) return;
    send(res, await marcarNoVino(shopIdOf(res), args.appointmentId));
  });

  return router;
}
