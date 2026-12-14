// Orquesta el flujo: carga sesión y catálogo, muestra la bienvenida y el paso actual.

import { useEffect, useReducer, useState } from "react";
import { useCatalog, useSession } from "../api/hooks";
import { SessionProblem } from "./SessionProblem";
import { Splash } from "./Splash";
import { initialWizard, wizardReducer } from "./state";
import { BarberStep } from "./steps/BarberStep";
import { ComingSoonStep } from "./steps/ComingSoonStep";

/** La bienvenida se ve al menos este tiempo, aunque los datos lleguen antes (si no, parpadea). */
const SPLASH_MIN_MS = 900;

function useMinDelay(ms: number) {
  const [done, setDone] = useState(false);
  useEffect(() => {
    const id = window.setTimeout(() => setDone(true), ms);
    return () => window.clearTimeout(id);
  }, [ms]);
  return done;
}

export function Wizard() {
  const token = new URLSearchParams(window.location.search).get("t");
  const session = useSession(token);
  const catalog = useCatalog();
  const splashDone = useMinDelay(SPLASH_MIN_MS);
  const [state, dispatch] = useReducer(wizardReducer, initialWizard);

  // Al cambiar de paso, volver arriba (en el celular el botón queda abajo).
  // Con llaves: un efecto solo puede devolver una función de limpieza, y en Chrome reciente
  // scrollTo() devuelve una promesa. Sin llaves, React la toma como limpieza y se rompe.
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [state.step]);

  if (!token) return <SessionProblem error="NO_TOKEN" />;
  if (session.error) return <SessionProblem error={session.error} onRetry={() => void session.refetch()} />;
  if (catalog.error) return <SessionProblem error={catalog.error} onRetry={() => void catalog.refetch()} />;
  if (!splashDone || !session.data || !catalog.data) return <Splash />;

  switch (state.step) {
    case "barber":
      return (
        <BarberStep
          barbers={catalog.data.barbers}
          initialBarberId={state.barberId}
          onChoose={(barberId) => dispatch({ type: "chooseBarber", barberId })}
        />
      );
    default:
      return <ComingSoonStep state={state} task="B4 · Elige tu servicio" onBack={() => dispatch({ type: "goTo", step: "barber" })} />;
  }
}
