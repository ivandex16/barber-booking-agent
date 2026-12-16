// Puente entre Gemini y booking.service.ts.
// 1) Esquemas Zod (src/api/schemas.ts): validan lo que manda el modelo.
// 2) Declaraciones para Gemini: se generan desde esos mismos esquemas con z.toJSONSchema().
// 3) validateArgs / runTool / executeTool: validan y, solo si pasa, llaman al servicio.
//    Cada ejecución lleva el shopId de la barbería a la que pertenece la conversación (plan SaaS).

import { z } from "zod";
import type { FunctionDeclaration } from "@google/genai";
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
// 1) ESQUEMAS ZOD: viven en src/api/schemas.ts porque la API HTTP también los usa.
// ---------------------------------------------------------------------------

// ---------------------------------------------------------------------------
// 2) Registro de herramientas. La descripción de cada herramienta también es "prompt".
// ---------------------------------------------------------------------------

interface ToolDef {
  description: string;
  schema: z.ZodType;
  // Recibe args YA validados por Zod. El cast a cada función es seguro por eso.
  run: (shopId: string, args: any) => Promise<unknown>;
}

const TOOLS = {
  listarBarberosYServicios: {
    description:
      "Lista los barberos (id, nombre, días de trabajo) y los servicios (id, nombre, duración en minutos, precio en COP). " +
      "Úsala primero para conocer los IDs válidos antes de consultar horarios o reservar.",
    schema: ListarBarberosYServiciosArgs,
    run: (shopId) => listarBarberosYServicios(shopId),
  },
  listarHorarios: {
    description:
      "Devuelve las horas de inicio libres de un barbero para un servicio en una fecha. " +
      "La fecha va en formato YYYY-MM-DD (hora de Bogotá). Nunca inventes horarios: usa siempre esta herramienta.",
    schema: ListarHorariosArgs,
    run: (shopId, args) => listarHorarios(shopId, args),
  },
  reservarCita: {
    description:
      "Reserva una cita. start es la hora de inicio en ISO 8601 con offset de Bogotá (ej. 2026-11-24T15:30:00-05:00) " +
      "y debe ser uno de los horarios que devolvió listarHorarios. La hora de fin la calcula el sistema. " +
      "Pide nombre y celular al cliente antes de usarla.",
    schema: ReservarCitaArgs,
    run: (shopId, args) => reservarCita(shopId, args),
  },
  cancelarCita: {
    description:
      "Cancela una cita activa por su id (ej. A001). Si no conoces el id, usa primero misCitas con el celular del cliente.",
    schema: CancelarCitaArgs,
    run: (shopId, args) => cancelarCita(shopId, args),
  },
  misCitas: {
    description:
      "Lista las citas (activas y canceladas) de un cliente por su número de celular.",
    schema: MisCitasArgs,
    run: (shopId, args) => misCitas(shopId, args),
  },
} satisfies Record<string, ToolDef>;

export type ToolName = keyof typeof TOOLS;

/** Herramientas que cambian datos: el agente pide "sí" antes de ejecutarlas. */
export const REQUIRES_CONFIRMATION: ReadonlySet<ToolName> = new Set<ToolName>([
  "reservarCita",
  "cancelarCita",
]);

export function isToolName(name: string): name is ToolName {
  return Object.hasOwn(TOOLS, name);
}

/** Convierte un esquema Zod al JSON Schema que acepta parametersJsonSchema. */
function toGeminiSchema(schema: z.ZodType): unknown {
  const { $schema, ...rest } = z.toJSONSchema(schema) as Record<
    string,
    unknown
  >;
  void $schema; // Gemini no necesita la URL del dialecto.
  return rest;
}

export const functionDeclarations: FunctionDeclaration[] = Object.entries(
  TOOLS,
).map(([name, t]) => ({
  name,
  description: t.description,
  parametersJsonSchema: toGeminiSchema(t.schema),
}));

// ---------------------------------------------------------------------------
// 3) Validación y ejecución
// ---------------------------------------------------------------------------

export type Validation =
  | { ok: true; name: ToolName; args: Record<string, unknown> }
  | { ok: false; output: { error: string; details?: unknown } };

/** Valida nombre y argumentos. No ejecuta nada. */
export function validateArgs(name: string, rawArgs: unknown): Validation {
  if (!isToolName(name)) {
    return {
      ok: false,
      output: {
        error: "unknown_tool",
        details: `No existe la herramienta '${name}'.`,
      },
    };
  }
  const schema: z.ZodType = TOOLS[name].schema; // tipo común para que flattenError acepte cualquier esquema
  const parsed = schema.safeParse(rawArgs ?? {});
  if (!parsed.success) {
    return {
      ok: false,
      output: {
        error: "invalid_arguments",
        details: z.flattenError(parsed.error),
      },
    };
  }
  return { ok: true, name, args: parsed.data as Record<string, unknown> };
}

/** Ejecuta una herramienta con argumentos ya validados. Es async porque el servicio consulta Postgres. */
export async function runTool(
  shopId: string,
  name: ToolName,
  args: Record<string, unknown>,
): Promise<unknown> {
  return await TOOLS[name].run(shopId, args);
}

/** Valida y ejecuta. Si la validación falla, devuelve el error sin llamar al servicio. */
export async function executeTool(shopId: string, name: string, rawArgs: unknown): Promise<unknown> {
  const v = validateArgs(name, rawArgs);
  return v.ok ? await runTool(shopId, v.name, v.args) : v.output;
}
