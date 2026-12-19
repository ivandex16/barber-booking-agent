// Avisos automáticos al guardar: cada mutación del panel dice en su `meta` qué mostrar
// ("Horario guardado" / "No se pudo guardar el horario") y aquí se conecta con los toasts.
// Así ninguna pantalla tiene que acordarse de avisar, y todas avisan igual.

import { MutationCache } from "@tanstack/react-query";
import { ZodError } from "zod";
import { ApiError } from "./api/client";
import { toast, type ToastInput } from "./toast";

/** Qué avisar. success puede depender de la respuesta (ej. "con 2 citas por fuera"). */
export interface FeedbackMeta extends Record<string, unknown> {
  success?: string | ToastInput | ((data: unknown) => (ToastInput & { tone?: "success" | "warning" }) | string | null);
  /** Título del error; la descripción es el mensaje de la API ("Luis tiene 2 citas por delante…"). */
  error?: string;
}

declare module "@tanstack/react-query" {
  interface Register {
    mutationMeta: FeedbackMeta;
  }
}

/** El texto que se le muestra a la persona para un error de la API o de la red. */
export function describeError(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.code === "invalid_arguments") return "Revisa los datos del formulario.";
    if (err.status >= 500) return "Algo falló de nuestro lado. Inténtalo de nuevo en un momento.";
    return err.message;
  }
  // La API respondió, pero con una forma distinta a la del contrato (web y API de versiones distintas).
  if (err instanceof ZodError) return "La respuesta del servidor no es la esperada. Recarga la página e inténtalo de nuevo.";
  return "No pudimos conectarnos. Revisa tu internet e inténtalo de nuevo.";
}

export const feedbackCache = () =>
  new MutationCache({
    onSuccess: (data, _vars, _ctx, mutation) => {
      const s = mutation.meta?.success;
      if (!s) return;
      const msg = typeof s === "function" ? s(data) : s;
      if (!msg) return;
      if (typeof msg === "string") return void toast.success(msg);
      const { tone, ...rest } = msg as ToastInput & { tone?: "success" | "warning" };
      if (tone === "warning") toast.warning(rest);
      else toast.success(rest);
    },
    onError: (err, _vars, _ctx, mutation) => {
      const title = mutation.meta?.error;
      if (!title) return;
      toast.error({ title, description: describeError(err) });
    },
  });
