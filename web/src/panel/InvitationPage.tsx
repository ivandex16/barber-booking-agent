import { useNavigate, useParams } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { ROLES, AcceptInvitationBody, type OwnerResponse } from "@contract";
import { ApiError } from "../api/client";
import { errorText, LoginForm, MfaLoginStep } from "./AuthPages";
import { isUnauthenticated, useInvitation, useLogout, useMe } from "./hooks";
import { isMfaRequired } from "./mfa";
import { PanelLoading } from "./PanelLoading";
import { AuthLayout, Button, Field, FormError } from "./ui";

export function InvitationPage() {
  const { token } = useParams({ from: "/invitacion/$token" });
  return <InvitationFlow key={token} token={token} />;
}

// Al cerrar sesión se vacía la caché. Volvemos a montar la vista tras entrar con la cuenta correcta.
function InvitationFlow({ token }: { token: string }) {
  const [email, setEmail] = useState<string>();
  if (email) return <LoginForm initialEmail={email} goIn={() => setEmail(undefined)} />;
  return <Invitation token={token} switchAccount={setEmail} />;
}

function Invitation({ token, switchAccount }: { token: string; switchAccount: (email: string) => void }) {
  const navigate = useNavigate();
  const { preview, accept } = useInvitation(token);
  const me = useMe();
  const logout = useLogout();
  const [login, setLogin] = useState(false);
  const [name, setName] = useState<string>();
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string>();
  const [challenge, setChallenge] = useState<string>();
  const [previous, setPrevious] = useState<string[]>();
  const invitation = preview.data;
  const session = isUnauthenticated(me.error) ? undefined : me.data;

  function enter(account: OwnerResponse, before: string[]) {
    const shop = account.shops.find((s) => !before.includes(s.id))
      ?? account.shops.find((s) => s.name === invitation?.shopName) ?? account.shops[0];
    if (shop) void navigate({ to: "/panel/$slug/inicio", params: { slug: shop.slug }, replace: true });
    else void navigate({ to: "/panel", replace: true });
  }

  if (challenge) return (
    <MfaLoginStep challenge={challenge} onDone={(account) => enter(account, previous ?? [])}
      onRestart={() => { setChallenge(undefined); setLogin(true); }} />
  );
  if (login) return (
    <LoginForm initialEmail={invitation?.email} goIn={(account) => {
      // Al reiniciar un reto tras aceptar, el enlace ya se consumió.
      if (previous && account.email === invitation?.email) return enter(account, previous);
      setLogin(false);
      accept.reset();
      setError(undefined);
    }} />
  );
  if (preview.isPending || me.isPending) return <PanelLoading />;
  const code = accept.error instanceof ApiError ? accept.error.code : undefined;
  if (code === "INVITATION_INVALID" || (preview.error instanceof ApiError && preview.error.code === "INVITATION_INVALID")) {
    return <AuthLayout title="Invitación" subtitle="Este enlace ya no sirve. Pídele uno nuevo al dueño." />;
  }
  if (!invitation || preview.error || (me.error && !isUnauthenticated(me.error))) {
    return <AuthLayout title="Invitación"><FormError message={errorText(preview.error ?? me.error)} /></AuthLayout>;
  }

  const wrongAccount = session && session.email.toLowerCase() !== invitation.email.toLowerCase();
  const displayName = name ?? invitation.name;
  function submit(e: FormEvent) {
    e.preventDefault();
    setError(undefined);
    const parsed = session ? undefined : AcceptInvitationBody.safeParse({ name: displayName, password });
    if (parsed && !parsed.success) return setError(parsed.error.issues[0]?.path[0] === "name"
      ? "Escribe un nombre de 2 a 80 caracteres." : parsed.error.issues[0]?.message);
    const before = session?.shops.map((s) => s.id) ?? [];
    accept.mutate(parsed?.data, {
      onSuccess: (res) => {
        setPassword("");
        if (!isMfaRequired(res)) return enter(res, before);
        setPrevious(before);
        setChallenge(res.challenge);
        accept.reset();
      },
      onError: (err) => {
        if (err instanceof ApiError && err.code === "ALREADY_MEMBER" && session) enter(session, before);
        if (err instanceof ApiError && err.code === "ACCOUNT_EXISTS") setPassword("");
      },
    });
  }

  return (
    <AuthLayout title={
      <span className="block text-xl leading-tight [overflow-wrap:anywhere] sm:text-2xl">
        {invitation.shopName} te invitó como {ROLES[invitation.role].label}
      </span>
    }>
      <div className="text-sm [overflow-wrap:anywhere]">
        {session && <p className="font-semibold">{invitation.name}</p>}
        <p className="text-muted">{invitation.email}</p>
      </div>
      {wrongAccount ? (
        <>
          <FormError message={errorText(logout.error) ?? "Esta invitación es para otro correo."} />
          <Button loading={logout.isPending} onClick={() => logout.mutate(undefined, { onSuccess: () => switchAccount(invitation.email) })}>
            Cerrar sesión
          </Button>
        </>
      ) : !session && code === "ACCOUNT_EXISTS" ? (
        <>
          <FormError message={errorText(accept.error)} />
          <Button onClick={() => setLogin(true)}>Entrar</Button>
        </>
      ) : (
        <form onSubmit={submit} className="flex flex-col gap-4">
          {!session && (
            <>
              <Field label="Tu nombre" autoComplete="name" required value={displayName} onChange={(e) => setName(e.target.value)} />
              <Field label="Contraseña" type="password" autoComplete="new-password" required minLength={10} maxLength={200}
                hint="Mínimo 10 caracteres. Una frase corta es más fácil de recordar y más segura."
                value={password} onChange={(e) => setPassword(e.target.value)} />
            </>
          )}
          <FormError message={error ?? errorText(accept.error)} />
          <Button type="submit" loading={accept.isPending}>{session ? "Aceptar invitación" : "Crear cuenta y aceptar"}</Button>
        </form>
      )}
    </AuthLayout>
  );
}
