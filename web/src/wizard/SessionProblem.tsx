// Qué ve el cliente si el enlace no sirve. B7 lo pule; aquí ya cubre los casos principales.

import { ApiError } from "../api/client";
import { TopBar } from "../components/TopBar";
import { DEMO_CHAT_URL, whatsappLink } from "../config";

const MESSAGES: Record<string, { title: string; body: string }> = {
  CLIENT_LINK_EXPIRED: { title: "Tu enlace venció", body: "Escribe *mis citas* por WhatsApp y te mandamos otro." },
  NO_CLIENT_TOKEN: { title: "Abre tu enlace", body: "Para ver tus citas, abre el enlace que te enviamos por WhatsApp." },
  NO_TOKEN: { title: "Abre tu enlace", body: "Para reservar, abre el enlace que te enviamos por WhatsApp." },
  SESSION_EXPIRED: { title: "Tu enlace venció", body: "Los enlaces duran 30 minutos. Escríbenos por WhatsApp y te mandamos uno nuevo." },
  SESSION_USED: { title: "Ya reservaste", body: "Este enlace ya se usó para una cita. Si quieres otra, escríbenos por WhatsApp." },
  SESSION_NOT_FOUND: { title: "Enlace no válido", body: "Revisa que hayas abierto el enlace completo que te enviamos por WhatsApp." },
  NETWORK: { title: "Sin conexión", body: "No pudimos conectarnos. Revisa tu internet e inténtalo de nuevo." },
};

export function SessionProblem({ error, onRetry, clientLink = false }: { clientLink?: boolean; error: unknown | "NO_TOKEN"; onRetry?: () => void }) {
  const code = error === "NO_TOKEN" ? "NO_TOKEN" : error instanceof ApiError && error.status < 500 ? error.code : "NETWORK";
  const msg = MESSAGES[clientLink && code === "NO_TOKEN" ? "NO_CLIENT_TOKEN" : code] ?? MESSAGES.SESSION_NOT_FOUND!;
  const wa = whatsappLink(clientLink ? "mis citas" : "Hola, necesito un enlace nuevo para reservar");

  return (
    <div className="flex min-h-dvh flex-col">
      <TopBar />
      <main className="flex flex-1 flex-col justify-center gap-4 px-5">
        <h1 className="font-heading text-2xl leading-[0.95] uppercase">{msg.title}</h1>
        <p className="text-muted">{msg.body}</p>
        {import.meta.env.DEV && !clientLink && code === "NO_TOKEN" && (
          <p className="text-sm text-muted">Desarrollo: prueba con <a className="text-accent underline" href="?t=demo">?t=demo</a>.</p>
        )}
      </main>
      <div className="flex flex-col gap-3 px-5 pb-6">
        {DEMO_CHAT_URL && code !== "NETWORK" && (
          // Demo del portafolio: quien llega sin enlace puede probar el chat que lo genera.
          <a
            href={DEMO_CHAT_URL}
            className="rounded-[var(--radius-md)] bg-accent px-5 py-4 text-center font-bold text-on-accent hover:bg-accent-strong"
          >
            Probar el chat de WhatsApp (demo)
          </a>
        )}
        {code === "NETWORK" && onRetry && (
          <button type="button" onClick={onRetry} className="rounded-[var(--radius-md)] border border-border bg-surface px-5 py-4 font-bold">
            Reintentar
          </button>
        )}
        {wa && (
          <a href={wa} className="text-center text-sm font-semibold text-accent">
            Escribir por WhatsApp
          </a>
        )}
      </div>
    </div>
  );
}
