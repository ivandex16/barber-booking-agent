import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App";
import "./index.css";
import { applyTheme, initialTheme } from "./theme/themes";

// El tema se aplica antes de pintar para que no "parpadee" el tema por defecto.
applyTheme(initialTheme());

/** En desarrollo, con VITE_USE_MOCKS=true, MSW responde en lugar de la API real. */
async function enableMocks() {
  if (!import.meta.env.DEV || import.meta.env.VITE_USE_MOCKS !== "true") return;
  const { worker } = await import("./mocks/browser");
  // MSW 3: "onUnhandledFrame" (en MSW 2 se llamaba onUnhandledRequest). bypass = lo que no simulamos va a la red.
  await worker.start({ onUnhandledFrame: "bypass", quiet: true });
  console.info("[web] Usando datos simulados (MSW). Pon VITE_USE_MOCKS=false para usar la API real.");
}

const queryClient = new QueryClient();

void enableMocks().then(() => {
  createRoot(document.getElementById("root")!).render(
    <StrictMode>
      <QueryClientProvider client={queryClient}>
        <App />
      </QueryClientProvider>
    </StrictMode>,
  );
});
