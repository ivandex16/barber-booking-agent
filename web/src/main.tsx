import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import { feedbackCache } from "./feedback";
import "./index.css";
import { applyTheme, initialTheme } from "./theme/themes";

// Tras publicar, una pestaña abierta puede pedir un archivo que ya no existe.
// Compartimos la marca con lazyRouteComponent para que el mismo fallo no recargue dos veces.
window.addEventListener("vite:preloadError", (event) => {
  const key = `tanstack_router_reload:${event.payload.message}`;
  try {
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, "1");
  } catch {
    // Si el navegador bloquea el almacenamiento, no podemos evitar un ciclo de recargas.
    return;
  }
  event.preventDefault();
  window.location.reload();
});

// El tema se aplica antes de pintar para que no "parpadee" el tema por defecto.
applyTheme(initialTheme());

/** En desarrollo, con VITE_USE_MOCKS=true, MSW responde en lugar de la API real. */
async function enableMocks() {
  if (!import.meta.env.DEV || import.meta.env.VITE_USE_MOCKS !== "true") return;
  try {
    const { worker } = await import("./mocks/browser");
    // MSW 3: "onUnhandledFrame" (en MSW 2 se llamaba onUnhandledRequest). bypass = lo que no simulamos va a la red.
    await worker.start({ onUnhandledFrame: "bypass", quiet: true });
    console.info("[web] Usando datos simulados (MSW). Pon VITE_USE_MOCKS=false para usar la API real.");
  } catch (err) {
    // Algunos navegadores (webviews, navegadores embebidos, modo privado) no permiten Service Workers.
    // En vez de dejar la pantalla en blanco, se sigue sin simulador: las llamadas van a la API real.
    console.warn("[web] MSW no pudo arrancar; se usará la API real.", err);
  }
}

// mutationCache: avisos de "guardado" / "no se pudo guardar" para todo el panel (feedback.ts).
const queryClient = new QueryClient({ mutationCache: feedbackCache() });

void enableMocks().then(() => {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </StrictMode>,
  );
});
