// Conecta los pasos del wizard con el historial del navegador.
//
// Sin esto, el botón "atrás" del celular (o del navegador) SALE de la página en vez de volver
// al paso anterior.
//
// Regla: el historial siempre refleja el ORDEN de los pasos (1 → 2 → 3 → 4), no el orden en que
// se visitaron. Así "atrás" siempre lleva al paso anterior, aunque antes se haya usado "Cambiar":
//   - avanzar un paso   → pushState (una entrada nueva; las entradas "adelante" se descartan);
//   - volver a un paso  → history.go(-n) (se retrocede en el historial, no se agrega nada);
//   - atrás/adelante del navegador → popstate → el wizard va a ese paso, si tiene sentido;
//   - en "¡Listo!" el atrás no hace nada: la reserva ya se hizo y el enlace se gastó.
// La URL no cambia: solo se guarda el paso en history.state.

import { useEffect, useRef } from "react";
import type { Step } from "./state";

const ORDER: Step[] = ["barber", "service", "time", "review", "done"];

export function useStepHistory(step: Step, goTo: (step: Step) => void, canShow: (step: Step) => boolean) {
  useOrderedSteps(ORDER, step, goTo, canShow);
}

export function useOrderedSteps<T extends string>(order: readonly T[], step: T, goTo: (step: T) => void, canShow: (step: T) => boolean) {
  type HistoryState = { wizardStep?: T } | null;
  const current = useRef(step);
  /** Paso al que nos llevó el navegador: al llegar ahí no se toca el historial. */
  const arrivedFromHistory = useRef<T | null>(null);
  const latest = useRef({ goTo, canShow });
  latest.current = { goTo, canShow };

  // Al montar: marcar la entrada actual como el paso actual y escuchar atrás/adelante.
  useEffect(() => {
    window.history.replaceState({ wizardStep: current.current } satisfies HistoryState, "");

    const onPopState = (e: PopStateEvent) => {
      const target = (e.state as HistoryState)?.wizardStep;
      const now = current.current;
      if (!target || !order.includes(target) || target === now) return; // eco de un history.go() nuestro
      if (now === "done") {
        window.history.pushState({ wizardStep: now } satisfies HistoryState, ""); // se queda en "¡Listo!"
        return;
      }
      if (!latest.current.canShow(target)) {
        // Ej.: "adelante" hasta "Revisa tu cita" después de borrar la hora. Se deshace el salto.
        window.history.go(order.indexOf(now) - order.indexOf(target));
        return;
      }
      arrivedFromHistory.current = target;
      latest.current.goTo(target);
    };

    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [order]);

  // Cada vez que cambia el paso desde la app (botones), alinear el historial.
  useEffect(() => {
    const prev = current.current;
    if (step === prev) return;
    current.current = step;
    if (arrivedFromHistory.current === step) {
      arrivedFromHistory.current = null;
      return;
    }
    const diff = order.indexOf(step) - order.indexOf(prev);
    if (diff > 0) {
      // Normalmente es 1 paso. Tras "Cambiar servicio" se salta del 2 al 4: se apila también el 3,
      // para que "atrás" desde el resumen siga llevando al paso 3.
      for (let i = order.indexOf(prev) + 1; i <= order.indexOf(step); i++) {
        window.history.pushState({ wizardStep: order[i] } satisfies HistoryState, "");
      }
    } else {
      window.history.go(diff); // "Cambiar", "← Atrás" o "esa hora se ocupó": retroceder, no apilar
    }
  }, [step, order]);
}
