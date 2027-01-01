// Marco de las páginas del panel de una barbería: revisa la sesión y que la barbería sea tuya.
//   - Computador (lg+): menú lateral fijo (marca, barbería, secciones, usuario y salir).
//   - Celular: barra arriba (barbería y usuario) y pestañas abajo (Inicio, Agenda, Barberos, Más).
//   - Más reúne Clientes, Servicios, Promociones (si están encendidas) y Ajustes. En computador todas las secciones van en el menú lateral.

import { can } from "./permissions";
import { Link, Navigate, useNavigate } from "@tanstack/react-router";
import { BadgePercent, CalendarDays, ChevronRight, ChevronsUpDown, Contact, Ellipsis, LayoutDashboard, LogOut, Scissors, Settings, Users, UsersRound, type LucideIcon } from "lucide-react";
import { createContext, useContext, useState, type ReactNode } from "react";
import { ROLES, type OwnerResponse } from "@contract";
import { errorText } from "./AuthPages";
import { isUnauthenticated, useLogout, useMe, useNotifications, useProfile } from "./hooks";
import { NoticeBell, NoticeSheet, useNoticeToasts } from "./NoticeSheet";
import { PanelLoading } from "./PanelLoading";
import { AuthLayout, Avatar, Brand, Button, FormError, Sheet } from "./ui";

export type PanelShop = OwnerResponse["shops"][number];
export type Section = "inicio" | "agenda" | "clientes" | "barberos" | "servicios" | "promociones" | "ajustes" | "equipo";

const SECTIONS: Array<{ id: Section; label: string; icon: LucideIcon }> = [
  { id: "inicio", label: "Inicio", icon: LayoutDashboard },
  { id: "agenda", label: "Agenda", icon: CalendarDays },
  { id: "clientes", label: "Clientes", icon: Contact },
  { id: "barberos", label: "Barberos", icon: Users },
  { id: "servicios", label: "Servicios", icon: Scissors },
  { id: "promociones", label: "Promociones", icon: BadgePercent },
  { id: "ajustes", label: "Ajustes", icon: Settings },
  { id: "equipo", label: "Equipo", icon: UsersRound },
];
/** En el celular caben tres pestañas más "Más"; el resto va dentro de "Más". */
const MOBILE_TABS: Section[] = ["inicio", "agenda", "barberos"];


/** Enlace a una sección (las rutas tienen tipos distintos, por eso un switch). */
function SectionLink({ slug, id, className, children, current }: { slug: string; id: Section; className: string; children: ReactNode; current: boolean }) {
  const common = { className, "aria-current": current ? ("page" as const) : undefined };
  if (id === "inicio") return <Link to="/panel/$slug/inicio" params={{ slug }} {...common}>{children}</Link>;
  if (id === "agenda") return <Link to="/panel/$slug/agenda" params={{ slug }} search={{}} {...common}>{children}</Link>;
  if (id === "clientes") return <Link to="/panel/$slug/clientes" params={{ slug }} {...common}>{children}</Link>;
  if (id === "servicios") return <Link to="/panel/$slug/servicios" params={{ slug }} {...common}>{children}</Link>;
  if (id === "promociones") return <Link to="/panel/$slug/promociones" params={{ slug }} {...common}>{children}</Link>;
  if (id === "equipo") return <Link to="/panel/$slug/equipo" params={{ slug }} {...common}>{children}</Link>;
  if (id === "ajustes") return <Link to="/panel/$slug/ajustes" params={{ slug }} {...common}>{children}</Link>;
  return <Link to="/panel/$slug/barberos" params={{ slug }} {...common}>{children}</Link>;
}

const NoticeContext = createContext<{ unread: number; onOpen: () => void } | null>(null);

export function DesktopNoticeBell() {
  const bell = useContext(NoticeContext);
  return bell && <div className="hidden shrink-0 lg:flex"><NoticeBell {...bell} /></div>;
}

export function PanelFrame({
  slug,
  section,
  focus = false,
  children,
}: {
  slug: string;
  section: Section | "mis-citas";
  focus?: boolean;
  children: (ctx: { shop: PanelShop; me: OwnerResponse }) => ReactNode;
}) {
  const me = useMe();
  const logout = useLogout();
  const activeShop = me.data?.shops.find((s) => s.slug === slug);
  const logoUrl = useProfile(slug, !!activeShop && activeShop.role !== "barber").data?.logoUrl ?? null; // fase 5c: el logo de la barbería, si subió uno
  const navigate = useNavigate();
  const [more, setMore] = useState(false);
  const [noticesOpen, setNoticesOpen] = useState(false);
  const notices = useNotifications(slug, me.data?.id, !!activeShop, activeShop?.barberId);

  useNoticeToasts(activeShop, me.data?.id, notices, noticesOpen, setNoticesOpen);

  if (me.isPending) return <PanelLoading />;
  if (isUnauthenticated(me.error)) return <Navigate to="/panel/entrar" search={{ next: `/panel/${slug}/${section}` }} replace />;
  if (me.error) return <AuthLayout title="Panel"><FormError message={errorText(me.error)} /></AuthLayout>;
  const shop = activeShop;
  if (!shop) {
    return (
      <AuthLayout title="No encontramos esa barbería" subtitle="No está en tu cuenta.">
        <Link to="/panel" className="font-semibold text-accent">
          Ir a mi panel
        </Link>
      </AuthLayout>
    );
  }
  // Barbería recién creada (fase 7a): el dueño pasa primero por el asistente de bienvenida.
  if (shop.role === "owner" && !shop.setupDone) return <Navigate to="/panel/$slug/bienvenida" params={{ slug }} replace />;

  const accessible = (id: Section) => {
    if (id === "equipo") return shop.role === "owner";
    if (id === "clientes") return can(shop, "clients.manage");
    return true;
  };
  if (shop.role === "barber" && section !== "mis-citas") return <Navigate to="/panel/$slug/mis-citas" params={{ slug }} replace />;
  if (section === "mis-citas" ? shop.role !== "barber" : !accessible(section)) return <Navigate to="/panel/$slug/inicio" params={{ slug }} replace />;
  const sections = SECTIONS.filter(({ id }) => accessible(id) && (id !== "promociones" || shop.promotionsEnabled));
  const exit = () => logout.mutate(undefined, { onSuccess: () => void navigate({ to: "/panel/entrar" }) });
  const switchShop = (to: string) => void navigate({ to: "/panel/$slug/inicio", params: { slug: to } });

  const shopSwitcher = (
    <label className="relative flex w-full items-center justify-between gap-2 rounded-[var(--radius-md)] border border-border bg-surface-raised px-3 py-2.5 hover:border-muted">
      {logoUrl && <img src={logoUrl} alt="" className="size-9 shrink-0 rounded-[var(--radius-sm)] bg-bg object-contain p-0.5" />}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-xs font-medium">{shop.name}</span>
        <span className="truncate text-xs text-muted">{me.data.shops.length > 1 ? `${me.data.shops.length} barberías` : "Tu barbería"}</span>
      </span>
      {me.data.shops.length > 1 && <ChevronsUpDown className="size-4 shrink-0 text-muted" aria-hidden="true" />}
      {me.data.shops.length > 1 && (
        <select aria-label="Cambiar de barbería" className="absolute inset-0 cursor-pointer opacity-0" value={slug} onChange={(e) => switchShop(e.target.value)}>
          {me.data.shops.map((s) => (
            <option key={s.slug} value={s.slug}>
              {s.name}
            </option>
          ))}
        </select>
      )}
    </label>
  );

  const bell = { unread: notices.inbox.data?.unread ?? 0, onOpen: () => setNoticesOpen(true) };
  const sheet = noticesOpen && <NoticeSheet shop={shop} notices={notices} onClose={() => setNoticesOpen(false)} />;
  if (section === "mis-citas") {
    return (
      <div className="mx-auto min-h-dvh max-w-[var(--content-max)]">
        {sheet}
        <header className="flex items-center gap-2 border-b border-border p-4">
          <div className="min-w-0 flex-1">{shopSwitcher}</div>
          <span className="max-w-1/3 truncate text-sm font-semibold">{me.data.name}</span>
          <NoticeBell {...bell} />
          <Button variant="quiet" aria-label="Salir" onClick={exit}><LogOut className="size-5" /></Button>
        </header>
        <main className="flex flex-col gap-4 p-4">{children({ shop, me: me.data })}</main>
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh">
      {sheet}
      {/* ---------- Computador: menú lateral ---------- */}
      <aside className="sticky top-0 hidden h-dvh overflow-y-auto w-[248px] shrink-0 flex-col justify-between border-r border-border bg-surface p-5 lg:flex">
        <div className="flex flex-col gap-6">
          <div className="pl-1">
            <Brand />
          </div>
          {shopSwitcher}
          <nav aria-label="Navegación principal" className="flex flex-col gap-1">
            {sections.map(({ id, label, icon: Icon }) => (
              <SectionLink
                key={id}
                slug={slug}
                id={id}
                current={section === id}
                className={`flex min-h-11 items-center gap-3 rounded-[var(--radius-md)] px-3 text-sm transition-colors duration-150 ${
                  section === id ? "bg-accent-container font-semibold text-on-accent-container" : "text-muted hover:bg-surface-raised hover:text-text"
                }`}
              >
                <Icon className="size-4 shrink-0" aria-hidden="true" />
                {label}
              </SectionLink>
            ))}
          </nav>
        </div>
        <div className="flex items-center justify-between gap-2 border-t border-border pt-4">
          <div className="flex min-w-0 items-center gap-2.5">
            <Avatar name={me.data.name} />
            <div className="min-w-0">
              <span className="block truncate text-xs font-medium">{me.data.name}</span>
              <span className="block text-xs text-muted">{ROLES[shop.role].label}</span>
            </div>
          </div>
          <button
            type="button"
            onClick={exit}
            disabled={logout.isPending}
            aria-label="Salir"
            title="Salir"
            className="flex size-9 cursor-pointer items-center justify-center rounded-[var(--radius-md)] text-muted transition-colors hover:bg-surface-raised hover:text-danger"
          >
            <LogOut className="size-4" aria-hidden="true" />
          </button>
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* ---------- Celular: barra de arriba ---------- */}
        {!focus && <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-3 border-b border-border bg-surface px-4 lg:hidden">
          <span className="flex min-w-0 items-center gap-2.5">
            {logoUrl ? <img src={logoUrl} alt="" className="size-8 shrink-0 rounded-[var(--radius-sm)] object-contain" /> : <Brand compact />}
            <span className="truncate text-sm font-semibold">{shop.name}</span>
          </span>
          <span className="flex shrink-0 items-center gap-2">
            <NoticeBell {...bell} />
            <span className="text-xs text-muted">{ROLES[shop.role].label}</span>
            <Avatar name={me.data.name} size="sm" />
          </span>
        </header>}

        <NoticeContext.Provider value={bell}>
          <div className={`flex flex-1 flex-col lg:pb-10 ${focus ? "" : "pb-24"}`}>{children({ shop, me: me.data })}</div>
        </NoticeContext.Provider>

        {/* ---------- Celular: pestañas de abajo ---------- */}
        {!focus && <nav aria-label="Navegación" className="fixed inset-x-0 bottom-0 z-30 grid h-16 grid-cols-4 border-t border-border bg-surface px-2 lg:hidden">
          {sections.filter((s) => MOBILE_TABS.includes(s.id)).map(({ id, label, icon: Icon }) => (
            <SectionLink
              key={id}
              slug={slug}
              id={id}
              current={section === id}
              className={`flex flex-col items-center justify-center gap-1 text-xs ${section === id ? "font-semibold text-accent" : "text-muted"}`}
            >
              <Icon className="size-5" aria-hidden="true" />
              {label}
            </SectionLink>
          ))}
          <button
            type="button"
            onClick={() => setMore(true)}
            className={`flex cursor-pointer flex-col items-center justify-center gap-1 text-xs ${MOBILE_TABS.includes(section) ? "text-muted" : "font-semibold text-accent"}`}
          >
            <Ellipsis className="size-5" aria-hidden="true" />
            Más
          </button>
        </nav>}
      </div>

      {more && (
        <Sheet title="Más" onClose={() => setMore(false)}>
          <div className="flex items-center gap-3">
            <Avatar name={me.data.name} size="lg" />
            <div className="min-w-0">
              <p className="truncate font-semibold">{me.data.name}</p>
              <p className="truncate text-sm text-muted">
                {me.data.email} · {ROLES[shop.role].label}
              </p>
            </div>
          </div>
          <nav aria-label="Más secciones" className="flex flex-col divide-y divide-border rounded-[var(--radius-md)] border border-border">
            {sections.filter((s) => !MOBILE_TABS.includes(s.id)).map(({ id, label, icon: Icon }) => (
              <SectionLink key={id} slug={slug} id={id} current={section === id} className="flex min-h-12 items-center gap-3 px-3 text-sm">
                <Icon className="size-4 text-accent" aria-hidden="true" />
                <span className="flex-1">{label}</span>
                <ChevronRight className="size-4 text-muted" aria-hidden="true" />
              </SectionLink>
            ))}
          </nav>
          {shopSwitcher}
          <Button variant="danger" loading={logout.isPending} onClick={exit}>
            <LogOut className="size-4" aria-hidden="true" />
            Salir
          </Button>
        </Sheet>
      )}
    </div>
  );
}

/** Encabezado de página: fecha o contexto arriba, título grande, acciones a la derecha. */
export function PageHeader({ eyebrow, title, description, actions }: { eyebrow?: ReactNode; description?: ReactNode; title: ReactNode; actions?: ReactNode }) {
  return (
    <header className={`flex flex-wrap justify-between gap-4 ${description ? "items-center max-lg:gap-y-0" : "items-end"}`}>
      <div className="min-w-0">
        {eyebrow && <p className="text-xs font-medium text-muted first-letter:uppercase">{eyebrow}</p>}
        <h1 className="mt-1 font-heading text-[32px] leading-9 tracking-[0.02em] uppercase lg:text-[40px] lg:leading-[44px]">{title}</h1>
        {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      </div>
      <div className={`flex-wrap items-center gap-3 ${actions ? "flex" : "hidden lg:flex"}`}>
        <DesktopNoticeBell />
        {actions}
      </div>
    </header>
  );
}

/** Contenedor del contenido de cada página (márgenes iguales en todas). */
export function PageBody({ children, compact = false }: { children: ReactNode; compact?: boolean }) {
  return <main className={`mx-auto flex w-full max-w-[1280px] flex-col px-4 py-5 lg:px-8 lg:py-8 ${compact ? "gap-4 lg:gap-6" : "gap-6"}`}>{children}</main>;
}
