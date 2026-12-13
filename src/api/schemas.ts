// Esquemas Zod de los argumentos (los escribió ivan).
// Los usan el agente (src/agent/tools.ts) y la API HTTP (src/api/routes.ts): una sola fuente de verdad.
// Cada campo lleva .describe('...'): ese texto es lo que lee el modelo.

import { z } from "zod";

const BarberId = z
  .enum(["carlos", "andres", "luis"])
  .describe("Id del barbero , ej. carlos");

const ServiceId = z
  .enum(["corte", "barba", "corte-barba"])
  .describe("Id del servicio: corte, barba o corte-barba, ej. corte");

const ClientPhone = z
  .string()
  .regex(/^3\d{9}$/)
  .describe("Celular colombiano de 10 dígitos, ej. 3001234567");

// Sin argumentos.
export const ListarBarberosYServiciosArgs = z.object({}); // TODO(ivan): ¿hace falta algo más aquí?

// barberId, serviceId, date ('YYYY-MM-DD').
export const ListarHorariosArgs = z.object({
  barberId: BarberId,
  serviceId: ServiceId,
  date: z.iso.date().describe("Fecha en formato YYYY-MM-DD, ej. 2026-11-25"),
}); // TODO(ivan)

// barberId, serviceId, start (ISO con offset, ej. 2026-11-24T15:30:00-05:00), clientName, clientPhone (3 + 9 dígitos).
export const ReservarCitaArgs = z.object({
  barberId: BarberId,
  serviceId: ServiceId,
  start: z.iso.datetime({ offset: true }),
  clientName: z.string().min(2),
  clientPhone: ClientPhone,
});

// appointmentId (formato A001).
export const CancelarCitaArgs = z.object({
  appointmentId: z.string().regex(/^A\d+$/),
});

// clientPhone.
export const MisCitasArgs = z.object({
  clientPhone: ClientPhone,
});
