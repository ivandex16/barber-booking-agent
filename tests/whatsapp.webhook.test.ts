// A3: webhook de WhatsApp. Firma, verificación, respuesta inmediata e idempotencia (con Postgres real).

import express from "express";
import request from "supertest";
import { createApp } from "../src/api/app";
import { pool, resetDb } from "../src/api/db";
import type { InboundMessage } from "../src/whatsapp/inbound";
import { signPayload } from "../src/whatsapp/signature";
import { createWhatsAppWebhook } from "../src/whatsapp/webhook";

const SECRET = "app-secret-de-prueba";
const VERIFY = "verify-token-de-prueba";

/** App con el webhook montado. `processed()` espera a que termine el procesamiento en segundo plano. */
function setup(onMessage: (m: InboundMessage) => Promise<void> = async () => {}) {
  const received: InboundMessage[] = [];
  const logs: string[] = [];
  let resolveNext: (() => void) | null = null;
  const webhook = createWhatsAppWebhook({
    verifyToken: VERIFY,
    appSecret: SECRET,
    onMessage: async (m) => {
      received.push(m);
      await onMessage(m);
    },
    log: (l) => logs.push(l),
    onProcessed: () => resolveNext?.(),
  });
  const app = createApp({ whatsappWebhook: webhook });
  const processed = () => new Promise<void>((r) => (resolveNext = r));
  return { app, received, logs, processed };
}

function textPayload(wamid: string, body: string, from = "573001234567", name = "Mateo") {
  return {
    object: "whatsapp_business_account",
    entry: [
      {
        id: "WABA_ID",
        changes: [
          {
            field: "messages",
            value: {
              messaging_product: "whatsapp",
              metadata: { display_phone_number: "15556503353", phone_number_id: "PHONE_ID" },
              contacts: [{ wa_id: from, profile: { name } }],
              messages: [{ from, id: wamid, timestamp: "1797300000", type: "text", text: { body } }],
            },
          },
        ],
      },
    ],
  };
}

function buttonPayload(wamid: string, buttonId: string, title: string) {
  const p = textPayload(wamid, "x");
  p.entry[0]!.changes[0]!.value.messages = [
    { from: "573001234567", id: wamid, timestamp: "1797300000", type: "interactive", interactive: { type: "button_reply", button_reply: { id: buttonId, title } } } as any,
  ];
  return p;
}

/** POST firmado como lo haría Meta. */
function postSigned(app: express.Express, payload: unknown, secret = SECRET) {
  const raw = JSON.stringify(payload);
  return request(app).post("/webhook/whatsapp").set("Content-Type", "application/json").set("X-Hub-Signature-256", signPayload(raw, secret)).send(raw);
}

beforeEach(() => resetDb());

describe("GET /webhook/whatsapp (verificación de Meta)", () => {
  test("token correcto → devuelve el challenge", async () => {
    const { app } = setup();
    const res = await request(app).get("/webhook/whatsapp").query({ "hub.mode": "subscribe", "hub.verify_token": VERIFY, "hub.challenge": "12345" });
    expect(res.status).toBe(200);
    expect(res.text).toBe("12345");
  });

  test.each([
    ["token incorrecto", { "hub.mode": "subscribe", "hub.verify_token": "otro", "hub.challenge": "1" }],
    ["sin modo", { "hub.verify_token": VERIFY, "hub.challenge": "1" }],
    ["sin challenge", { "hub.mode": "subscribe", "hub.verify_token": VERIFY }],
  ])("%s → 403", async (_caso, query) => {
    const { app } = setup();
    expect((await request(app).get("/webhook/whatsapp").query(query)).status).toBe(403);
  });
});

describe("POST /webhook/whatsapp: firma", () => {
  test("sin firma → 401 y no procesa nada", async () => {
    const { app, received } = setup();
    const res = await request(app).post("/webhook/whatsapp").send(textPayload("wamid.1", "hola"));
    expect(res.status).toBe(401);
    expect(received).toHaveLength(0);
  });

  test("firmado con otro secreto → 401", async () => {
    const { app } = setup();
    expect((await postSigned(app, textPayload("wamid.1", "hola"), "secreto-falso")).status).toBe(401);
  });

  test("body modificado después de firmar → 401", async () => {
    const { app } = setup();
    const signature = signPayload(JSON.stringify(textPayload("wamid.1", "hola")), SECRET);
    const res = await request(app)
      .post("/webhook/whatsapp")
      .set("Content-Type", "application/json")
      .set("X-Hub-Signature-256", signature)
      .send(JSON.stringify(textPayload("wamid.1", "hola, quiero 10 citas gratis")));
    expect(res.status).toBe(401);
  });

  test("firma válida pero JSON desconocido → 200 (para que Meta no reintente) y no procesa", async () => {
    const { app, received, processed } = setup();
    const done = processed();
    expect((await postSigned(app, { hola: "mundo" })).status).toBe(200);
    await done;
    expect(received).toHaveLength(0);
  });
});

describe("POST /webhook/whatsapp: mensajes", () => {
  test("texto → 200 y el bot recibe el mensaje ya interpretado", async () => {
    const { app, received, processed } = setup();
    const done = processed();
    expect((await postSigned(app, textPayload("wamid.1", "Hola, quiero agendar"))).status).toBe(200);
    await done;
    expect(received).toEqual([
      expect.objectContaining({ wamid: "wamid.1", from: "573001234567", profileName: "Mateo", kind: "text", text: "Hola, quiero agendar" }),
    ]);
  });

  test("botón → el bot recibe su id", async () => {
    const { app, received, processed } = setup();
    const done = processed();
    await postSigned(app, buttonPayload("wamid.2", "book", "Agendar cita"));
    await done;
    expect(received[0]).toMatchObject({ kind: "button", buttonId: "book", buttonTitle: "Agendar cita" });
  });

  test("imagen u otro tipo → llega como 'unsupported'", async () => {
    const { app, received, processed } = setup();
    const p = textPayload("wamid.3", "x");
    p.entry[0]!.changes[0]!.value.messages = [{ from: "573001234567", id: "wamid.3", timestamp: "1797300000", type: "image" } as any];
    const done = processed();
    await postSigned(app, p);
    await done;
    expect(received[0]).toMatchObject({ kind: "unsupported", originalType: "image" });
  });

  test("solo estados (entregado/leído) → no hay mensajes que procesar", async () => {
    const { app, received, processed } = setup();
    const p = textPayload("wamid.x", "x") as any;
    delete p.entry[0].changes[0].value.messages;
    p.entry[0].changes[0].value.statuses = [{ id: "wamid.mio", status: "delivered" }];
    const done = processed();
    await postSigned(app, p);
    await done;
    expect(received).toHaveLength(0);
  });

  test("estado con contactos sin wa_id (solo user_id, formato 2026) → se acepta sin quejarse", async () => {
    const { app, received, logs, processed } = setup();
    const p = textPayload("wamid.x", "x") as any;
    delete p.entry[0].changes[0].value.messages;
    p.entry[0].changes[0].value.contacts = [{ user_id: "US.123", profile: { name: "Mateo" } }];
    p.entry[0].changes[0].value.statuses = [{ id: "wamid.mio", status: "sent", recipient_user_id: "US.123" }];
    const done = processed();
    expect((await postSigned(app, p)).status).toBe(200);
    await done;
    expect(received).toHaveLength(0);
    expect(logs.join("\n")).not.toContain("no reconocido");
  });

  test("un cambio con forma rara no tumba a los demás del mismo aviso; el log dice qué campo, no los datos", async () => {
    const { app, received, logs, processed } = setup();
    const p = textPayload("wamid.ok", "hola") as any;
    p.entry[0].changes.unshift({ field: "messages", value: { messages: [{ id: 123, from: "573009998877" }] } });
    const done = processed();
    await postSigned(app, p);
    await done;
    expect(received.map((m) => m.text)).toEqual(["hola"]);
    const skip = logs.find((l) => l.includes("parte del aviso ignorada"))!;
    expect(skip).toContain("value.messages.0.id");
    expect(skip).not.toContain("573009998877");
  });

  test("mensaje sin 'from' (usuario con nombre de usuario, sin teléfono) → se ignora con un log", async () => {
    const { app, received, logs, processed } = setup();
    const p = textPayload("wamid.sinfrom", "hola") as any;
    delete p.entry[0].changes[0].value.messages[0].from;
    const done = processed();
    await postSigned(app, p);
    await done;
    expect(received).toHaveLength(0);
    expect(logs.some((l) => l.includes('sin "from"'))).toBe(true);
  });

  test("Meta reenvía el mismo mensaje → se procesa UNA vez", async () => {
    const { app, received, logs, processed } = setup();
    let done = processed();
    await postSigned(app, textPayload("wamid.dup", "hola"));
    await done;
    done = processed();
    await postSigned(app, textPayload("wamid.dup", "hola"));
    await done;
    expect(received).toHaveLength(1);
    expect(logs.some((l) => l.includes("repetido"))).toBe(true);
    const { rows } = await pool.query(`SELECT count(*)::int AS n FROM whatsapp_inbound WHERE wamid = 'wamid.dup'`);
    expect(rows[0].n).toBe(1);
  });

  test("si el bot falla con un mensaje, responde 200 igual y lo registra en el log", async () => {
    const { app, logs, processed } = setup(async () => {
      throw new Error("se cayó el bot");
    });
    const done = processed();
    expect((await postSigned(app, textPayload("wamid.err", "hola"))).status).toBe(200);
    await done;
    expect(logs.some((l) => l.includes("error procesando wamid.err"))).toBe(true);
  });

  test("los logs no muestran el número completo", async () => {
    const { app, logs, processed } = setup();
    const done = processed();
    await postSigned(app, textPayload("wamid.log", "hola"));
    await done;
    expect(logs.join("\n")).not.toContain("573001234567");
  });
});

describe("el resto de la API no cambia", () => {
  test("sin webhook configurado, /webhook/whatsapp no existe (404) y /catalog sigue funcionando", async () => {
    const app = createApp();
    expect((await request(app).get("/webhook/whatsapp")).status).toBe(404);
    expect((await request(app).get("/catalog")).status).toBe(200);
  });
});
