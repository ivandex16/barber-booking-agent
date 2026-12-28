// Pruebas del servidor MCP: un cliente MCP real (del mismo SDK) habla con el servidor
// en memoria, sin abrir procesos ni stdio. Los datos van a barberia_test.

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { resetDb } from "../src/api/db";
import { todayInBogota, weekdayOf } from "../src/api/time";
import { createMcpServer, DESCRIPTIONS } from "../src/mcp/server";

let client: Client;

beforeAll(async () => {
  const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
  await createMcpServer().connect(serverSide);
  client = new Client({ name: "test-client", version: "0.0.0" });
  await client.connect(clientSide);
});
afterAll(() => client.close());
beforeEach(() => resetDb());

function proximoMartes(): string {
  let d = new Date(`${todayInBogota()}T12:00:00Z`);
  do d = new Date(d.getTime() + 86_400_000);
  while (weekdayOf(d.toISOString().slice(0, 10)) !== 2);
  return d.toISOString().slice(0, 10);
}
const MARTES = proximoMartes();

/** Llama una herramienta y devuelve el JSON que mandó el servidor. */
async function llamar(name: string, args: Record<string, unknown>) {
  const res = await client.callTool({ name, arguments: args });
  const text = (res.content as { type: string; text: string }[])[0]!.text;
  return { isError: res.isError, text };
}

test("publica las 5 herramientas con su esquema", async () => {
  const { tools } = await client.listTools();
  expect(tools.map((t) => t.name).sort()).toEqual(
    ["cancelarCita", "listarBarberosYServicios", "listarHorarios", "misCitas", "reservarCita"],
  );
  const reservar = tools.find((t) => t.name === "reservarCita")!;
  expect(Object.keys(reservar.inputSchema.properties ?? {})).toEqual(
    expect.arrayContaining(["barberId", "serviceId", "start", "clientName", "clientPhone"]),
  );
});

test("solo las herramientas de lectura dicen readOnlyHint", async () => {
  const { tools } = await client.listTools();
  const soloLectura = tools.filter((t) => t.annotations?.readOnlyHint).map((t) => t.name).sort();
  expect(soloLectura).toEqual(["listarBarberosYServicios", "listarHorarios", "misCitas"]);
});

test("todas las herramientas tienen descripción (no quedó ningún TODO)", () => {
  for (const [name, text] of Object.entries(DESCRIPTIONS)) {
    expect({ name, todo: text.includes("TODO") }).toEqual({ name, todo: false });
    expect(text.length).toBeGreaterThan(40);
  }
});

test("reservarCita válida crea A001", async () => {
  const res = await llamar("reservarCita", {
    barberId: "carlos",
    serviceId: "corte",
    start: `${MARTES}T10:00:00-05:00`,
    clientName: "Cliente Demo",
    clientPhone: "3001234567",
  });
  expect(res.isError).toBe(false);
  expect(JSON.parse(res.text)).toMatchObject({ ok: true, data: { id: "A001", status: "booked" } });
});

test("reservarCita exige celular aunque se envíe walkIn", async () => {
  const res = await llamar("reservarCita", {
    barberId: "carlos", serviceId: "corte", start: `${MARTES}T10:00:00-05:00`, clientName: "Ana", walkIn: true,
  });
  expect(res.isError).toBe(true);
  expect(res.text).toContain("clientPhone");
});

test("argumentos inválidos: Zod los rechaza antes del servicio", async () => {
  const res = await llamar("listarHorarios", { barberId: "carlos", serviceId: "corte", date: "mañana" });
  expect(res.isError).toBe(true);
  expect(res.text).toContain("date");
});

test("error del negocio (cita que no existe) llega como isError con el código", async () => {
  const res = await llamar("cancelarCita", { appointmentId: "A999" });
  expect(res.isError).toBe(true);
  expect(JSON.parse(res.text)).toMatchObject({ ok: false, code: "NOT_FOUND" });
});
