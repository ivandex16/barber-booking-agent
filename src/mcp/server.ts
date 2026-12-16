// Servidor MCP (Model Context Protocol): expone las mismas herramientas del agente
// a cualquier cliente MCP (Claude Desktop, Claude Code, MCP Inspector...).
// No hay reglas nuevas: valida con los mismos esquemas Zod y llama al mismo booking.service.ts.
//
// Este archivo solo ARMA el servidor. src/mcp/main.ts lo conecta por stdio.
// Así las pruebas pueden usarlo en memoria, sin abrir un proceso.

import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { CallToolResult } from "@modelcontextprotocol/sdk/types.js";
import {
  cancelarCita,
  listarBarberosYServicios,
  listarHorarios,
  misCitas,
  reservarCita,
} from "../api/booking.service";
import {
  CancelarCitaArgs,
  ListarBarberosYServiciosArgs,
  ListarHorariosArgs,
  MisCitasArgs,
  ReservarCitaArgs,
} from "../api/schemas";
import { defaultShopId } from "../api/shops";

// ---------------------------------------------------------------------------
// Descripciones de las herramientas
// ---------------------------------------------------------------------------
// La descripción es lo único que lee el modelo para decidir CUÁNDO usar cada herramienta
// y QUÉ mandarle. Es "prompt" igual que en src/agent/tools.ts.
// Están escritas para un modelo que NO conoce la barbería.
export const DESCRIPTIONS = {
  listarBarberosYServicios:
    "Lista los barberos (id, nombre, días de trabajo) y los servicios (id, nombre, duración, precio en COP) " +
    "de la barbería. Úsala primero para conocer los ids válidos. Horario: martes a sábado, 9:00 a 19:00, hora de Bogotá.",
  listarHorarios:
    "Devuelve las horas de inicio libres de un barbero para un servicio en una fecha (formato YYYY-MM-DD, hora de Bogotá). " +
    "Cada hora viene en ISO 8601 con offset -05:00. Nunca inventes horarios: consúltalos siempre con esta herramienta.",
  reservarCita:
    "Reserva una cita. start debe ser una de las horas que devolvió listarHorarios, en ISO 8601 con offset " +
    "(ej. 2026-12-15T10:00:00-05:00); la hora de fin la calcula el sistema según el servicio. " +
    "Pide al cliente su nombre y su celular colombiano de 10 dígitos antes de usarla. Nunca asumas el servicio ni el barbero.",
  cancelarCita:
    "Cancela una cita activa por su id (formato A001). La cita no se borra: queda como cancelada y el horario se libera. " +
    "Si no conoces el id, búscalo primero con misCitas usando el celular del cliente.",
  misCitas:
    "Lista todas las citas (activas y canceladas) de un cliente, ordenadas por fecha, a partir de su celular " +
    "colombiano de 10 dígitos (ej. 3001234567). Úsala para responder '¿qué citas tengo?' o para encontrar el id antes de cancelar.",
};

/** Convierte el Result del servicio en la respuesta MCP: texto JSON, e isError si falló. */
function toMcp(result: { ok: boolean }): CallToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    isError: !result.ok,
  };
}

/**
 * Un servidor MCP atiende UNA barbería (plan SaaS). Sin shopId, la barbería por defecto (DEFAULT_SHOP_SLUG).
 * El id se busca en la primera llamada a una herramienta, no al crear el servidor.
 */
export function createMcpServer(options: { shopId?: string } = {}): McpServer {
  const server = new McpServer({ name: "barber-booking", version: "1.0.0" });
  const shop = async () => options.shopId ?? (await defaultShopId());

  // annotations son pistas para el cliente: readOnlyHint = solo lee; destructiveHint = cambia algo que no se deshace solo.
  // Claude pide permiso al usuario antes de usar herramientas que no son de solo lectura.
  server.registerTool(
    "listarBarberosYServicios",
    {
      title: "Barberos y servicios",
      description: DESCRIPTIONS.listarBarberosYServicios,
      inputSchema: ListarBarberosYServiciosArgs,
      annotations: { readOnlyHint: true },
    },
    async () => toMcp(await listarBarberosYServicios(await shop())),
  );

  server.registerTool(
    "listarHorarios",
    {
      title: "Horarios libres",
      description: DESCRIPTIONS.listarHorarios,
      inputSchema: ListarHorariosArgs,
      annotations: { readOnlyHint: true },
    },
    async (args) => toMcp(await listarHorarios(await shop(), args)),
  );

  server.registerTool(
    "reservarCita",
    {
      title: "Reservar cita",
      description: DESCRIPTIONS.reservarCita,
      inputSchema: ReservarCitaArgs,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (args) => toMcp(await reservarCita(await shop(), args)),
  );

  server.registerTool(
    "cancelarCita",
    {
      title: "Cancelar cita",
      description: DESCRIPTIONS.cancelarCita,
      inputSchema: CancelarCitaArgs,
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    async (args) => toMcp(await cancelarCita(await shop(), args)),
  );

  server.registerTool(
    "misCitas",
    {
      title: "Mis citas",
      description: DESCRIPTIONS.misCitas,
      inputSchema: MisCitasArgs,
      annotations: { readOnlyHint: true },
    },
    async (args) => toMcp(await misCitas(await shop(), args)),
  );

  return server;
}
