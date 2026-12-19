// Ajustes → WhatsApp (fase 6a): conectar el número de WhatsApp de la barbería.
// Mientras llega el registro con un botón de Meta (fase 6b), el dueño pega el Phone number ID y un token
// de su app de Meta. La API los verifica con Meta antes de guardarlos y el token nunca vuelve aquí.

import { CircleCheck, MessageCircle, TriangleAlert } from "lucide-react";
import { useState, type FormEvent } from "react";
import { ConnectWhatsAppBody, type WhatsAppStatus } from "@contract";
import { useConnectWhatsApp, useDisconnectWhatsApp, useWhatsApp } from "./hooks";
import { Badge, Button, Card, Field, FormError, Skeleton } from "./ui";

export function WhatsAppCard({ slug, canEdit }: { slug: string; canEdit: boolean }) {
  const status = useWhatsApp(slug);
  const [editing, setEditing] = useState(false);
  const [confirmOff, setConfirmOff] = useState(false);
  const disconnect = useDisconnectWhatsApp(slug);

  if (!status.data) return <Skeleton className="h-48" />;
  const s = status.data;
  const showForm = canEdit && s.canConnect && (!s.connected || s.source === "platform" || editing);

  return (
    <Card className="flex flex-col gap-5">
      <header className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-accent-container text-on-accent-container">
            <MessageCircle className="size-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-lg font-semibold">WhatsApp de tu barbería</h2>
            <p className="text-xs text-muted">El número que responde a tus clientes, agenda citas y manda las confirmaciones.</p>
          </div>
        </div>
        <Badge tone={s.connected ? "success" : "neutral"}>{s.connected ? "Conectado" : "Sin conectar"}</Badge>
      </header>

      {s.connected && <Connected status={s} />}

      {!s.canConnect && (
        <p className="flex gap-2 rounded-[var(--radius-md)] border border-accent/40 bg-accent-container/30 px-4 py-3 text-sm">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
          El servidor todavía no está listo para guardar números de WhatsApp. Avísale al soporte.
        </p>
      )}

      {showForm && <ConnectForm slug={slug} replacing={s.connected} onDone={() => setEditing(false)} onCancel={s.source === "panel" ? () => setEditing(false) : undefined} />}

      {canEdit && s.source === "panel" && !editing && (
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
          {confirmOff ? (
            <>
              <span className="text-sm text-muted">¿Desconectar? Tus clientes dejarán de recibir respuestas en este número.</span>
              <Button variant="danger" loading={disconnect.isPending} loadingText="Desconectando…" onClick={() => disconnect.mutate(undefined, { onSettled: () => setConfirmOff(false) })}>
                Sí, desconectar
              </Button>
              <Button variant="quiet" onClick={() => setConfirmOff(false)}>
                No
              </Button>
            </>
          ) : (
            <>
              <Button variant="ghost" onClick={() => setEditing(true)} disabled={!s.canConnect}>
                Cambiar número o token
              </Button>
              <Button variant="quiet" onClick={() => setConfirmOff(true)}>
                Desconectar
              </Button>
            </>
          )}
        </div>
      )}
      {!canEdit && <p className="text-xs text-muted">Solo el dueño puede cambiar el número.</p>}
    </Card>
  );
}

function Connected({ status: s }: { status: WhatsAppStatus }) {
  return (
    <div className="flex items-start gap-3 rounded-[var(--radius-md)] border border-success/40 bg-success-container/30 px-4 py-3">
      <CircleCheck className="mt-0.5 size-5 shrink-0 text-success" aria-hidden="true" />
      <div className="min-w-0 text-sm">
        {s.source === "platform" ? (
          <>
            <p className="font-medium">Número de la demo</p>
            <p className="text-muted">Configurado en el servidor. Puedes reemplazarlo conectando el número de tu barbería.</p>
          </>
        ) : (
          <>
            <p className="font-medium">{s.displayPhone ?? "Número conectado"}</p>
            {s.verifiedName && <p className="text-muted">Nombre en WhatsApp: {s.verifiedName}</p>}
          </>
        )}
        <p className="mt-1 text-xs text-muted tabular-nums">
          Phone number ID: {s.phoneNumberId}
          {s.updatedAt && ` · conectado el ${new Date(s.updatedAt).toLocaleDateString("es-CO", { day: "numeric", month: "short", year: "numeric" })}`}
        </p>
      </div>
    </div>
  );
}

function ConnectForm({ slug, replacing, onDone, onCancel }: { slug: string; replacing: boolean; onDone: () => void; onCancel?: () => void }) {
  const connect = useConnectWhatsApp(slug);
  const [phoneNumberId, setPhoneNumberId] = useState("");
  const [token, setToken] = useState("");
  const [error, setError] = useState<string>();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const body = ConnectWhatsAppBody.safeParse({ phoneNumberId, token });
    if (!body.success) return setError(body.error.issues[0]?.message);
    setError(undefined);
    connect.mutate(body.data, {
      onSuccess: () => {
        setToken(""); // el token no se queda en pantalla
        onDone();
      },
    });
  };

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <details className="rounded-[var(--radius-md)] border border-border bg-surface-raised px-4 py-3 text-sm">
        <summary className="cursor-pointer font-medium">¿Dónde encuentro estos datos?</summary>
        <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-muted">
          <li>
            Entra a <span className="text-text">developers.facebook.com</span> → tu app → <span className="text-text">WhatsApp → Configuración de la API</span>.
          </li>
          <li>
            Copia el <span className="text-text">Identificador del número de teléfono</span> (Phone number ID): solo números.
          </li>
          <li>
            El token de esa pantalla vence en 24 horas: sirve para probar. Para el día a día crea uno que no vence en{" "}
            <span className="text-text">Configuración del negocio → Usuarios del sistema → Generar token</span>, con los permisos{" "}
            <span className="text-text">whatsapp_business_messaging</span> y <span className="text-text">whatsapp_business_management</span>.
          </li>
        </ol>
      </details>
      <Field
        label="Phone number ID"
        inputMode="numeric"
        autoComplete="off"
        value={phoneNumberId}
        maxLength={25}
        placeholder="123456789012345"
        onChange={(e) => setPhoneNumberId(e.target.value.replace(/\D/g, ""))}
      />
      <Field
        label="Token de acceso"
        type="password"
        autoComplete="off"
        spellCheck={false}
        value={token}
        maxLength={1000}
        placeholder="EAAG…"
        hint="Se guarda cifrado y nunca se vuelve a mostrar."
        onChange={(e) => setToken(e.target.value.trim())}
      />
      <FormError message={error} />
      <div className="flex flex-wrap gap-2">
        <Button type="submit" loading={connect.isPending} loadingText="Verificando con Meta…" disabled={!phoneNumberId || !token}>
          {replacing ? "Guardar número" : "Conectar WhatsApp"}
        </Button>
        {onCancel && (
          <Button variant="quiet" onClick={onCancel}>
            Cancelar
          </Button>
        )}
      </div>
    </form>
  );
}
