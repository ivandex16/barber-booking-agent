// Orquesta el flujo: carga sesión y catálogo, muestra la bienvenida y el paso actual.

import { useEffect, useReducer, useState } from "react";
import { useCatalog, useSession } from "../api/hooks";
import { SessionProblem } from "./SessionProblem";
import { Splash } from "./Splash";
import { initialWizard, wizardReducer } from "./state";
import { BarberStep } from "./steps/BarberStep";
import { ComingSoonStep } from "./steps/ComingSoonStep";
import { ServiceStep } from "./steps/ServiceStep";
import { TimeStep } from "./steps/TimeStep";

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

  const { barbers, services } = catalog.data;
  const barber = barbers.find((b) => b.id === state.barberId);
  const service = services.find((s) => s.id === state.serviceId);
  const backToBarber = () => dispatch({ type: "goTo", step: "barber" });
  const backToService = () => dispatch({ type: "goTo", step: "service" });

  // Sin barbero elegido (no debería pasar) los demás pasos no tienen sentido: se vuelve al paso 1.
  if (state.step !== "barber" && !barber) {
    return <BarberStep barbers={barbers} onChoose={(barberId) => dispatch({ type: "chooseBarber", barberId })} />;
  }

  switch (state.step) {
    case "barber":
      return (
        <BarberStep
          barbers={barbers}
          initialBarberId={state.barberId}
          onChoose={(barberId) => dispatch({ type: "chooseBarber", barberId })}
        />
      );
    case "service":
      return (
        <ServiceStep
          barber={barber!}
          services={services}
          initialServiceId={state.serviceId}
          onChoose={(serviceId) => dispatch({ type: "chooseService", serviceId })}
          onChangeBarber={backToBarber}
        />
      );
    case "time":
      if (!service) return null; // no debería pasar: el reductor siempre guarda el servicio antes de "time"
      return (
        <TimeStep
          barber={barber!}
          service={service}
          businessHours={catalog.data.businessHours}
          initialDate={state.date}
          initialStart={state.start}
          onChooseDate={(date) => dispatch({ type: "chooseDate", date })}
          onChooseTime={(start) => dispatch({ type: "chooseTime", start })}
          onChangeService={backToService}
        />
      );
    default:
      return <ComingSoonStep state={state} task="B6 · Revisa tu cita" onBack={() => dispatch({ type: "goTo", step: "time" })} />;
  }
}
