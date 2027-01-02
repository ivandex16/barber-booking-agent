// /panel/:slug/bienvenida — alta guiada de una barbería nueva (fase 7a).
// Cuatro pasos cortos (tu barbería → tu equipo → servicios → horario) y un solo envío al final:
// la API lo guarda todo junto o nada. Al terminar, la barbería ya puede recibir citas.

import { Link, Navigate, useParams } from "@tanstack/react-router";
import { CalendarDays, Check, ChevronLeft, MessageCircle, Plus, Scissors, Store, Trash2, Users } from "lucide-react";
import { useState, type ReactNode } from "react";
import { catalogImageUrl, SERVICE_CATALOG, type ServiceCatalogKey, SetupBody, type ThemeId } from "@contract";
import { cop } from "../format";
import { errorText } from "./AuthPages";
import { isUnauthenticated, useMe, useSetup, useSkipSetup } from "./hooks";
import { ThemePicker } from "./ThemePicker";
import { PanelLoading } from "./PanelLoading";
import { Brand, Button, controlClass, Field, FormError } from "./ui";

type Barber = { name: string; specialty: string };
type Service = { catalogKey?: ServiceCatalogKey; on: boolean; name: string; durationMin: number; price: string };

const PRICES: Partial<Record<ServiceCatalogKey, string>> = { corte: "25000", barba: "15000", "corte-barba": "35000" };
const DURATIONS = [10, 15, 20, 30, 40, 45, 50, 60, 75, 90, 120];
/** Lunes primero, como se lee en Colombia (0 = domingo en la API). */
const DAYS = [
  { id: 1, label: "Lun" },
  { id: 2, label: "Mar" },
  { id: 3, label: "Mié" },
  { id: 4, label: "Jue" },
  { id: 5, label: "Vie" },
  { id: 6, label: "Sáb" },
  { id: 0, label: "Dom" },
];

const STEPS = [
  { title: "Tu barbería", icon: Store },
  { title: "Tu equipo", icon: Users },
  { title: "Servicios", icon: Scissors },
  { title: "Horario", icon: CalendarDays },
] as const;

export function SetupPage() {
  const { slug } = useParams({ from: "/panel/$slug/bienvenida" });
  const me = useMe();
  const setup = useSetup(slug);
  const skip = useSkipSetup(slug);

  const [step, setStep] = useState(0);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string>();
  const [address, setAddress] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [theme, setTheme] = useState<ThemeId>("oro");
  const [barbers, setBarbers] = useState<Barber[] | null>(null);
  const [services, setServices] = useState<Service[]>(() =>
    SERVICE_CATALOG.map(({ key, name, durationMin }) => ({
      catalogKey: key, name, durationMin, on: !!PRICES[key], price: PRICES[key] ?? "",
    })),
  );
  const [days, setDays] = useState<number[]>([2, 3, 4, 5, 6]);
  const [open, setOpen] = useState("09:00");
  const [close, setClose] = useState("19:00");

  if (me.isPending) return <PanelLoading />;
  if (isUnauthenticated(me.error)) return <Navigate to="/panel/entrar" replace />;
  const shop = me.data?.shops.find((s) => s.slug === slug);
  if (!me.data || !shop) return <Navigate to="/panel" replace />;
  if (shop.role !== "owner" || (shop.setupDone && !done)) return <Navigate to="/panel/$slug/inicio" params={{ slug }} replace />;

  // El dueño suele ser también barbero: arranca en la lista (lo puede cambiar o quitar).
  const team = barbers ?? [{ name: me.data.name.split(" ")[0] ?? "", specialty: "" }];

  const body = (): ReturnType<typeof SetupBody.safeParse> =>
    SetupBody.safeParse({
      profile: { address, whatsapp, theme },
      barbers: team.filter((b) => b.name.trim()).map((b) => ({ name: b.name, specialty: b.specialty || undefined })),
      services: services.filter((s) => s.on).map((s) => ({ catalogKey: s.catalogKey, name: s.name, durationMin: s.durationMin, priceCOP: Number(s.price || "0") })),
      hours: { days, start: open, end: close },
    });

  /** El primer error que toca este paso (o ninguno). Los pasos validan con el mismo esquema que la API. */
  const stepError = (i: number) => {
    if (i === 2 && services.some((s) => s.on && s.catalogKey && !s.price)) return "Escribe el precio de cada servicio marcado. Si es gratis, escribe 0.";
    const parsed = body();
    if (parsed.success) return undefined;
    const key = ["profile", "barbers", "services", "hours"][i];
    return parsed.error.issues.find((issue) => issue.path[0] === key)?.message;
  };

  const next = () => {
    const err = stepError(step);
    setError(err);
    if (!err) setStep(step + 1);
  };

  const finish = () => {
    const parsed = body();
    if (!parsed.success) {
      const first = parsed.error.issues[0]!;
      setStep(Math.max(0, ["profile", "barbers", "services", "hours"].indexOf(String(first.path[0]))));
      return setError(first.message);
    }
    setError(undefined);
    setup.mutate(parsed.data, { onSuccess: () => setDone(true) });
  };

  if (done) return <Done slug={slug} shopName={shop.name} />;

  const last = step === STEPS.length - 1;

  return (
    <div className="flex min-h-dvh flex-col items-center px-4 py-8 sm:py-12">
      <div className="flex w-full max-w-[640px] flex-col gap-6">
        <div className="flex items-center justify-between gap-3">
          <Brand compact />
          <button
            type="button"
            className="cursor-pointer text-sm text-muted underline-offset-4 hover:text-text hover:underline"
            onClick={() => skip.mutate()}
            disabled={skip.isPending}
          >
            {skip.isPending ? "Un momento…" : "Lo configuro después"}
          </button>
        </div>

        <div>
          <p className="text-sm text-accent">Bienvenido a {shop.name}</p>
          <h1 className="font-heading text-3xl leading-tight uppercase sm:text-4xl">Deja tu barbería lista en 2 minutos</h1>
        </div>

        {/* Pasos */}
        <ol className="grid grid-cols-4 gap-2" aria-label="Pasos">
          {STEPS.map((s, i) => {
            const state = i < step ? "done" : i === step ? "current" : "next";
            return (
              <li key={s.title} aria-current={state === "current" ? "step" : undefined} className="flex flex-col gap-2">
                <span className={`h-1.5 rounded-full transition-colors ${state === "next" ? "bg-border" : "bg-accent"}`} />
                <span className={`flex items-center gap-1.5 text-xs ${state === "current" ? "font-semibold text-text" : "text-muted"}`}>
                  {state === "done" ? <Check className="size-3.5 text-accent" aria-hidden="true" /> : <s.icon className="size-3.5" aria-hidden="true" />}
                  <span className="hidden sm:inline">{s.title}</span>
                </span>
              </li>
            );
          })}
        </ol>

        <section className="flex flex-col gap-5 rounded-[var(--radius-lg)] border border-border bg-surface p-5 sm:p-7">
          {step === 0 && (
            <Step title="Tu barbería" hint="Así te encuentran y te escriben tus clientes. Todo se puede cambiar después en Ajustes.">
              <Field label="Dirección (opcional)" value={address} maxLength={160} placeholder="Calle 30 # 8-15, Getsemaní, Cartagena" onChange={(e) => setAddress(e.target.value)} />
              <Field
                label="WhatsApp de la barbería (opcional)"
                inputMode="numeric"
                maxLength={10}
                value={whatsapp}
                placeholder="3001234567"
                hint="El celular donde te escriben tus clientes."
                onChange={(e) => setWhatsapp(e.target.value.replace(/\D/g, ""))}
              />
              <div className="flex flex-col gap-2">
                <span className="text-xs font-medium text-muted">Colores de tu web de reservas</span>
                <ThemePicker value={theme} onChange={setTheme} />
              </div>
            </Step>
          )}

          {step === 1 && (
            <Step title="Tu equipo" hint="Quiénes atienden. Cada barbero tendrá su propia agenda; los clientes eligen con quién.">
              <div className="flex flex-col gap-3">
                {team.map((b, i) => (
                  <div key={i} className="flex items-end gap-2">
                    <div className="grid flex-1 gap-2 sm:grid-cols-2">
                      <Field label={i === 0 ? "Nombre" : `Barbero ${i + 1}`} value={b.name} maxLength={60} placeholder="Ej. Carlos" onChange={(e) => setBarbers(team.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} />
                      <Field label="Especialidad (opcional)" value={b.specialty} maxLength={80} placeholder="Fades, barba…" onChange={(e) => setBarbers(team.map((x, j) => (j === i ? { ...x, specialty: e.target.value } : x)))} />
                    </div>
                    {team.length > 1 && (
                      <Button variant="quiet" aria-label={`Quitar a ${b.name || "este barbero"}`} onClick={() => setBarbers(team.filter((_, j) => j !== i))}>
                        <Trash2 className="size-4" aria-hidden="true" />
                      </Button>
                    )}
                  </div>
                ))}
              </div>
              {team.length < 15 && (
                <Button variant="ghost" className="self-start" onClick={() => setBarbers([...team, { name: "", specialty: "" }])}>
                  <Plus className="size-4" aria-hidden="true" />
                  Agregar barbero
                </Button>
              )}
            </Step>
          )}

          {step === 2 && (
            <Step title="Servicios" hint="Marca los que ofreces y ajusta duración y precio. Todos tus barberos los harán (lo cambias luego si no).">
              <div className="flex flex-col gap-2">
                {services.map((s, i) => {
                  const set = (patch: Partial<Service>) => setServices(services.map((x, j) => (j === i ? { ...x, ...patch } : x)));
                  return (
                    <div key={i} className={`grid grid-cols-2 items-center gap-2 rounded-[var(--radius-md)] border p-3 transition-colors sm:grid-cols-[1fr_20%_25%] ${s.on ? "border-accent/60 bg-accent-container/20" : "border-border"}`}>
                      <div className="col-span-2 flex min-w-0 items-center gap-2 sm:col-span-1">
                        <label className="flex cursor-pointer items-center gap-2">
                          {s.catalogKey && <img src={catalogImageUrl(s.catalogKey)} alt="" className="size-9 rounded-[var(--radius-sm)] object-cover" />}
                          <input type="checkbox" aria-label={s.name || "Otro servicio"} checked={s.on} onChange={(e) => set({ on: e.target.checked })} className="size-5 accent-[var(--accent)]" />
                        </label>
                        <input
                          aria-label="Nombre del servicio"
                          value={s.name}
                          maxLength={60}
                          onChange={(e) => set({ name: e.target.value, on: true })}
                          className="min-w-0 flex-1 bg-transparent text-sm font-medium outline-none"
                        />
                      </div>
                      <select aria-label={`Duración de ${s.name}`} value={s.durationMin} onChange={(e) => set({ durationMin: Number(e.target.value) })} className={`${controlClass} min-w-0 !min-h-9 !py-1.5`}>
                        {DURATIONS.map((d) => (
                          <option key={d} value={d}>
                            {d} min
                          </option>
                        ))}
                      </select>
                      <label className="flex min-w-0 items-center gap-1 text-sm text-muted">
                        $
                        <input
                          aria-label={`Precio de ${s.name}`}
                          inputMode="numeric"
                          value={s.price}
                          maxLength={8}
                          placeholder="Precio"
                          onChange={(e) => set({ on: s.on || !!s.catalogKey, price: e.target.value.replace(/\D/g, "") })}
                          className={`${controlClass} min-w-0 !min-h-9 !py-1.5 tabular-nums`}
                        />
                      </label>
                    </div>
                  );
                })}
              </div>
              <Button variant="ghost" className="self-start" disabled={services.length >= 20} onClick={() => setServices([...services, { on: true, name: "", durationMin: 30, price: "" }])}>
                <Plus className="size-4" aria-hidden="true" />
                Otro servicio
              </Button>
            </Step>
          )}

          {step === 3 && (
            <Step title="Horario" hint="Cuándo atienden. Todos los barberos arrancan con este horario; luego ajustas el de cada uno y sus ausencias.">
              <div className="flex flex-col gap-2">
                <span className="text-xs font-medium text-muted">Días</span>
                <div className="flex flex-wrap gap-2">
                  {DAYS.map((d) => {
                    const on = days.includes(d.id);
                    return (
                      <button
                        key={d.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setDays(on ? days.filter((x) => x !== d.id) : [...days, d.id])}
                        className={`min-h-10 min-w-14 cursor-pointer rounded-full border px-3 text-sm transition-colors ${on ? "border-accent bg-accent font-semibold text-on-accent" : "border-border bg-surface-raised text-muted hover:border-muted"}`}
                      >
                        {d.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <Field label="Abre" type="time" step={300} value={open} onChange={(e) => setOpen(e.target.value)} />
                <Field label="Cierra" type="time" step={300} value={close} onChange={(e) => setClose(e.target.value)} />
              </div>
              <Summary team={team.filter((b) => b.name.trim()).length} services={services.filter((s) => s.on)} days={days} open={open} close={close} />
            </Step>
          )}

          <FormError message={error ?? (setup.error ? errorText(setup.error) : undefined)} />

          <div className="flex items-center justify-between gap-3 border-t border-border pt-5">
            {step > 0 ? (
              <Button variant="quiet" onClick={() => (setError(undefined), setStep(step - 1))}>
                <ChevronLeft className="size-4" aria-hidden="true" />
                Atrás
              </Button>
            ) : (
              <span />
            )}
            {last ? (
              <Button onClick={finish} loading={setup.isPending} loadingText="Creando tu barbería…">
                Crear mi barbería
              </Button>
            ) : (
              <Button onClick={next}>Siguiente</Button>
            )}
          </div>
        </section>
      </div>
    </div>
  );
}

function Step({ title, hint, children }: { title: string; hint: string; children: ReactNode }) {
  return (
    <>
      <div>
        <h2 className="text-xl font-semibold">{title}</h2>
        <p className="mt-1 text-sm text-muted">{hint}</p>
      </div>
      {children}
    </>
  );
}

function Summary({ team, services, days, open, close }: { team: number; services: Service[]; days: number[]; open: string; close: string }) {
  const dayNames = DAYS.filter((d) => days.includes(d.id)).map((d) => d.label);
  return (
    <div className="flex flex-col gap-1.5 rounded-[var(--radius-md)] border border-border bg-surface-raised p-4 text-sm">
      <p className="font-semibold">Vas a crear</p>
      <p className="text-muted">
        {team} {team === 1 ? "barbero" : "barberos"} · {services.length} {services.length === 1 ? "servicio" : "servicios"}
        {services.length > 0 && ` (desde ${cop(Math.min(...services.map((s) => Number(s.price || "0"))))})`}
      </p>
      <p className="text-muted">
        {dayNames.join(", ") || "Sin días"} · {open} a {close}
      </p>
    </div>
  );
}

function Done({ slug, shopName }: { slug: string; shopName: string }) {
  return (
    <div className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="flex w-full max-w-[520px] flex-col items-center gap-6 rounded-[var(--radius-lg)] border border-border bg-surface p-7 text-center sm:p-9">
        <span className="flex size-16 items-center justify-center rounded-full bg-success-container text-success">
          <Check className="size-8" aria-hidden="true" />
        </span>
        <div>
          <h1 className="font-heading text-3xl uppercase">¡{shopName} está lista!</h1>
          <p className="mt-2 text-sm text-muted">Tu agenda, tus barberos y tus servicios ya están creados. Lo que sigue:</p>
        </div>
        <div className="grid w-full gap-3 text-left">
          <NextStep
            icon={MessageCircle}
            title="Conecta tu WhatsApp"
            text="Para que tus clientes reserven escribiéndote."
            to="/panel/$slug/ajustes"
            slug={slug}
          />
          <NextStep icon={CalendarDays} title="Mira tu agenda" text="Agenda una cita de prueba o las de quienes te llaman." to="/panel/$slug/agenda" slug={slug} />
        </div>
        <Link to="/panel/$slug/inicio" params={{ slug }} className="text-sm text-muted underline-offset-4 hover:text-text hover:underline">
          Ir al inicio del panel
        </Link>
      </div>
    </div>
  );
}

function NextStep({
  icon: Icon,
  title,
  text,
  to,
  slug,
}: {
  icon: typeof Check;
  title: string;
  text: string;
  to: "/panel/$slug/ajustes" | "/panel/$slug/agenda";
  slug: string;
}) {
  return (
    <Link
      to={to}
      params={{ slug }}
      className="flex items-center gap-3 rounded-[var(--radius-md)] border border-border bg-surface-raised p-4 transition-colors hover:border-accent"
    >
      <span className="flex size-10 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-accent-container text-on-accent-container">
        <Icon className="size-5" aria-hidden="true" />
      </span>
      <span className="flex flex-col">
        <span className="font-semibold">{title}</span>
        <span className="text-sm text-muted">{text}</span>
      </span>
    </Link>
  );
}
