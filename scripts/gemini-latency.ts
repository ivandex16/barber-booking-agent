// Mide cuánto tarda Gemini en responder, SIN reintentos, para cada modelo del .env.
// Uso: npx tsx --env-file=.env scripts/gemini-latency.ts
// Sirve para saber si la demora del agente es del modelo (saturado/lento) o de nuestro código.
// No imprime la clave.

import { GoogleGenAI } from "@google/genai";

const apiKey = process.env.GEMINI_API_KEY;
if (!apiKey) {
  console.error("Falta GEMINI_API_KEY en .env");
  process.exit(1);
}
const models = [process.env.GEMINI_MODEL || "gemini-3.8-flash", process.env.GEMINI_FALLBACK_MODEL].filter(Boolean) as string[];
const ai = new GoogleGenAI({ apiKey }); // sin retryOptions: cada error se ve tal cual

for (const model of models) {
  for (let i = 1; i <= 3; i++) {
    const t = Date.now();
    try {
      const r = await ai.models.generateContent({ model, contents: "Responde solo: ok" });
      const u = r.usageMetadata;
      console.log(`${model} #${i}: ${Date.now() - t} ms  (salida ${u?.candidatesTokenCount ?? "?"} tokens, razonamiento ${u?.thoughtsTokenCount ?? 0})`);
    } catch (err) {
      const e = err as { status?: number; message?: string };
      console.log(`${model} #${i}: ERROR ${e.status ?? ""} ${String(e.message).slice(0, 150)} (${Date.now() - t} ms)`);
    }
  }
}
