// A2: cliente de WhatsApp. Usa un fetch FALSO: nunca se llama a Meta ni se necesita token real.
// Se comprueba el JSON exacto que se enviaría, la validación de límites y los reintentos.

import { createWhatsAppClient, loadWhatsAppConfig, WhatsAppApiError } from "../src/whatsapp/client";
import { fromWhatsAppId, maskPhone, toWhatsAppId } from "../src/whatsapp/phone";

const TO = "573001234567";
const config = { token: "TOKEN_DE_PRUEBA", phoneNumberId: "1234567890", apiVersion: "v27.0" };

/** fetch falso: devuelve las respuestas en orden y guarda lo que se le pidió. */
function fakeFetch(...responses: Array<{ status: number; body: unknown } | Error>) {
  const calls: Array<{ url: string; init: RequestInit; body: any }> = [];
  const fn = jest.fn(async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init!, body: JSON.parse(String(init!.body)) });
    const next = responses.shift();
    if (!next) throw new Error("fakeFetch: no quedan respuestas");
    if (next instanceof Error) throw next;
    return new Response(JSON.stringify(next.body), { status: next.status, headers: { "Content-Type": "application/json" } });
  });
  return { fetch: fn as unknown as typeof fetch, calls };
}
const ok = (id = "wamid.ABC") => ({ status: 200, body: { messaging_product: "whatsapp", messages: [{ id }] } });
const metaError = (status: number, code: number, message = "error") => ({
  status,
  body: { error: { message, code, fbtrace_id: "trace123" } },
});
const client = (f: ReturnType<typeof fakeFetch>) => createWhatsAppClient(config, { fetch: f.fetch, retryDelayMs: 1, log: () => {} });

describe("phone", () => {
  test.each([
    ["3001234567", "573001234567"],
    ["3219998877", "573219998877"],
  ])("toWhatsAppId(%s) = %s", (local, wa) => expect(toWhatsAppId(local)).toBe(wa));

  test.each(["300123456", "2001234567", "573001234567", "+573001234567"])("toWhatsAppId rechaza %s", (bad) => {
    expect(() => toWhatsAppId(bad)).toThrow("Celular colombiano inválido");
  });

  test.each([
    ["573001234567", "3001234567"],
    ["+57 300 123 4567", "3001234567"],
    ["57-300-123-4567", "3001234567"],
    ["14155550123", null], // número de EE. UU.
    ["5760123456", null], // fijo colombiano, no celular
    ["abc", null],
  ])("fromWhatsAppId(%s) = %s", (wa, local) => expect(fromWhatsAppId(wa)).toBe(local));

  test("maskPhone no deja ver el número completo", () => {
    expect(maskPhone("573001234567")).toBe("57******4567");
  });
});

describe("loadWhatsAppConfig", () => {
  test("dice qué variables faltan", () => {
    expect(() => loadWhatsAppConfig({})).toThrow("WHATSAPP_TOKEN, WHATSAPP_PHONE_NUMBER_ID");
  });
  test("usa v27.0 si no se indica versión", () => {
    expect(loadWhatsAppConfig({ WHATSAPP_TOKEN: "t", WHATSAPP_PHONE_NUMBER_ID: "1" }).apiVersion).toBe("v27.0");
  });
});

describe("lo que se envía a Meta", () => {
  test("texto: URL, token en la cabecera y cuerpo exacto", async () => {
    const f = fakeFetch(ok("wamid.1"));
    const res = await client(f).sendText({ to: TO, body: "Hola" });

    expect(res).toEqual({ messageId: "wamid.1" });
    expect(f.calls[0]!.url).toBe("https://graph.facebook.com/v27.0/1234567890/messages");
    expect((f.calls[0]!.init.headers as Record<string, string>).Authorization).toBe("Bearer TOKEN_DE_PRUEBA");
    expect(f.calls[0]!.body).toEqual({
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: TO,
      type: "text",
      text: { body: "Hola", preview_url: false },
    });
  });

  test("botones de respuesta", async () => {
    const f = fakeFetch(ok());
    await client(f).sendButtons({
      to: TO,
      body: "¿En qué te ayudamos?",
      footer: "Filo Barber Club",
      buttons: [
        { id: "book", title: "Agendar cita" },
        { id: "location", title: "Ver ubicación" },
      ],
    });
    expect(f.calls[0]!.body.interactive).toEqual({
      type: "button",
      body: { text: "¿En qué te ayudamos?" },
      footer: { text: "Filo Barber Club" },
      action: {
        buttons: [
          { type: "reply", reply: { id: "book", title: "Agendar cita" } },
          { type: "reply", reply: { id: "location", title: "Ver ubicación" } },
        ],
      },
    });
  });

  test("botón con enlace (cta_url)", async () => {
    const f = fakeFetch(ok());
    await client(f).sendCtaUrl({ to: TO, body: "Elige barbero, servicio y hora:", buttonText: "Reservar", url: "https://filo.example/reservar?t=abc" });
    expect(f.calls[0]!.body.interactive).toEqual({
      type: "cta_url",
      body: { text: "Elige barbero, servicio y hora:" },
      action: { name: "cta_url", parameters: { display_text: "Reservar", url: "https://filo.example/reservar?t=abc" } },
    });
  });

  test("imagen por enlace con texto", async () => {
    const f = fakeFetch(ok());
    await client(f).sendImage({ to: TO, link: "https://filo.example/cita.png", caption: "Tu cita" });
    expect(f.calls[0]!.body).toMatchObject({ type: "image", image: { link: "https://filo.example/cita.png", caption: "Tu cita" } });
  });

  test("plantilla", async () => {
    const f = fakeFetch(ok());
    await client(f).sendTemplate({ to: TO, name: "hello_world", language: "en_US" });
    expect(f.calls[0]!.body).toMatchObject({ type: "template", template: { name: "hello_world", language: { code: "en_US" } } });
  });
});

describe("validación antes de enviar (no llega a Meta)", () => {
  test.each([
    ["destino con +", () => ({ to: "+573001234567", body: "x", buttons: [{ id: "a", title: "A" }] })],
    ["título de botón de 21 caracteres", () => ({ to: TO, body: "x", buttons: [{ id: "a", title: "x".repeat(21) }] })],
    ["4 botones", () => ({ to: TO, body: "x", buttons: ["a", "b", "c", "d"].map((id) => ({ id, title: id })) })],
    ["ids repetidos", () => ({ to: TO, body: "x", buttons: [{ id: "a", title: "A" }, { id: "a", title: "B" }] })],
    ["cuerpo de 1.025 caracteres", () => ({ to: TO, body: "x".repeat(1025), buttons: [{ id: "a", title: "A" }] })],
  ])("botones: %s", async (_caso, make) => {
    const f = fakeFetch();
    await expect(client(f).sendButtons(make() as any)).rejects.toThrow();
    expect(f.fetch).not.toHaveBeenCalled();
  });

  test.each([
    ["texto del botón de 21 caracteres", { buttonText: "x".repeat(21), url: "https://a.co" }],
    ["URL que no es http(s)", { buttonText: "Reservar", url: "javascript:alert(1)" }],
  ])("enlace: %s", async (_caso, extra) => {
    const f = fakeFetch();
    await expect(client(f).sendCtaUrl({ to: TO, body: "x", ...extra })).rejects.toThrow();
    expect(f.fetch).not.toHaveBeenCalled();
  });

  test("imagen sin link ni mediaId", async () => {
    const f = fakeFetch();
    await expect(client(f).sendImage({ to: TO })).rejects.toThrow("link o mediaId");
    expect(f.fetch).not.toHaveBeenCalled();
  });
});

describe("errores y reintentos", () => {
  test("400 de Meta: no se reintenta y trae el código", async () => {
    const f = fakeFetch(metaError(400, 131047, "Re-engagement message"));
    const err = await client(f).sendText({ to: TO, body: "Hola" }).catch((e) => e);
    expect(err).toBeInstanceOf(WhatsAppApiError);
    expect(err).toMatchObject({ status: 400, code: 131047, fbtraceId: "trace123", retryable: false });
    expect(f.fetch).toHaveBeenCalledTimes(1);
  });

  test("500 y luego éxito: reintenta", async () => {
    const f = fakeFetch(metaError(500, 1), ok("wamid.2"));
    await expect(client(f).sendText({ to: TO, body: "Hola" })).resolves.toEqual({ messageId: "wamid.2" });
    expect(f.fetch).toHaveBeenCalledTimes(2);
  });

  test("límite de velocidad (429) y red caída: reintenta", async () => {
    const f = fakeFetch(metaError(429, 130429), new TypeError("fetch failed"), ok());
    await expect(client(f).sendText({ to: TO, body: "Hola" })).resolves.toBeDefined();
    expect(f.fetch).toHaveBeenCalledTimes(3);
  });

  test("se rinde después de 3 intentos", async () => {
    const f = fakeFetch(metaError(503, 1), metaError(503, 1), metaError(503, 1));
    await expect(client(f).sendText({ to: TO, body: "Hola" })).rejects.toMatchObject({ status: 503 });
    expect(f.fetch).toHaveBeenCalledTimes(3);
  });

  test("los logs no muestran el token ni el número completo", async () => {
    const lines: string[] = [];
    const f = fakeFetch(ok());
    await createWhatsAppClient(config, { fetch: f.fetch, log: (l) => lines.push(l) }).sendText({ to: TO, body: "Hola" });
    expect(lines.join("\n")).not.toContain("TOKEN_DE_PRUEBA");
    expect(lines.join("\n")).not.toContain(TO);
    expect(lines.join("\n")).toContain("57******4567");
  });
});

describe("uploadMedia (A6: subir la tarjeta a Meta)", () => {
  const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);

  /** fetch falso para multipart: guarda el FormData tal cual (no es JSON). */
  function fakeUpload(...responses: Array<{ status: number; body: unknown }>) {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fn = jest.fn(async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init! });
      const next = responses.shift()!;
      return new Response(JSON.stringify(next.body), { status: next.status, headers: { "Content-Type": "application/json" } });
    });
    return { fetch: fn as unknown as typeof fetch, calls };
  }

  test("POST multipart a /{phone-number-id}/media con el token y devuelve el id", async () => {
    const f = fakeUpload({ status: 200, body: { id: "MEDIA_123" } });
    const wa = createWhatsAppClient(config, { fetch: f.fetch, retryDelayMs: 1, log: () => {} });
    await expect(wa.uploadMedia({ data: png, mimeType: "image/png", filename: "cita-A001.png" })).resolves.toEqual({
      mediaId: "MEDIA_123",
    });

    const { url, init } = f.calls[0]!;
    expect(url).toBe("https://graph.facebook.com/v27.0/1234567890/media");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer TOKEN_DE_PRUEBA");
    // El Content-Type con el boundary lo pone fetch: si lo fijáramos a mano, Meta no podría leer el archivo.
    expect((init.headers as Record<string, string>)["Content-Type"]).toBeUndefined();
    const form = init.body as FormData;
    expect(form.get("messaging_product")).toBe("whatsapp");
    expect(form.get("type")).toBe("image/png");
    const file = form.get("file") as File;
    expect(file.name).toBe("cita-A001.png");
    expect(new Uint8Array(await file.arrayBuffer())).toEqual(png);
  });

  test("500 y luego éxito: reintenta la subida", async () => {
    const f = fakeUpload({ status: 500, body: { error: { message: "fallo" } } }, { status: 200, body: { id: "M2" } });
    const wa = createWhatsAppClient(config, { fetch: f.fetch, retryDelayMs: 1, log: () => {} });
    await expect(wa.uploadMedia({ data: png, mimeType: "image/png", filename: "a.png" })).resolves.toEqual({ mediaId: "M2" });
    expect(f.calls).toHaveLength(2);
  });

  test("archivo vacío o de más de 5 MB: ni siquiera llega a Meta", async () => {
    const f = fakeUpload();
    const wa = createWhatsAppClient(config, { fetch: f.fetch, retryDelayMs: 1, log: () => {} });
    await expect(wa.uploadMedia({ data: new Uint8Array(0), mimeType: "image/png", filename: "a.png" })).rejects.toThrow("5 MB");
    await expect(
      wa.uploadMedia({ data: new Uint8Array(5 * 1024 * 1024 + 1), mimeType: "image/png", filename: "a.png" }),
    ).rejects.toThrow("5 MB");
    expect(f.calls).toHaveLength(0);
  });

  test("después se manda con sendImage({ mediaId }) y pie de foto", async () => {
    const f = fakeFetch(ok());
    await client(f).sendImage({ to: TO, mediaId: "MEDIA_123", caption: "Tu cita" });
    expect(f.calls[0]!.body).toMatchObject({ type: "image", image: { id: "MEDIA_123", caption: "Tu cita" } });
  });
});
