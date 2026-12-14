// Endpoints HTTP. Cada ruta hace siempre lo mismo:
// 1) valida la entrada con el MISMO esquema Zod que usa el agente,
// 2) llama a booking.service.ts,
// 3) traduce el resultado a HTTP (status + JSON).
// Ninguna regla de negocio vive aquí.

import { Router, type Response } from "express";
import { z } from "zod";
import {
  cancelarCita,
  listarBarberosYServicios,
  listarHorarios,
  misCitas,
  reservarCita,
  type Result,
} from "./booking.service";
import { pool } from "./db";
import { catalogo } from "./catalog.service";
import { httpStatusFor } from "./http-errors";
import {
  CancelarCitaArgs,
  ListarHorariosArgs,
  MisCitasArgs,
  ReservarCitaArgs,
} from "./schemas";

export const router = Router();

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
function send<T>(res: Response, result: Result<T>, okStatus = 200): void {
  if (result.ok) {
    res.status(okStatus).json(result.data);
  } else {
    res.status(httpStatusFor(result.code)).json({ error: result.code, message: result.message });
  }
}

// Para Docker y monitoreo: responde 200 solo si Postgres contesta.
router.get("/health", async (_req, res) => {
  await pool.query("SELECT 1");
  res.json({ status: "ok" });
});

router.get("/barbers", async (_req, res) => {
  const result = await listarBarberosYServicios();
  res.json(result.data);
});

// Para la web de reservas: barberos y servicios con fotos y descripciones (contrato en contract.ts).
router.get("/catalog", async (_req, res) => {
  res.json(await catalogo());
});

// GET /slots?barberId=carlos&serviceId=corte&date=2026-12-15
router.get("/slots", async (req, res) => {
  const args = parse(ListarHorariosArgs, req.query, res);
  if (!args) return;
  send(res, await listarHorarios(args));
});

// POST /appointments  { barberId, serviceId, start, clientName, clientPhone }
router.post("/appointments", async (req, res) => {
  const args = parse(ReservarCitaArgs, req.body, res);
  if (!args) return;
  send(res, await reservarCita(args), 201);
});

// GET /appointments?clientPhone=3001234567
router.get("/appointments", async (req, res) => {
  const args = parse(MisCitasArgs, req.query, res);
  if (!args) return;
  send(res, await misCitas(args));
});

// POST /appointments/A001/cancel  (no es DELETE: la cita no se borra, queda como 'cancelled')
router.post("/appointments/:appointmentId/cancel", async (req, res) => {
  const args = parse(CancelarCitaArgs, req.params, res);
  if (!args) return;
  send(res, await cancelarCita(args));
});
