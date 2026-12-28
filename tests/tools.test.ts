// Pruebas de los esquemas Zod (src/agent/tools.ts).
// validateArgs solo valida: no ejecuta nada ni llama a Gemini.

import { executeTool, validateArgs } from "../src/agent/tools";
import { countAppointments, resetDb } from "../src/api/db";
import { ReservarCitaArgs } from "../src/api/schemas";
import { filoShopId } from "./setup/shop";

let SHOP: string; // la barbería de la demo ('filo')
beforeAll(async () => {
  SHOP = await filoShopId();
});

const MARTES = "2026-12-01";
const RESERVA_OK = {
  barberId: "carlos",
  serviceId: "corte",
  start: `${MARTES}T10:00:00-05:00`,
  clientName: "Cliente Demo",
  clientPhone: "3001234567",
};

// ---------------------------------------------------------------------------
// LOS 13 CASOS DE try:tools (los pasas tú)
// test.each recibe una tabla: cada fila es un caso y Jest corre la misma prueba con cada una.
// %s en el título se reemplaza por el primer valor de la fila.
// Cada fila: [título, herramienta, argumentos, ¿debe pasar?]
// Pista: para variar RESERVA_OK usa { ...RESERVA_OK, clientPhone: '12345' }.
// ---------------------------------------------------------------------------
const casos: [string, string, unknown, boolean][] = [
  ["listar catálogo", "listarBarberosYServicios", {}, true],
  [
    'fecha "mañana"',
    "listarHorarios",
    { barberId: "carlos", serviceId: "corte", date: "mañana" },
    false,
  ],
  [
    "horarios validos",
    "listarHorarios",
    { barberId: "carlos", serviceId: "corte", date: MARTES },
    true,
  ],
  [
    "falta serviceId",
    "listarHorarios",
    { barberId: "carlos", date: MARTES },
    false,
  ],
  [
    // Cada barbería tiene sus barberos (plan SaaS): Zod solo revisa la forma del id.
    // Si 'pedro' existe lo decide el servicio (NOT_FOUND), no el esquema.
    "barbero con id bien formado (existe o no lo dice el servicio)",
    "listarHorarios",
    { barberId: "pedro", serviceId: "corte", date: MARTES },
    true,
  ],
  [
    "id de barbero mal formado",
    "listarHorarios",
    { barberId: "Pedro Pérez", serviceId: "corte", date: MARTES },
    false,
  ],
  ["reserva valida", "reservarCita", RESERVA_OK, true],
  [
    "hora sin offset",
    "reservarCita",
    { ...RESERVA_OK, start: `${MARTES}T10:00:00` },
    false,
  ],
  ["celular corto", "reservarCita", { ...RESERVA_OK, clientPhone: "12345" }, false],
  ["nombre vacio", "reservarCita", { ...RESERVA_OK, clientName: "" }, false],
  ["cancelar id valido", "cancelarCita", { appointmentId: "A001" }, true],
  ["cancelar id raro", "cancelarCita", { appointmentId: "cita-1" }, false],
  ["mis citas", "misCitas", { clientPhone: "3001234567" }, true],
  ["herramienta inexistente", "borrarTodo", {}, false],
];

describe("validateArgs", () => {
  test("el esquema y el agente exigen nombre y celular aunque se envíe walkIn", () => {
    for (const field of ["clientPhone", "clientName"]) {
      const args = { ...RESERVA_OK, walkIn: true, [field]: undefined };
      expect(ReservarCitaArgs.safeParse(args).success).toBe(false);
      expect(validateArgs("reservarCita", args).ok).toBe(false);
    }
  });

  test.each(casos)("%s", (_titulo, herramienta, args, debePasar) => {
    const v = validateArgs(herramienta, args);
    expect(v.ok).toBe(debePasar);
  });

  test("una herramienta inexistente dice unknown_tool", () => {
    const v = validateArgs("borrarTodo", {});
    expect(v).toMatchObject({ ok: false, output: { error: "unknown_tool" } });
  });
});

describe("executeTool", () => {
  beforeEach(() => resetDb());

  test("si la validación falla, no llega al servicio: no se crea ninguna cita", async () => {
    const out = await executeTool(SHOP, "reservarCita", {
      ...RESERVA_OK,
      clientPhone: "12345",
    });

    expect(out).toMatchObject({ error: "invalid_arguments" });
    expect(await countAppointments()).toBe(0);
  });
});
