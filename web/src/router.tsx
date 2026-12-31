// Rutas de la web (TanStack Router, rutas en código). Dos mundos en la misma app:
//   - Reserva del cliente: / y /reservar?t=… (el enlace de WhatsApp). Igual que antes.
//   - Panel del dueño: /panel/… (cuenta, agenda y barberos).
// Vercel manda cualquier ruta a index.html (web/vercel.json); aquí se decide qué pantalla va.

import { createRootRoute, createRoute, createRouter, Outlet, useLocation } from "@tanstack/react-router";
import { z } from "zod";
import { ThemeSwitcher } from "./dev/ThemeSwitcher";
import { Toaster } from "./toast";
import { TeamPage } from "./panel/TeamPage";
import { InvitationPage } from "./panel/InvitationPage";
import { AgendaPage } from "./panel/AgendaPage";
import { ForgotPage, LoginPage, RegisterPage, ResetPage } from "./panel/AuthPages";
import { BarberPage } from "./panel/BarberPage";
import { BarbersPage } from "./panel/BarbersPage";
import { ClientPage } from "./panel/ClientPage";
import { ClientsPage } from "./panel/ClientsPage";
import { InicioPage } from "./panel/InicioPage";
import { MyAppointmentsPage } from "./panel/MyAppointmentsPage";
import { NewPromotionPage, EditPromotionPage } from "./panel/PromotionEditor";
import { templates, type Template } from "./panel/promotionForm";
import { PromotionsPage } from "./panel/PromotionsPage";
import { ServicesPage } from "./panel/ServicesPage";
import { SettingsPage } from "./panel/SettingsPage";
import { SetupPage } from "./panel/SetupPage";
import { PanelHome } from "./panel/PanelHome";
import { Wizard } from "./wizard/Wizard";

/** El panel siempre va en negro y dorado (diseño de Stitch, design/stitch); la reserva usa el tema elegido. */
function Root() {
  const { pathname } = useLocation();
  const panel = pathname.startsWith("/panel") || pathname.startsWith("/invitacion/");
  return (
    <div className={`mx-auto min-h-dvh bg-bg text-text ${panel ? "panel" : ""}`} data-theme={panel ? "oro" : undefined}>
      <Outlet />
      {panel && <Toaster />}
      {import.meta.env.DEV && !panel && <ThemeSwitcher />}
    </div>
  );
}

const rootRoute = createRootRoute({ component: Root });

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
    cita: z.string().optional(),
  }),
  component: AgendaPage,
});

const inicioRoute = createRoute({ getParentRoute: () => rootRoute, path: "/panel/$slug/inicio", component: InicioPage });
const clientsRoute = createRoute({ getParentRoute: () => rootRoute, path: "/panel/$slug/clientes", component: ClientsPage });
const clientRoute = createRoute({ getParentRoute: () => rootRoute, path: "/panel/$slug/clientes/$clientId", component: ClientPage });
const barbersRoute = createRoute({ getParentRoute: () => rootRoute, path: "/panel/$slug/barberos", component: BarbersPage });
const promotionsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/panel/$slug/promociones",
  validateSearch: z.object({ promo: z.uuid().optional() }),
  component: PromotionsPage,
});
const paso = z.union([z.literal(1), z.literal(2), z.literal(3)]).catch(1);
const newPromotionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/panel/$slug/promociones/nueva",
  validateSearch: z.object({ paso, plantilla: z.enum(Object.keys(templates) as Template[]).catch("blank") }),
  component: NewPromotionPage,
});
const editPromotionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/panel/$slug/promociones/$promotionId/editar",
  validateSearch: z.object({ paso }),
  component: EditPromotionPage,
});
const servicesRoute = createRoute({ getParentRoute: () => rootRoute, path: "/panel/$slug/servicios", component: ServicesPage });
const myRoute = createRoute({ getParentRoute: () => rootRoute, path: "/panel/$slug/mis-citas", component: MyAppointmentsPage });
const teamRoute = createRoute({ getParentRoute: () => rootRoute, path: "/panel/$slug/equipo", component: TeamPage });
const invitationRoute = createRoute({ getParentRoute: () => rootRoute, path: "/invitacion/$token", component: InvitationPage });
const settingsRoute = createRoute({ getParentRoute: () => rootRoute, path: "/panel/$slug/ajustes", component: SettingsPage });
// Fase 7a: asistente de bienvenida de una barbería recién creada.
const setupRoute = createRoute({ getParentRoute: () => rootRoute, path: "/panel/$slug/bienvenida", component: SetupPage });
const barberRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/panel/$slug/barberos/$barberId",
  // ?tab=ausencias: la pestaña queda en la URL.
  validateSearch: z.object({ tab: z.enum(["horario", "ausencias", "datos"]).optional() }),
  component: BarberPage,
});

const routeTree = rootRoute.addChildren([
  homeRoute,
  bookingRoute,
  panelRoute,
  loginRoute,
  registerRoute,
  forgotRoute,
  resetRoute,
  inicioRoute,
  agendaRoute,
  clientsRoute,
  clientRoute,
  barbersRoute,
  barberRoute,
  servicesRoute,
  promotionsRoute,
  newPromotionRoute,
  editPromotionRoute,
  settingsRoute,
  myRoute,
  teamRoute,
  invitationRoute,
  setupRoute,
]);

export const router = createRouter({ routeTree, defaultPreload: "intent" });

// Así useNavigate, Link y useSearch conocen las rutas y sus parámetros (errores de tipos si te equivocas).
declare module "@tanstack/react-router" {
  interface Register {
    router: typeof router;
  }
}
