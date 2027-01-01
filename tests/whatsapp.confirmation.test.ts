// A5: confirmación por WhatsApp al reservar desde la web.

import request from "supertest";
import type { AppointmentView } from "../src/api/booking.service";
import { createApp } from "../src/api/app";
import { pool, resetDb } from "../src/api/db";
import { crearSesion, FALLBACK_CLIENT_NAME } from "../src/api/sessions.service";
import { todayInBogota, weekdayOf } from "../src/api/time";
import type { BarbershopInfo } from "../src/whatsapp/bot";
import {
  confirmationText,
  createBookingNotifier,
  formatCop,
  formatDay,
  formatTime,
} from "../src/whatsapp/confirmation";
import { filoShopId } from "./setup/shop";

let SHOP: string; // la barbería de la demo ('filo')
beforeAll(async () => {
  SHOP = await filoShopId();
});

const shop: BarbershopInfo = { name: "Filo Barber Club", address: "Calle 30 # 8-15", hours: "Martes a sábado" };

const cita: AppointmentView = {
  offer: null,
  id: "A001",
  barber: "Carlos",
  barberPhotoUrl: "/img/barbers/carlos.webp",
  service: "Corte",
  priceCOP: 25000,
  clientName: "Mateo Pérez",
  clientPhone: "3001234567",
  start: "2026-12-15T14:30:00-05:00",
  end: "2026-12-15T15:00:00-05:00",
  status: "booked",
};

describe("formato del mensaje", () => {
  test.each([
    ["2026-12-15T10:00:00-05:00", "Martes 15 de diciembre"],
    ["2026-01-03T10:00:00-05:00", "Sábado 3 de enero"],
    ["2026-07-01T10:00:00-05:00", "Miércoles 1 de julio"],
  ])("formatDay(%s) → %s", (iso, esperado) => {
    expect(formatDay(iso)).toBe(esperado);
  });

  test.each([
    ["2026-12-15T09:00:00-05:00", "9:00 a. m."],
    ["2026-12-15T11:50:00-05:00", "11:50 a. m."],
    ["2026-12-15T12:00:00-05:00", "12:00 p. m."],
    ["2026-12-15T14:30:00-05:00", "2:30 p. m."],
    ["2026-12-15T00:05:00-05:00", "12:05 a. m."],
  ])("formatTime(%s) → %s", (iso, esperado) => {
    expect(formatTime(iso)).toBe(esperado);
  });

  test.each([
    [25000, "$25.000"],
    [900, "$900"],
    [1250000, "$1.250.000"],
  ])("formatCop(%d) → %s", (valor, esperado) => {
    expect(formatCop(valor)).toBe(esperado);
  });

  test("lleva primer nombre, servicio, barbero, fecha, hora, precio, dirección y código", () => {
    const text = confirmationText(cita, shop);
    expect(text).toContain("*¡Listo, Mateo!*");
    expect(text).toContain("*Corte* con Carlos");
    expect(text).toContain("Martes 15 de diciembre");
    expect(text).toContain("2:30 p. m. – 3:00 p. m.");
    expect(text).toContain("$25.000");
    expect(text).toContain("Filo Barber Club · Calle 30 # 8-15");
    expect(text).toContain("*A001*");
    expect(text.split("\n").at(-1)).toBe("¿Necesitas cambiarla o cancelarla? Escribe *mis citas*.");
  });

  test("sin nombre de perfil no saluda a 'Cliente'", () => {
    const text = confirmationText({ ...cita, clientName: FALLBACK_CLIENT_NAME }, shop);
    expect(text).toContain("*¡Listo!*");
    expect(text).not.toContain("Cliente");
  });
});

describe("createBookingNotifier", () => {
  const card = { kind: "stamps" as const, name: "Visitas", promotionId: "p", summary: "", stamps: 4, needed: 6,
    rewardOn: "next" as const, rewardSummary: "50 %", ready: false, stampsExpiryMode: "each" as const, expiresOn: null };

  test("el avance llega tanto al texto como al pie de la imagen", async () => {
    const sendText = jest.fn();
    const sendImage = jest.fn();
    const uploadMedia = jest.fn().mockResolvedValue({ mediaId: "img" });
    const clientCard = jest.fn(async () => [card]);
    const deps = { shop, clientCard, wa: { sendText, sendImage, uploadMedia }, log: () => {} };
    await createBookingNotifier(deps)(cita);
    await createBookingNotifier({ ...deps, renderCard: async () => new Uint8Array() })(cita);
    expect(clientCard).toHaveBeenCalledWith(cita.clientPhone);
    expect(sendText.mock.calls[0][0].body).toContain("🎟️ Llevas 4 de 6 sellos.");
    expect(sendImage.mock.calls[0][0].caption).toBe(sendText.mock.calls[0][0].body);
  });

  test("el premio puede usarse al completar o con tarjeta llena si aplica a la cita", async () => {
    const sendText = jest.fn();
    const clientCard = jest.fn().mockResolvedValueOnce([{ ...card, stamps: 5, rewardOn: "completing" }])
      .mockResolvedValue([{ ...card, stamps: 6, ready: true }]);
    const eligibleRewards = jest.fn().mockResolvedValueOnce(["p"]).mockResolvedValueOnce(["p"]).mockResolvedValue([]);
    const notify = createBookingNotifier({ shop, clientCard, eligibleRewards, wa: { sendText }, log: () => {} });
    for (let i = 0; i < 3; i++) await notify(cita);
    expect(sendText.mock.calls.map(([m]) => m.body.includes("🎟️ En esta visita puedes usar tu premio."))).toEqual([true, true, false]);
  });

  test("sin avance, con error o con demora se confirma igual", async () => {
    const sendText = jest.fn();
    const clientCard = jest.fn().mockResolvedValueOnce([]).mockRejectedValueOnce(new Error()).mockReturnValueOnce(new Promise(() => {}));
    const notify = createBookingNotifier({ shop, clientCard, wa: { sendText }, log: () => {} });
    for (let i = 0; i < 3; i++) await notify(cita);
    expect(sendText).toHaveBeenCalledTimes(3);
    for (const [m] of sendText.mock.calls) expect(m.body).toBe(confirmationText(cita, shop));
  });

  test("manda el texto al número de WhatsApp (57…) del cliente", async () => {
    const sendText = jest.fn().mockResolvedValue({ messageId: "wamid.1" });
    await createBookingNotifier({ wa: { sendText }, shop, log: () => {} })(cita);
    expect(sendText).toHaveBeenCalledWith({ to: "573001234567", body: confirmationText(cita, shop) });
  });

  test("si WhatsApp falla, no lanza: solo lo registra sin el celular completo", async () => {
    const lines: string[] = [];
    const sendText = jest.fn().mockRejectedValue(new Error("Meta caído"));
    await expect(createBookingNotifier({ wa: { sendText }, shop, log: (l) => lines.push(l) })(cita)).resolves.toBeUndefined();
    expect(lines.join("\n")).toContain("Meta caído");
    expect(lines.join("\n")).not.toContain("3001234567");
  });
});

describe("createBookingNotifier con tarjeta (A6)", () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
  const waFake = () => ({
    sendText: jest.fn().mockResolvedValue({ messageId: "t" }),
    uploadMedia: jest.fn().mockResolvedValue({ mediaId: "MEDIA_1" }),
    sendImage: jest.fn().mockResolvedValue({ messageId: "i" }),
  });

  test("render → subir → imagen con el resumen como pie de foto (y no manda texto aparte)", async () => {
    const wa = waFake();
    const renderCard = jest.fn().mockResolvedValue(png);
    await createBookingNotifier({ wa, shop, renderCard, log: () => {} })(cita);
    expect(renderCard).toHaveBeenCalledWith(cita, shop);
    expect(wa.uploadMedia).toHaveBeenCalledWith({ data: png, mimeType: "image/png", filename: "cita-A001.png" });
    expect(wa.sendImage).toHaveBeenCalledWith({ to: "573001234567", mediaId: "MEDIA_1", caption: confirmationText(cita, shop) });
    expect(wa.sendText).not.toHaveBeenCalled();
  });

  test.each([
    ["el render", (wa: ReturnType<typeof waFake>, r: jest.Mock) => r.mockRejectedValue(new Error("fuente rota"))],
    ["la subida", (wa: ReturnType<typeof waFake>) => wa.uploadMedia.mockRejectedValue(new Error("413"))],
    ["el envío de la imagen", (wa: ReturnType<typeof waFake>) => wa.sendImage.mockRejectedValue(new Error("131053"))],
  ])("si falla %s, se manda el texto de siempre", async (_caso, romper) => {
    const wa = waFake();
    const renderCard = jest.fn().mockResolvedValue(png);
    romper(wa, renderCard);
    await createBookingNotifier({ wa, shop, renderCard, log: () => {} })(cita);
    expect(wa.sendText).toHaveBeenCalledWith({ to: "573001234567", body: confirmationText(cita, shop) });
  });
});

// ---------------------------------------------------------------------------
// Integración con la API (Postgres)
// ---------------------------------------------------------------------------

function proximoMartes(): string {
  let d = new Date(`${todayInBogota()}T12:00:00Z`);
  do d = new Date(d.getTime() + 86_400_000);
  while (weekdayOf(d.toISOString().slice(0, 10)) !== 2);
  return d.toISOString().slice(0, 10);
}
const cuerpo = { barberId: "carlos", serviceId: "corte", start: `${proximoMartes()}T10:00:00-05:00` };

/** Una app cuyo onSessionBooked avisa por una promesa, para poder esperarlo en la prueba. */
function appConHook(impl: (a: AppointmentView) => Promise<void> = async () => {}) {
  let resolve!: (a: AppointmentView) => void;
  const called = new Promise<AppointmentView>((r) => (resolve = r));
  const hook = jest.fn(async (a: AppointmentView) => {
    resolve(a);
    await impl(a);
  });
  return { app: createApp({ onSessionBooked: hook }), hook, called };
}

describe("API: POST /sessions/:token/appointments avisa a WhatsApp", () => {
  beforeEach(() => resetDb());

  test("reserva con enlace → 201 y luego se llama onSessionBooked con la cita", async () => {
    const { app, called } = appConHook();
    const { token } = await crearSesion(SHOP, { clientPhone: "3001234567", clientName: "Mateo" });
    const res = await request(app).post(`/sessions/${token}/appointments`).send(cuerpo);
    expect(res.status).toBe(201);
    const appt = await called;
    expect(appt).toMatchObject({ id: res.body.id, clientPhone: "3001234567", clientName: "Mateo", barber: "Carlos" });
  });

  test("si el aviso falla, la reserva igual queda (201 y en la base)", async () => {
    const spy = jest.spyOn(console, "error").mockImplementation(() => {});
    const { app, called } = appConHook(async () => {
      throw new Error("WhatsApp caído");
    });
    const { token } = await crearSesion(SHOP, { clientPhone: "3001234567", clientName: "Mateo" });
    const res = await request(app).post(`/sessions/${token}/appointments`).send(cuerpo);
    expect(res.status).toBe(201);
    await called;
    await new Promise((r) => setTimeout(r, 20));
    const { rows } = await pool.query(`SELECT count(*)::int AS n FROM appointments`);
    expect(rows[0].n).toBe(1);
    spy.mockRestore();
  });

  test("hora ocupada (409) → no se avisa", async () => {
    const { app, hook } = appConHook();
    const s1 = await crearSesion(SHOP, { clientPhone: "3001234567", clientName: "Mateo" });
    const s2 = await crearSesion(SHOP, { clientPhone: "3009998877", clientName: "Ana" });
    await request(app).post(`/sessions/${s1.token}/appointments`).send(cuerpo).expect(201);
    await new Promise((r) => setTimeout(r, 50)); // el aviso de la primera reserva llega un poco después
    hook.mockClear();
    await request(app).post(`/sessions/${s2.token}/appointments`).send(cuerpo).expect(409);
    await new Promise((r) => setTimeout(r, 50));
    expect(hook).not.toHaveBeenCalled();
  });
});
