// Marco de las páginas del panel de una barbería: revisa la sesión y que la barbería sea tuya,
// y pone arriba la cabecera (nombre, cambiar de barbería, salir) y las pestañas Agenda / Barberos.

import { Link, Navigate, useNavigate } from "@tanstack/react-router";
import type { ReactNode } from "react";
import type { OwnerResponse } from "@contract";
import { errorText } from "./AuthPages";
import { isUnauthenticated, useLogout, useMe } from "./hooks";
import { PanelLoading } from "./PanelHome";
import { AuthLayout, Button, FormError } from "./ui";

export type PanelShop = OwnerResponse["shops"][number];
type Section = "agenda" | "barberos";

const SECTIONS: Array<{ id: Section; label: string }> = [
  { id: "agenda", label: "Agenda" },
  { id: "barberos", label: "Barberos" },
];

export function PanelFrame({
  slug,
  section,
  children,
}: {
  slug: string;
  section: Section;
  children: (ctx: { shop: PanelShop; me: OwnerResponse }) => ReactNode;
}) {
  const me = useMe();
  const logout = useLogout();
  const navigate = useNavigate();

  if (me.isPending) return <PanelLoading />;
  if (isUnauthenticated(me.error)) return <Navigate to="/panel/entrar" search={{ next: `/panel/${slug}/${section}` }} replace />;
  if (me.error) return <AuthLayout title="Panel"><FormError message={errorText(me.error)} /></AuthLayout>;
  const shop = me.data.shops.find((s) => s.slug === slug);
  if (!shop) {
    return (
      <AuthLayout title="No encontramos esa barbería" subtitle="No está en tu cuenta.">
        <Link to="/panel" className="font-semibold text-accent">
          Ir a mi panel
        </Link>
      </AuthLayout>
    );
  }

  const tabClass = (active: boolean) =>
    `border-b-2 px-1 pb-2 text-sm font-bold transition-colors ${active ? "border-accent text-text" : "border-transparent text-muted hover:text-text"}`;

  return (
    <div className="flex min-h-dvh flex-col pb-28">
      <header className="flex flex-col gap-3 border-b border-border px-4 pt-3">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 flex-col">
            <span className="truncate font-heading text-xl leading-none uppercase">{shop.name}</span>
            <span className="truncate text-xs text-muted">{me.data.name}</span>
          </div>
          <div className="flex items-center gap-2">
            {me.data.shops.length > 1 && (
              <select
                aria-label="Cambiar de barbería"
                className="rounded-[var(--radius-md)] border border-border bg-surface px-2 py-2 text-sm"
                value={slug}
                onChange={(e) => void navigate({ to: "/panel/$slug/agenda", params: { slug: e.target.value }, search: {} })}
              >
                {me.data.shops.map((s) => (
                  <option key={s.slug} value={s.slug}>
                    {s.name}
                  </option>
                ))}
              </select>
            )}
            <Button
              variant="ghost"
              className="px-3 py-2 text-sm"
              loading={logout.isPending}
              onClick={() => logout.mutate(undefined, { onSuccess: () => void navigate({ to: "/panel/entrar" }) })}
            >
              Salir
            </Button>
          </div>
        </div>
        <nav aria-label="Secciones del panel" className="flex gap-5">
          {SECTIONS.map((s) =>
            s.id === "agenda" ? (
              <Link key={s.id} to="/panel/$slug/agenda" params={{ slug }} search={{}} className={tabClass(section === s.id)} aria-current={section === s.id ? "page" : undefined}>
                {s.label}
              </Link>
            ) : (
              <Link key={s.id} to="/panel/$slug/barberos" params={{ slug }} className={tabClass(section === s.id)} aria-current={section === s.id ? "page" : undefined}>
                {s.label}
              </Link>
            ),
          )}
        </nav>
      </header>
      {children({ shop, me: me.data })}
    </div>
  );
}
