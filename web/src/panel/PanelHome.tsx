// /panel: si hay sesión, lleva al Inicio de la (primera) barbería; si no, a entrar.

import { Navigate } from "@tanstack/react-router";
import { isUnauthenticated, useMe } from "./hooks";
import { PanelLoading } from "./PanelLoading";
import { AuthLayout, FormError } from "./ui";
import { errorText } from "./AuthPages";

export function PanelHome() {
  const me = useMe();
  if (me.isPending) return <PanelLoading />;
  if (isUnauthenticated(me.error)) return <Navigate to="/panel/entrar" replace />;
  if (me.error) return <AuthLayout title="Panel"><FormError message={errorText(me.error)} /></AuthLayout>;
  const first = me.data.shops[0];
  if (!first) return <AuthLayout title="Sin barberías" subtitle="Tu cuenta todavía no administra ninguna barbería." />;
  if (first.role === "barber") return <Navigate to="/panel/$slug/mis-citas" params={{ slug: first.slug }} replace />;
  // Barbería recién creada (fase 7a): primero el asistente de bienvenida.
  if (first.role === "owner" && !first.setupDone) return <Navigate to="/panel/$slug/bienvenida" params={{ slug: first.slug }} replace />;
  return <Navigate to="/panel/$slug/inicio" params={{ slug: first.slug }} replace />;
}
