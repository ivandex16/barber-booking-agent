// Pantallas de cuenta del panel: entrar, crear cuenta, olvidé mi contraseña y cambiarla.

import { Link, useNavigate, useSearch } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { RegisterBody, type OwnerResponse } from "@contract";
import { describeError } from "../feedback";
import { panelApi } from "../api/panel";
import { useLogin, useMfaVerify, useRegister } from "./hooks";
import { formatWait, isMfaRequired, mfaErrorView, normalizeCode } from "./mfa";
import { useCountdown } from "./useCountdown";
import { AuthLayout, Button, Field, FormError } from "./ui";

/** Texto para el usuario a partir de un error de la API (los mensajes ya vienen en español). */
export function errorText(err: unknown): string | undefined {
  return err ? describeError(err) : undefined;
}

const linkClass = "font-semibold text-accent underline-offset-2 hover:underline";

export function LoginPage() {
  const { next } = useSearch({ from: "/panel/entrar" });
  const navigate = useNavigate();
  return <LoginForm goIn={() => void navigate({ to: next ?? "/panel" })} />;
}

export function LoginForm({ goIn, initialEmail = "" }: { goIn: (account: OwnerResponse) => void; initialEmail?: string }) {
  const login = useLogin();
  const [email, setEmail] = useState(initialEmail);
  const [password, setPassword] = useState("");
  // Reto del segundo paso (SEC-03b): solo en memoria, nunca en la URL ni en el almacenamiento del navegador.
  const [challenge, setChallenge] = useState<string | null>(null);
  const [restartNotice, setRestartNotice] = useState<string>();

  const submit = (e: FormEvent) => {
    e.preventDefault();
    setRestartNotice(undefined);
    login.mutate(
      { email, password },
      {
        onSuccess: (res) => {
          if (!isMfaRequired(res)) return goIn(res);
          setPassword(""); // ya no hace falta: el reto la reemplaza
          setChallenge(res.challenge);
          login.reset();
        },
      },
    );
  };

  if (challenge)
    return (
      <MfaLoginStep
        challenge={challenge}
        onDone={goIn}
        onRestart={(notice) => {
          setChallenge(null);
          setRestartNotice(notice);
        }}
      />
    );

  return (
    <AuthLayout
      title="Entrar"
      subtitle="Administra tu agenda, tus barberos y tus servicios."
      footer={
        <>
          <Link to="/panel/olvide" className={linkClass}>
            Olvidé mi contraseña
          </Link>
          <span>
            ¿Primera vez? <Link to="/panel/registro" className={linkClass}>Crea la cuenta de tu barbería</Link>
          </span>
        </>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label="Correo" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
        <Field
          label="Contraseña"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <FormError message={restartNotice ?? errorText(login.error)} />
        <Button type="submit" loading={login.isPending} loadingText="Entrando…">
          Entrar
        </Button>
      </form>
    </AuthLayout>
  );
}

/** Segundo paso del login: código de la app (6 dígitos) o uno de recuperación. */
export function MfaLoginStep({ challenge, onDone, onRestart }: { challenge: string; onDone: (me: OwnerResponse) => void; onRestart: (notice?: string) => void }) {
  const verify = useMfaVerify();
  const [code, setCode] = useState("");
  const [formatError, setFormatError] = useState<string>();
  const view = verify.error ? mfaErrorView(verify.error, "login") : undefined;
  const waiting = useCountdown(view?.waitSec, verify.error);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const normalized = normalizeCode(code);
    if (!normalized) return setFormatError("Escribe los 6 dígitos de la app o un código de recuperación (ABCD-EFGH-JKLM).");
    setFormatError(undefined);
    verify.mutate(
      { challenge, code: normalized.code },
      {
        onSuccess: onDone,
        onError: (err) => {
          const v = mfaErrorView(err, "login");
          if (v.restart) onRestart(v.message);
        },
      },
    );
  };

  const message = formatError ?? (waiting ? `Demasiados intentos. Intenta de nuevo en ${formatWait(waiting)}.` : view?.waitSec ? undefined : view?.message);

  return (
    <AuthLayout
      title="Verificación"
      subtitle="Abre tu app de autenticación y escribe el código de 6 dígitos."
      footer={
        <button type="button" className={`${linkClass} cursor-pointer`} onClick={() => onRestart()}>
          Volver a correo y contraseña
        </button>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field
          label="Código"
          autoComplete="one-time-code"
          inputMode="text"
          autoCapitalize="characters"
          spellCheck={false}
          autoFocus
          required
          maxLength={20}
          value={code}
          onChange={(e) => setCode(e.target.value)}
          hint="¿Perdiste el celular? Usa uno de tus códigos de recuperación."
        />
        <FormError message={message} />
        <Button type="submit" loading={verify.isPending} loadingText="Verificando…" disabled={!!waiting}>
          Verificar
        </Button>
      </form>
    </AuthLayout>
  );
}

export function RegisterPage() {
  const navigate = useNavigate();
  const register = useRegister();
  const [form, setForm] = useState({ name: "", email: "", password: "", shopName: "" });
  const [error, setError] = useState<string>();
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => setForm({ ...form, [key]: e.target.value });

  const submit = (e: FormEvent) => {
    e.preventDefault();
    // Se valida con el MISMO esquema que usa la API: el error sale aquí, sin ir al servidor.
    const parsed = RegisterBody.safeParse(form);
    if (!parsed.success) return setError(parsed.error.issues[0]?.message);
    setError(undefined);
    register.mutate(parsed.data, {
      // Barbería nueva: directo al asistente de bienvenida (fase 7a).
      onSuccess: (me) => void navigate({ to: "/panel/$slug/bienvenida", params: { slug: me.shops[0]!.slug } }),
    });
  };

  return (
    <AuthLayout
      title="Crea tu cuenta"
      subtitle="Tu barbería queda lista para recibir reservas por WhatsApp y por la web."
      footer={
        <span>
          ¿Ya tienes cuenta? <Link to="/panel/entrar" className={linkClass}>Entra</Link>
        </span>
      }
    >
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label="Tu nombre" autoComplete="name" required value={form.name} onChange={set("name")} />
        <Field label="Nombre de la barbería" required value={form.shopName} onChange={set("shopName")} />
        <Field label="Correo" type="email" autoComplete="email" required value={form.email} onChange={set("email")} />
        <Field
          label="Contraseña"
          type="password"
          autoComplete="new-password"
          required
          minLength={10}
          hint="Mínimo 10 caracteres. Una frase corta es más fácil de recordar y más segura."
          value={form.password}
          onChange={set("password")}
        />
        <FormError message={error ?? errorText(register.error)} />
        <Button type="submit" loading={register.isPending} loadingText="Creando tu cuenta…">
          Crear cuenta
        </Button>
      </form>
    </AuthLayout>
  );
}

export function ForgotPage() {
  const [email, setEmail] = useState("");
  const [sent, setSent] = useState<string>();
  const [error, setError] = useState<unknown>();
  const [loading, setLoading] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError(undefined);
    try {
      setSent((await panelApi.forgot(email)).message);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Olvidé mi contraseña"
      subtitle="Te enviamos un enlace para crear una nueva."
      footer={
        <Link to="/panel/entrar" className={linkClass}>
          ← Volver a entrar
        </Link>
      }
    >
      {sent ? (
        <p className="rounded-[var(--radius-md)] border border-success/40 bg-success/10 px-4 py-3">{sent}</p>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Field label="Correo" type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <FormError message={errorText(error)} />
          <Button type="submit" loading={loading} loadingText="Enviando…">
            Enviar enlace
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}

export function ResetPage() {
  const { t } = useSearch({ from: "/panel/restablecer" });
  const [password, setPassword] = useState("");
  const [done, setDone] = useState<string>();
  const [error, setError] = useState<unknown>();
  const [loading, setLoading] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!t) return;
    setLoading(true);
    setError(undefined);
    try {
      setDone((await panelApi.reset(t, password)).message);
    } catch (err) {
      setError(err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Nueva contraseña"
      subtitle={t ? "Al cambiarla se cierran tus sesiones abiertas en otros dispositivos." : undefined}
      footer={
        <Link to="/panel/entrar" className={linkClass}>
          Ir a entrar
        </Link>
      }
    >
      {!t ? (
        <FormError message="Este enlace está incompleto. Ábrelo de nuevo desde el correo o pide otro." />
      ) : done ? (
        <p className="rounded-[var(--radius-md)] border border-success/40 bg-success/10 px-4 py-3">{done}</p>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4">
          <Field
            label="Nueva contraseña"
            type="password"
            autoComplete="new-password"
            required
            minLength={10}
            hint="Mínimo 10 caracteres."
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <FormError message={errorText(error)} />
          <Button type="submit" loading={loading} loadingText="Guardando…">
            Guardar contraseña
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
