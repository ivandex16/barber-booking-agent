// Ajustes → Tu cuenta → Verificación en dos pasos (SEC-03b).
// El secreto, el QR y los códigos de recuperación solo viven en el estado de React mientras la hoja está abierta:
// nada va a localStorage, sessionStorage, la URL, los logs ni los avisos (toasts). El QR se dibuja aquí
// mismo con la librería qrcode; la clave nunca sale hacia un servicio externo.

import { useQueryClient } from "@tanstack/react-query";
import { Copy, KeyRound, ShieldCheck, TriangleAlert } from "lucide-react";
import QRCode from "qrcode";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "../toast";
import { useMfaDisable, useMfaEnable, useMfaSetup, useMfaStatus } from "./hooks";
import { formatWait, groupSecret, mfaErrorView, normalizeCode, recoveryCodesText, type MfaAction, type MfaErrorView } from "./mfa";
import { Badge, Button, Card, Field, FormError, Sheet, Skeleton } from "./ui";
import { useCountdown } from "./useCountdown";

export function MfaCard() {
  const status = useMfaStatus();
  const [open, setOpen] = useState<"enable" | "disable" | null>(null);
  const [notice, setNotice] = useState<string>();

  if (status.isPending) return <Skeleton className="h-40" />;
  if (!status.data) return null;
  const s = status.data;

  const openSheet = (which: "enable" | "disable") => {
    setNotice(undefined);
    setOpen(which);
  };

  /** 409: el estado cambió en otra pestaña. Se cierra la hoja, se vuelve a preguntar y se avisa. */
  const onConflict = (message: string) => {
    setOpen(null);
    setNotice(message);
    void status.refetch();
  };

  return (
    <Card className="flex flex-col gap-5">
      <header className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-accent-container text-on-accent-container">
            <ShieldCheck className="size-4" aria-hidden="true" />
          </span>
          <div>
            <h2 className="text-lg font-semibold">Verificación en dos pasos</h2>
            <p className="text-xs text-muted">Tu cuenta. Además de la contraseña, pide un código de una app en tu celular para entrar.</p>
          </div>
        </div>
        <Badge tone={s.enabled ? "success" : "neutral"}>{s.enabled ? "Activada" : "Desactivada"}</Badge>
      </header>

      {!s.available && !s.enabled && (
        <p className="flex gap-2 rounded-[var(--radius-md)] border border-accent/40 bg-accent-container/30 px-4 py-3 text-sm">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-accent" aria-hidden="true" />
          La verificación en dos pasos no está disponible en este momento.
        </p>
      )}

      {s.enabled ? (
        <p className="text-sm text-muted">
          Te quedan <span className={s.recoveryCodesLeft <= 3 ? "font-semibold text-danger" : "text-text"}>{s.recoveryCodesLeft}</span> códigos de
          recuperación.
          {s.recoveryCodesLeft <= 3 && " Desactívala y vuelve a activarla para tener 10 nuevos."}
        </p>
      ) : (
        <p className="text-sm text-muted">Funciona con Google Authenticator, Microsoft Authenticator, 1Password o cualquier app de códigos.</p>
      )}

      <FormError message={notice} />

      <div className="flex flex-wrap gap-2 border-t border-border pt-4">
        {s.enabled ? (
          <Button variant="quiet" onClick={() => openSheet("disable")}>
            Desactivar
          </Button>
        ) : (
          <Button onClick={() => openSheet("enable")} disabled={!s.available}>
            Activar
          </Button>
        )}
      </div>

      {open === "enable" && <EnableSheet onClose={() => setOpen(null)} onConflict={onConflict} />}
      {open === "disable" && <DisableSheet onClose={() => setOpen(null)} onConflict={onConflict} />}
    </Card>
  );
}

/** Qué mostrar de un error y qué hacer: cerrar la sesión (solo UNAUTHENTICATED) o volver a consultar (409). */
function useMfaError(error: unknown, action: MfaAction, onConflict: (message: string) => void) {
  const qc = useQueryClient();
  const view: MfaErrorView | undefined = error ? mfaErrorView(error, action) : undefined;
  const waiting = useCountdown(view?.waitSec, error);
  useEffect(() => {
    if (!view) return;
    if (view.sessionExpired) void qc.invalidateQueries({ queryKey: ["me"] }); // PanelFrame lleva al login
    else if (view.refreshStatus) onConflict(view.message);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [error]);
  const message = waiting ? `Demasiados intentos. Intenta de nuevo en ${formatWait(waiting)}.` : view?.waitSec ? undefined : view?.message;
  return { view, waiting, message, field: view?.field };
}

// ---------------------------------------------------------------------------
// Activar: contraseña → QR + clave → primer código → códigos de recuperación
// ---------------------------------------------------------------------------

function EnableSheet({ onClose, onConflict }: { onClose: () => void; onConflict: (message: string) => void }) {
  const setup = useMfaSetup();
  const enable = useMfaEnable();
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [formatError, setFormatError] = useState<string>();
  const [confirmClose, setConfirmClose] = useState(false);
  const codes = enable.data?.recoveryCodes;

  const setupErr = useMfaError(setup.error, "setup", onConflict);
  const enableErr = useMfaError(enable.error, "enable", onConflict);

  const finish = () => {
    setup.reset(); // borra de memoria el secreto y los códigos
    enable.reset();
    onClose();
  };
  // Con los códigos en pantalla, clic fuera, Escape o la X NUNCA cierran: solo piden confirmar.
  // Únicamente el botón "Sí, ya los guardé" cierra la hoja.
  const close = () => (codes ? setConfirmClose(true) : finish());

  const submitPassword = (e: FormEvent) => {
    e.preventDefault();
    setup.mutate(password, { onSuccess: () => setPassword("") });
  };
  const submitCode = (e: FormEvent) => {
    e.preventDefault();
    const n = normalizeCode(code);
    if (!n || n.kind !== "app") return setFormatError("Escribe los 6 dígitos que muestra la app.");
    setFormatError(undefined);
    enable.mutate(n.code, { onSuccess: () => setCode("") });
  };

  return (
    <Sheet title="Activar verificación" subtitle={codes ? "Paso 3 de 3 · Códigos de recuperación" : setup.data ? "Paso 2 de 3 · Escanea el código" : "Paso 1 de 3 · Confirma que eres tú"} onClose={close}>
      {codes ? (
        <RecoveryCodes codes={codes} confirmClose={confirmClose} onAskClose={() => setConfirmClose(true)} onCancelClose={() => setConfirmClose(false)} onClose={finish} />
      ) : setup.data ? (
        <form onSubmit={submitCode} className="flex flex-col gap-4">
          <p className="text-sm text-muted">Abre tu app de autenticación, toca «Agregar» y escanea este código.</p>
          <QrImage value={setup.data.otpauthUrl} />
          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium text-muted">¿No puedes escanear? Escribe esta clave en la app:</span>
            <code className="rounded-[var(--radius-md)] border border-border bg-surface-raised px-3 py-2 font-mono text-sm tracking-wider break-all select-all">
              {groupSecret(setup.data.secret)}
            </code>
          </div>
          <Field
            label="Código de 6 dígitos"
            autoComplete="one-time-code"
            inputMode="numeric"
            autoFocus
            required
            maxLength={7}
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
          <FormError message={formatError ?? enableErr.message} />
          <Button type="submit" loading={enable.isPending} loadingText="Activando…" disabled={!!enableErr.waiting}>
            Activar
          </Button>
        </form>
      ) : (
        <form onSubmit={submitPassword} className="flex flex-col gap-4">
          <p className="text-sm text-muted">Escribe tu contraseña para continuar. Al activarla, se cierra la sesión en tus otros dispositivos.</p>
          <Field label="Contraseña" type="password" autoComplete="current-password" autoFocus required value={password} onChange={(e) => setPassword(e.target.value)} />
          <FormError message={setupErr.message} />
          <Button type="submit" loading={setup.isPending} loadingText="Preparando…" disabled={!!setupErr.waiting}>
            Continuar
          </Button>
        </form>
      )}
    </Sheet>
  );
}

/** El QR se arma en el navegador: la clave no viaja a ningún servicio externo. */
function QrImage({ value }: { value: string }) {
  const [src, setSrc] = useState<string>();
  useEffect(() => {
    let alive = true;
    QRCode.toDataURL(value, { margin: 1, width: 220, errorCorrectionLevel: "M" })
      .then((url) => alive && setSrc(url))
      .catch(() => alive && setSrc(undefined));
    return () => {
      alive = false;
    };
  }, [value]);
  return (
    <div className="flex justify-center">
      {src ? (
        <img src={src} alt="Código QR para tu app de autenticación" width={220} height={220} className="rounded-[var(--radius-md)] bg-white p-2" />
      ) : (
        <Skeleton className="size-[220px]" />
      )}
    </div>
  );
}

function RecoveryCodes({
  codes,
  confirmClose,
  onAskClose,
  onCancelClose,
  onClose,
}: {
  codes: string[];
  confirmClose: boolean;
  onAskClose: () => void;
  onCancelClose: () => void;
  onClose: () => void;
}) {
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(recoveryCodesText(codes));
      toast.success("Códigos copiados"); // el aviso no lleva los códigos
    } catch {
      toast.error({ title: "No se pudieron copiar", description: "Selecciónalos y cópialos a mano." });
    }
  };
  return (
    <div className="flex flex-col gap-4">
      <p className="flex gap-2 rounded-[var(--radius-md)] border border-success/40 bg-success-container/30 px-4 py-3 text-sm">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-success" aria-hidden="true" />
        Listo: la verificación quedó activada.
      </p>
      <p className="text-sm">
        Guarda estos códigos en un lugar seguro. <strong>Solo los verás esta vez.</strong> Cada uno sirve una vez para entrar si pierdes el celular.
      </p>
      <ul className="grid grid-cols-2 gap-2 rounded-[var(--radius-md)] border border-border bg-surface-raised p-3 font-mono text-sm select-all" aria-label="Códigos de recuperación">
        {codes.map((c) => (
          <li key={c} className="tracking-wider">
            {c}
          </li>
        ))}
      </ul>
      <Button variant="ghost" onClick={() => void copy()}>
        <Copy className="size-4" aria-hidden="true" />
        Copiar códigos
      </Button>
      {confirmClose ? (
        <div className="flex flex-col gap-2 border-t border-border pt-4" role="alertdialog" aria-label="Confirmar">
          <p className="text-sm font-medium">¿Ya guardaste los códigos? Después no podrás volver a verlos.</p>
          <div className="flex flex-wrap gap-2">
            <Button onClick={onClose}>Sí, ya los guardé</Button>
            <Button variant="quiet" onClick={onCancelClose}>
              Volver a los códigos
            </Button>
          </div>
        </div>
      ) : (
        <Button onClick={onAskClose}>Ya los guardé</Button>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Desactivar: contraseña + código
// ---------------------------------------------------------------------------

function DisableSheet({ onClose, onConflict }: { onClose: () => void; onConflict: (message: string) => void }) {
  const disable = useMfaDisable();
  const [password, setPassword] = useState("");
  const [code, setCode] = useState("");
  const [formatError, setFormatError] = useState<string>();
  const err = useMfaError(disable.error, "disable", onConflict);

  const close = () => {
    disable.reset();
    onClose();
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    const n = normalizeCode(code);
    if (!n) return setFormatError("Escribe los 6 dígitos de la app o un código de recuperación.");
    setFormatError(undefined);
    disable.mutate(
      { password, code: n.code },
      {
        onSuccess: () => {
          toast.success("Verificación en dos pasos desactivada");
          close();
        },
      },
    );
  };

  return (
    <Sheet title="Desactivar" subtitle="Verificación en dos pasos. Tu cuenta quedará protegida solo con la contraseña." onClose={close}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label="Contraseña" type="password" autoComplete="current-password" autoFocus required value={password} onChange={(e) => setPassword(e.target.value)} />
        {err.field === "password" && <FormError message={err.message} />}
        <Field
          label="Código de la app o de recuperación"
          autoComplete="one-time-code"
          autoCapitalize="characters"
          spellCheck={false}
          required
          maxLength={20}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          hint="Si acabas de entrar con un código, espera al siguiente: cada código sirve una sola vez."
        />
        {(formatError || err.field !== "password") && <FormError message={formatError ?? err.message} />}
        <div className="flex flex-wrap gap-2">
          <Button type="submit" variant="danger" loading={disable.isPending} loadingText="Desactivando…" disabled={!!err.waiting}>
            <KeyRound className="size-4" aria-hidden="true" />
            Desactivar
          </Button>
          <Button variant="quiet" onClick={close}>
            Cancelar
          </Button>
        </div>
      </form>
    </Sheet>
  );
}
