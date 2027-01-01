import { useParams } from "@tanstack/react-router";
import { Copy, Info, Link2, MessageCircle, ShieldAlert, ShieldCheck, UserPlus } from "lucide-react";
import { useState, type FormEvent } from "react";
import { ROLES, INVITABLE, NewInvitationBody, PERMISSIONS, STAFF_CAP, STAFF_PERMISSIONS, type Permission, type PanelBarber, type TeamMember } from "@contract";
import { errorText } from "./AuthPages";
import { useBarbers, useTeam, useTeamActions } from "./hooks";
import { PageBody, PageHeader, PanelFrame, type PanelShop } from "./PanelFrame";
import { freeBarbers } from "./teamRules";
import { Avatar, Badge, Button, Card, Empty, Fab, Field, FormError, Menu, Segmented, Select, Sheet, Skeleton, Toggle } from "./ui";

type Action = { kind: "add"; role: "staff" | "barber" } | { kind: "edit"; member: TeamMember }
  | { kind: "remove" | "revoke"; id: string; name: string };

const expiry = new Intl.DateTimeFormat("es-CO", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Bogota" });
const groups = ["Agenda y caja", "Clientes", "Configuración"];
function group(key: Permission) {
  if (key.startsWith("appointments.") || key === "discounts.manual" || key === "charges.void" || key === "barbers.day_off") return 0;
  return key.startsWith("clients.") || key === "ratings.view" ? 1 : 2;
}

const permissionGroups = groups.map((title, index) => ({
  title, items: PERMISSIONS.filter((p) => p.active && group(p.key) === index),
}));

function PermissionBadges({ member }: { member: TeamMember }) {
  return (
    <div className="mt-2 flex flex-wrap gap-1.5">
      {permissionGroups.map(({ title, items }) => {
        const count = items.filter((p) => member.permissions.includes(p.key)).length;
        return count > 0 && <Badge key={title}>{title}{count < items.length && " (parcial)"}</Badge>;
      })}
      {member.permissions.includes("discounts.manual") && (
        <p className="w-full text-xs text-muted">Descuento puntual hasta {member.discountCapPct} %</p>
      )}
    </div>
  );
}

export function TeamPage() {
  const { slug } = useParams({ from: "/panel/$slug/equipo" });
  return <PanelFrame slug={slug} section="equipo">{({ shop }) => <Team key={slug} shop={shop} />}</PanelFrame>;
}

function Team({ shop }: { shop: PanelShop }) {
  const { data, isPending, error } = useTeam(shop.slug);
  const barbers = useBarbers(shop.slug);
  const free = barbers.data && data ? freeBarbers(barbers.data, data) : undefined;
  const [action, setAction] = useState<Action>();
  const add = () => setAction({ kind: "add", role: "staff" });
  const members = data?.members.slice().sort((a, b) => Number(b.role === "owner") - Number(a.role === "owner"));
  return (
    <PageBody>
      <PageHeader title="Equipo" eyebrow="Quién entra a tu panel" actions={
        <Button className="max-lg:hidden! lg:inline-flex" onClick={add}><UserPlus className="size-4" /> Agregar persona</Button>
      } />
      {isPending && <Skeleton className="h-44" />}
      <FormError message={errorText(error)} />
      {data && (
        <>
          {free && free.length > 0 && (
            <div className="flex items-center justify-between gap-3 rounded-[var(--radius-lg)] border border-accent/40 bg-accent-soft px-4 py-3 text-sm font-semibold text-text">
              {free.length} {free.length === 1 ? "barbero" : "barberos"} sin acceso
              <Button onClick={() => setAction({ kind: "add", role: "barber" })}>Invitar</Button>
            </div>
          )}
          <Card className="divide-y divide-border p-0! [overflow-wrap:anywhere]">
            {members?.map((m) => (
              <div key={m.id} className="flex items-start gap-3 px-4 py-3 sm:p-5">
                <Avatar name={m.name} photoUrl={barbers.data?.find((b) => b.id === m.barberId)?.photoUrl} />
                <div className="min-w-0 flex-1">
                  <h2 className="font-semibold">{m.name}{m.role === "owner" && <span className="text-accent"> · Dueño</span>}</h2>
                  <p className="text-sm text-muted">
                    {m.role !== "owner" && `${ROLES[m.role].label} · `}
                    {m.role === "barber" ? `Ficha: ${m.barberName ?? m.name}` : m.email}
                  </p>
                  {ROLES[m.role].editable && <PermissionBadges member={m} />}
                  {m.mfaEnabled && <p className="mt-2 flex items-center gap-2 text-xs text-muted">
                    <ShieldCheck aria-hidden="true" className="size-4 shrink-0 text-success" /> Verificación en dos pasos
                  </p>}
                </div>
                {m.role !== "owner" && (
                  <Menu label={`Acciones de ${m.name}`} items={[
                    ...(ROLES[m.role].editable ? [{ label: "Cambiar permisos", onSelect: () => setAction({ kind: "edit", member: m }) }] : []),
                    { label: "Quitar acceso", danger: true, onSelect: () => setAction({ kind: "remove", id: m.id, name: m.name }) },
                  ]} />
                )}
              </div>
            ))}
            {data.invitations.map((i) => (
              <div key={i.id} className="flex items-center gap-3 px-4 py-3 sm:p-5">
                <div className="min-w-0 flex-1">
                  <h2 className="font-semibold">{i.name} · {ROLES[i.role].label}</h2>
                  <p className="text-sm text-muted">Pendiente · vence el {expiry.format(new Date(i.expiresAt))}</p>
                </div>
                <Button variant="danger" aria-label={`Revocar invitación de ${i.name}`}
                  onClick={() => setAction({ kind: "revoke", id: i.id, name: i.name })}>Revocar</Button>
              </div>
            ))}
          </Card>
          {!data.invitations.length && !data.members.some((m) => m.role !== "owner") && (
            <Empty title="Todavía no has agregado a nadie.">Invita a quien atiende la caja para que entre con su propia cuenta.</Empty>
          )}
        </>
      )}
      <Fab label="Agregar persona" onClick={add} />
      {action && <TeamSheet shop={shop} free={free} barbersError={barbers.error} action={action} close={() => setAction(undefined)} />}
    </PageBody>
  );
}

function TeamSheet({ shop, action, close, free, barbersError }: {
  shop: PanelShop; action: Action; close: () => void; free?: PanelBarber[]; barbersError: Error | null;
}) {
  const { invite, update, revoke, remove } = useTeamActions(shop.slug);
  const member = action.kind === "edit" ? action.member : undefined;
  const [role, setRole] = useState(action.kind === "add" ? action.role : member?.role ?? "staff");
  const config = ROLES[role];
  const [barberId, setBarberId] = useState("");
  const [expanded, setExpanded] = useState(!!member);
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
        <Card className="flex items-center gap-3 bg-surface-raised! p-4!">
          <Link2 className="size-6 shrink-0 text-accent" aria-hidden="true" />
          <div className="min-w-0 [overflow-wrap:anywhere]">
            <p className="font-semibold">Invitación para {invitation.name}</p>
            <p className="text-sm text-muted">{ROLES[invitation.role].label} · Vence en 48 horas</p>
          </div>
        </Card>
        <p className="flex gap-3 rounded-[var(--radius-md)] bg-accent-soft p-3 text-sm text-text">
          <ShieldAlert className="size-5 shrink-0 text-accent" aria-hidden="true" />
          Este enlace solo se muestra una vez. Cópialo o envíalo ahora antes de cerrar.
        </p>
        <p className="text-sm [overflow-wrap:anywhere]">Sirve solo para {invitation.email}.</p>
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
      setExpanded(true);
      return setError("Escribe un descuento máximo entero entre 0 y 100 %.");
    }
    if (member) return update.mutate({ id: member.id, body: { permissions, discountCapPct } }, { onSuccess: close });
    const body = NewInvitationBody.safeParse({ name, email, role,
      ...(config.editable && { permissions, discountCapPct }),
      ...(config.needsBarber && { barberId: selected?.id }), });
    if (!body.success) return setError(body.error.issues[0]?.path[0] === "email" ? "Escribe un correo válido." : "Escribe un nombre de 2 a 80 caracteres.");
    invite.mutate(body.data);
  }

  const recommended = permissions.length === STAFF_PERMISSIONS.length && STAFF_PERMISSIONS.every((p) => permissions.includes(p))
    && Number(cap) === STAFF_CAP;
  const summary = PERMISSIONS.filter((p) => p.active && permissions.includes(p.key))
    .map((p) => p.key === "discounts.manual" && cap ? `Descuento puntual hasta ${cap} %` : p.label)
    .join(" · ") || "Solo consulta la agenda y la información del negocio.";
  const busy = invite.isPending || update.isPending;
  return (
    <Sheet title={member ? "Cambiar permisos" : "Agregar persona"} onClose={() => { if (!busy) close(); }} wrapTitle>
      <form className="flex flex-col gap-4" onSubmit={submit} noValidate>
        {member ? <p className="font-semibold [overflow-wrap:anywhere]">{name} · {email}</p> : (
          <>
            <Segmented label="Rol" value={role} options={INVITABLE.map((id) => ({ id, label: ROLES[id].label, disabled: busy }))}
              onChange={(id) => { setRole(id); setError(undefined); invite.reset(); }} />
            <Field label="Nombre" maxLength={80} value={name} onChange={(e) => setName(e.target.value)} required />
            <Field label="Correo" type="email" maxLength={254} value={email} onChange={(e) => setEmail(e.target.value)} required />
          </>
        )}
        {member && <p className="text-sm text-muted">Rol · {config.label}</p>}
        {config.needsBarber && (barbersError ? <FormError message={errorText(barbersError)} />
          : !free ? <Skeleton className="h-12" />
          : !free.length ? <p className="text-sm">No hay fichas disponibles. Crea la ficha en Barberos primero.</p>
          : <Select label="Ficha del barbero" value={selected?.id ?? ""} onChange={(e) => setBarberId(e.target.value)}>
              {!selected && <option value="">Elige otra ficha</option>}
              {free.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </Select>)}
        {config.needsBarber && (
          <p className="flex gap-2 text-sm text-muted">
            <Info className="size-5 shrink-0 text-accent" aria-hidden="true" />
            El barbero solo verá su propia agenda y podrá avisar si un cliente no vino.
          </p>
        )}
        {config.editable && !member && (
          <Card className="space-y-3 bg-surface-raised! p-4!">
            <h3 className="font-semibold">{recommended ? "Permisos recomendados" : "Permisos personalizados"}</h3>
            <p className="text-sm text-muted">{summary}</p>
            <Button variant="ghost" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
              {expanded ? "Ocultar" : "Personalizar"}
            </Button>
          </Card>
        )}
        {config.editable && expanded && permissionGroups.map(({ title, items }) => (
          <fieldset key={title} disabled={busy}>
            <legend className="mb-1 font-semibold">{title}</legend>
            {items.map(({ label, key }) => (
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
