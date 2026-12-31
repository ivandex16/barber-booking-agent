import { useParams } from "@tanstack/react-router";
import { Copy, MessageCircle, ShieldCheck, UserPlus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { ROLES, INVITABLE, NewInvitationBody, PERMISSIONS, STAFF_CAP, STAFF_PERMISSIONS, type Permission, type TeamMember } from "@contract";
import { errorText } from "./AuthPages";
import { useBarbers, useTeam, useTeamActions } from "./hooks";
import { PageBody, PageHeader, PanelFrame, type PanelShop } from "./PanelFrame";
import { Avatar, Badge, Button, Card, Empty, Field, FormError, Sheet, RadioCards, Select, Skeleton, Toggle } from "./ui";

type Action = { kind: "add" } | { kind: "edit"; member: TeamMember }
  | { kind: "remove" | "revoke"; id: string; name: string };

const expiry = new Intl.DateTimeFormat("es-CO", { dateStyle: "long", timeStyle: "short", timeZone: "America/Bogota" });
const groups = ["Agenda y caja", "Clientes", "Configuración"];
function group(key: Permission) {
  if (key.startsWith("appointments.") || key === "discounts.manual" || key === "charges.void") return 0;
  return key.startsWith("clients.") ? 1 : 2;
}

function summary(member: TeamMember) {
  const labels = PERMISSIONS.filter((p) => p.active && member.permissions.includes(p.key))
    .map((p) => p.key === "discounts.manual" ? `Descuento puntual hasta ${member.discountCapPct} %` : p.label);
  return labels.join(" · ") || "Solo consulta la agenda y la información del negocio.";
}

export function TeamPage() {
  const { slug } = useParams({ from: "/panel/$slug/equipo" });
  return <PanelFrame slug={slug} section="equipo">{({ shop }) => <Team key={slug} shop={shop} />}</PanelFrame>;
}

function Team({ shop }: { shop: PanelShop }) {
  const { data, isPending, error } = useTeam(shop.slug);
  const [action, setAction] = useState<Action>();
  const members = data?.members.slice().sort((a, b) => Number(b.role === "owner") - Number(a.role === "owner"));
  return (
    <PageBody>
      <PageHeader title="Equipo" eyebrow="Quién entra a tu panel" actions={
        <Button onClick={() => setAction({ kind: "add" })}><UserPlus className="size-4" /> Agregar persona</Button>
      } />
      {isPending && <Skeleton className="h-44" />}
      <FormError message={errorText(error)} />
      {data && (
        <>
          <div className="grid gap-4 xl:grid-cols-2">
            {members?.map((m) => (
              <Card key={m.id} className="flex min-w-0 flex-col gap-4 [overflow-wrap:anywhere]">
                <div className="flex items-start gap-3">
                  <Avatar name={m.name} />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="font-semibold">{m.name}</h2>
                      <Badge tone={m.role === "owner" ? "accent" : "neutral"}>{ROLES[m.role].label}{m.barberName && ` · Ficha de ${m.barberName}`}</Badge>
                    </div>
                    <p className="text-sm text-muted">{m.email}</p>
                  </div>
                </div>
                <p className="text-sm">{ROLES[m.role].editable ? summary(m) : ROLES[m.role].description}</p>
                {m.mfaEnabled && <p className="flex items-center gap-2 text-xs text-muted">
                  <ShieldCheck className="size-4 text-success" /> Verificación en dos pasos
                </p>}
                {m.role !== "owner" && (
                  <div className="mt-auto flex flex-wrap gap-2 [&>button]:grow">
                    {ROLES[m.role].editable && <Button variant="ghost" onClick={() => setAction({ kind: "edit", member: m })}>Cambiar permisos</Button>}
                    <Button variant="danger" onClick={() => setAction({ kind: "remove", id: m.id, name: m.name })}>Quitar acceso</Button>
                  </div>
                )}
              </Card>
            ))}
          </div>
          {data.invitations.length > 0 ? (
            <section className="flex flex-col gap-3">
              <h2 className="font-semibold">Invitaciones pendientes</h2>
              {data.invitations.map((i) => (
                <Card key={i.id} className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0 text-sm [overflow-wrap:anywhere]">
                    <p className="font-semibold">{i.name} · {ROLES[i.role].label}</p>
                    <p className="text-muted">{i.email}</p>
                    <p className="mt-2">Vence el {expiry.format(new Date(i.expiresAt))}</p>
                  </div>
                  <Button variant="danger" onClick={() => setAction({ kind: "revoke", id: i.id, name: i.name })}>Revocar</Button>
                </Card>
              ))}
            </section>
          ) : !data.members.some((m) => m.role !== "owner") && (
            <Empty title="Todavía no has agregado a nadie.">Invita a quien atiende la caja para que entre con su propia cuenta.</Empty>
          )}
        </>
      )}
      {action && <TeamSheet shop={shop} action={action} close={() => setAction(undefined)} />}
    </PageBody>
  );
}

function TeamSheet({ shop, action, close }: { shop: PanelShop; action: Action; close: () => void }) {
  const { invite, update, revoke, remove } = useTeamActions(shop.slug);
  const member = action.kind === "edit" ? action.member : undefined;
  const [role, setRole] = useState(member?.role ?? INVITABLE[0]!);
  const config = ROLES[role];
  const [barberId, setBarberId] = useState("");
  const team = useTeam(shop.slug);
  const barbers = useBarbers(shop.slug, config.needsBarber);
  const occupied = new Set([...team.data?.members ?? [], ...team.data?.invitations ?? []].map((m) => m.barberId));
  const free = barbers.data?.filter((b) => b.active && !occupied.has(b.id));
  const selected = barberId ? free?.find((b) => b.id === barberId) : free?.[0];
  const [name, setName] = useState(member?.name ?? "");
  const [email, setEmail] = useState(member?.email ?? "");
  const [permissions, setPermissions] = useState<Permission[]>(member?.permissions ?? STAFF_PERMISSIONS);
  const [error, setError] = useState<string>();
  const [cap, setCap] = useState(String(member?.discountCapPct ?? STAFF_CAP));
  const [copied, setCopied] = useState(false);

  if (action.kind === "revoke" || action.kind === "remove") {
    const deleting = action.kind === "remove";
    const mutation = deleting ? remove : revoke;
    const title = deleting ? "Quitar acceso" : "Revocar invitación";
    return (
      <Sheet title={title} onClose={close} wrapTitle>
        <p className="[overflow-wrap:anywhere]">{deleting
          ? `${action.name} ya no podrá entrar al panel de ${shop.name}.`
          : `El enlace de ${action.name} dejará de funcionar.`}</p>
        <FormError message={errorText(mutation.error)} />
        <Button variant="danger" loading={mutation.isPending} onClick={() => mutation.mutate(action.id, { onSuccess: close })}>{title}</Button>
        <Button variant="ghost" onClick={close}>Cancelar</Button>
      </Sheet>
    );
  }

  if (invite.data) {
    const { url, invitation } = invite.data;
    const message = `Hola ${invitation.name}, te invito a entrar al panel de ${shop.name}: ${url}. El enlace vence en 48 horas.`;
    async function copy() {
      try {
        await navigator.clipboard.writeText(url);
        setCopied(true);
        setError(undefined);
      } catch {
        setError("Selecciona el enlace y cópialo manualmente.");
      }
    }
    return (
      <Sheet title="Enlace creado" onClose={close}>
        <p className="text-sm [overflow-wrap:anywhere]">Este enlace solo se muestra una vez y sirve solo para {invitation.email}. Vence en 48 horas.</p>
        <p className="rounded-[var(--radius-md)] bg-surface-raised p-3 text-sm select-all [overflow-wrap:anywhere]">{url}</p>
        <FormError message={error} />
        <Button onClick={copy}><Copy className="size-4" />{copied ? "Copiado" : "Copiar"}</Button>
        <Button variant="ghost" onClick={() => window.open(`https://wa.me/?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer")}>
          <MessageCircle className="size-4" /> Enviar por WhatsApp
        </Button>
      </Sheet>
    );
  }

  function submit(e: FormEvent) {
    e.preventDefault();
    setError(undefined);
    const discountCapPct = permissions.includes("discounts.manual") ? Number(cap) : member?.discountCapPct ?? STAFF_CAP;
    if (config.editable && ((!cap.trim() && permissions.includes("discounts.manual")) ||
        !Number.isInteger(discountCapPct) || discountCapPct < 0 || discountCapPct > 100)) {
      return setError("Escribe un descuento máximo entero entre 0 y 100 %.");
    }
    if (member) return update.mutate({ id: member.id, body: { permissions, discountCapPct } }, { onSuccess: close });
    const body = NewInvitationBody.safeParse({ name, email, role,
      ...(config.editable && { permissions, discountCapPct }),
      ...(config.needsBarber && { barberId: selected?.id }), });
    if (!body.success) return setError(body.error.issues[0]?.path[0] === "email" ? "Escribe un correo válido." : "Escribe un nombre de 2 a 80 caracteres.");
    invite.mutate(body.data);
  }

  const busy = invite.isPending || update.isPending;
  return (
    <Sheet title={member ? "Cambiar permisos" : "Agregar persona"} onClose={() => { if (!busy) close(); }} wrapTitle>
      <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
        {member ? <p className="font-semibold [overflow-wrap:anywhere]">{name} · {email}</p> : (
          <>
            <Field label="Nombre" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} required />
            <Field label="Correo" type="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} required />
          </>
        )}
        {member ? <p className="text-sm text-muted">Rol · {config.label}</p> : (
          <RadioCards label="Rol" value={role} disabled={busy} options={INVITABLE.map((id) => ({ id, ...ROLES[id] }))}
            onChange={(id) => { setRole(id); setError(undefined); invite.reset(); }} />
        )}
        {config.needsBarber && (barbers.error ? <FormError message={errorText(barbers.error)} />
          : !free ? <Skeleton className="h-12" />
          : !free.length ? <p className="text-sm">Todas las fichas ya tienen una cuenta. Crea la ficha en Barberos primero.</p>
          : <Select label="Ficha del barbero" value={selected?.id ?? ""} onChange={(e) => setBarberId(e.target.value)}>
              {!selected && <option value="">Elige otra ficha</option>}
              {free.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </Select>)}
        {config.editable && groups.map((title, index) => (
          <fieldset key={title} disabled={busy}>
            <legend className="mb-1 font-semibold">{title}</legend>
            {PERMISSIONS.filter((p) => p.active && group(p.key) === index).map(({ label, key }) => (
              <div key={key} className="border-b border-border py-2 text-sm">
                <div className="flex min-h-11 items-center justify-between gap-3">
                  {label}
                  <Toggle label={label} checked={permissions.includes(key)}
                    onChange={(on) => setPermissions(on ? [...permissions, key] : permissions.filter((k) => k !== key))} />
                </div>
                {key === "discounts.manual" && permissions.includes(key) && (
                  <Field label="Descuento máximo (%)" type="number" inputMode="numeric" min={0} max={100}
                    value={cap} onChange={(e) => setCap(e.target.value)} required />
                )}
              </div>
            ))}
          </fieldset>
        ))}
        <FormError message={error ?? errorText(invite.error ?? update.error)} />
        <Button type="submit" disabled={config.needsBarber && !selected} loading={busy}>{member ? "Guardar cambios" : "Crear enlace"}</Button>
      </form>
    </Sheet>
  );
}
