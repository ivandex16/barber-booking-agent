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

// ---------------------------------------------------------------------------
// TODO(ivan): descripciones de las herramientas
// ---------------------------------------------------------------------------
// La descripción es lo único que lee el modelo para decidir CUÁNDO usar cada herramienta
// y QUÉ mandarle. Es "prompt" igual que en src/agent/tools.ts (puedes mirarlas allá).
// Para MCP piensa en un modelo que NO conoce tu barbería: ¿qué necesita saber?
// Una ya está hecha como ejemplo.
export const DESCRIPTIONS = {
  listarBarberosYServicios:
    "Lista los barberos (id, nombre, días de trabajo) y los servicios (id, nombre, duración, precio en COP) " +
    "de la barbería. Úsala primero para conocer los ids válidos. Horario: martes a sábado, 9:00 a 19:00, hora de Bogotá.",
  listarHorarios: "TODO(ivan)",
  reservarCita: "TODO(ivan)",
  cancelarCita: "TODO(ivan)",
  misCitas: "TODO(ivan)",
};

/** Convierte el Result del servicio en la respuesta MCP: texto JSON, e isError si falló. */
function toMcp(result: { ok: boolean }): CallToolResult {
  return {
    content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
    isError: !result.ok,
  };
}

export function createMcpServer(): McpServer {
  const server = new McpServer({ name: "barber-booking", version: "1.0.0" });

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
    async () => toMcp(await listarBarberosYServicios()),
  );

  server.registerTool(
    "listarHorarios",
    {
      title: "Horarios libres",
      description: DESCRIPTIONS.listarHorarios,
      inputSchema: ListarHorariosArgs,
      annotations: { readOnlyHint: true },
    },
    async (args) => toMcp(await listarHorarios(args)),
  );

  server.registerTool(
    "reservarCita",
    {
      title: "Reservar cita",
      description: DESCRIPTIONS.reservarCita,
      inputSchema: ReservarCitaArgs,
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
    },
    async (args) => toMcp(await reservarCita(args)),
  );

  server.registerTool(
    "cancelarCita",
    {
      title: "Cancelar cita",
      description: DESCRIPTIONS.cancelarCita,
      inputSchema: CancelarCitaArgs,
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    async (args) => toMcp(await cancelarCita(args)),
  );

  server.registerTool(
    "misCitas",
    {
      title: "Mis citas",
      description: DESCRIPTIONS.misCitas,
      inputSchema: MisCitasArgs,
      annotations: { readOnlyHint: true },
    },
    async (args) => toMcp(await misCitas(args)),
  );

  return server;
}
