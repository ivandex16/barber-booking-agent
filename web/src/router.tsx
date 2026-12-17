// Rutas de la web (TanStack Router, rutas en código). Dos mundos en la misma app:
//   - Reserva del cliente: / y /reservar?t=… (el enlace de WhatsApp). Igual que antes.
//   - Panel del dueño: /panel/… (cuenta, agenda y barberos).
// Vercel manda cualquier ruta a index.html (web/vercel.json); aquí se decide qué pantalla va.

import { createRootRoute, createRoute, createRouter, Outlet } from "@tanstack/react-router";
import { z } from "zod";
import { ThemeSwitcher } from "./dev/ThemeSwitcher";
import { AgendaPage } from "./panel/AgendaPage";
import { ForgotPage, LoginPage, RegisterPage, ResetPage } from "./panel/AuthPages";
import { BarbersPage } from "./panel/BarbersPage";
import { PanelHome } from "./panel/PanelHome";
import { Wizard } from "./wizard/Wizard";

const rootRoute = createRootRoute({
  component: () => (
    <div className="mx-auto min-h-dvh bg-bg">
      <Outlet />
      {import.meta.env.DEV && <ThemeSwitcher />}
    </div>
  ),
});

/** La reserva ocupa el ancho de un celular, como siempre. */
const Booking = () => (
  <div className="mx-auto max-w-[var(--content-max)]">
    <Wizard />
  </div>
);

const homeRoute = createRoute({ getParentRoute: () => rootRoute, path: "/", component: Booking });
const bookingRoute = createRoute({ getParentRoute: () => rootRoute, path: "/reservar", component: Booking });

const panelRoute = createRoute({ getParentRoute: () => rootRoute, path: "/panel", component: PanelHome });
const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/panel/entrar",
  // ?next=/panel/filo/agenda: a dónde volver después de entrar (solo rutas del panel).
  validateSearch: z.object({ next: z.string().startsWith("/panel/").optional() }),
  component: LoginPage,
});
const registerRoute = createRoute({ getParentRoute: () => rootRoute, path: "/panel/registro", component: RegisterPage });
const forgotRoute = createRoute({ getParentRoute: () => rootRoute, path: "/panel/olvide", component: ForgotPage });
const resetRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/panel/restablecer",
  validateSearch: z.object({ t: z.string().optional() }),
  component: ResetPage,
});
const agendaRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/panel/$slug/agenda",
  // ?dia=2026-12-15&vista=semana: el día y la vista quedan en la URL (atrás del navegador y enlaces funcionan).
  validateSearch: z.object({
    dia: z.iso.date().optional(),
    vista: z.enum(["dia", "semana"]).optional(),
  }),
  component: AgendaPage,
});

const barbersRoute = createRoute({ getParentRoute: () => rootRoute, path: "/panel/$slug/barberos", component: BarbersPage });

const routeTree = rootRoute.addChildren([
  homeRoute,
  bookingRoute,
  panelRoute,
  loginRoute,
  registerRoute,
  forgotRoute,
  resetRoute,
  agendaRoute,
  barbersRoute,
]);

export const router = createRouter({ routeTree, defaultPreload: "intent" });

// Así useNavigate, Link y useSearch conocen las rutas y sus parámetros (errores de tipos si te equivocas).
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
