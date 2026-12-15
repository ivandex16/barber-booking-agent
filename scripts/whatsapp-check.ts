// Diagnóstico de la configuración de WhatsApp: ¿el token sirve y ve el número de WHATSAPP_PHONE_NUMBER_ID?
// No envía mensajes. No imprime el token.
//
//   npx tsx --env-file=.env scripts/whatsapp-check.ts

import { DEFAULT_API_VERSION } from "../src/whatsapp/client";

const token = process.env.WHATSAPP_TOKEN;
const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
const wabaId = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID;
const version = process.env.WHATSAPP_API_VERSION || DEFAULT_API_VERSION;
const graph = (path: string) => `https://graph.facebook.com/${version}/${path}`;

if (!token || !phoneNumberId) {
  console.error("Faltan WHATSAPP_TOKEN o WHATSAPP_PHONE_NUMBER_ID en el .env de la raíz.");
  process.exit(1);
}

async function get(label: string, path: string) {
  let res: Response;
  try {
    // 15 s máximo: si la red o Meta no responden, se dice en vez de quedarse esperando.
    res = await fetch(graph(path), { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(15_000) });
  } catch (err) {
    console.log(`❌ ${label}: sin respuesta de Meta (${(err as Error).name === "TimeoutError" ? "pasaron 15 s" : (err as Error).message})`);
    return false;
  }
  const body = (await res.json().catch(() => ({}))) as Record<string, any>;
  if (res.ok) {
    console.log(`✅ ${label}:`, JSON.stringify(body));
  } else {
    const e = body.error ?? {};
    console.log(`❌ ${label}: HTTP ${res.status} · código ${e.code ?? "?"}${e.error_subcode ? `/${e.error_subcode}` : ""} · ${e.message ?? "sin mensaje"}`);
  }
  return res.ok;
}

console.log(`Versión de la API: ${version}`);
console.log(`Token: ${token.length} caracteres, empieza por "${token.slice(0, 4)}…" (no se muestra completo)`);
console.log(`Phone number ID del .env: ${phoneNumberId}`);
console.log("");

const tokenOk = await get("¿El token es válido? (quién es)", "me?fields=id,name");
await get("Permisos que tiene el token", "me/permissions");
const phoneOk = await get("¿El token ve el número?", `${phoneNumberId}?fields=display_phone_number,verified_name,quality_rating`);
if (wabaId) await get("Números de la cuenta de WhatsApp Business", `${wabaId}/phone_numbers?fields=id,display_phone_number,verified_name`);

console.log("");
if (!tokenOk) console.log("→ El token no sirve: está vencido o se copió incompleto. Genera uno nuevo en 'Paso 1. Pruébala'.");
else if (!phoneOk)
  console.log(
    "→ El token es válido pero no ve ese número. Revisa que WHATSAPP_PHONE_NUMBER_ID sea el 'Identificador del número de teléfono'\n" +
      "  de la página 'Pruébala' (no el número +1 555…, ni el ID de la cuenta). Si coincide, el token no tiene acceso a la cuenta de prueba.",
  );
else console.log("→ Todo bien: ya puedes probar scripts/whatsapp-send.ts.");
