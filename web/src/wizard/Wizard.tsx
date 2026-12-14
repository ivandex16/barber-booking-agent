// Orquesta el flujo: carga sesión y catálogo, muestra la bienvenida y el paso actual.

import { useEffect, useReducer, useState } from "react";
import { SessionBookingBody, type AppointmentResponse } from "@contract";
import { ApiError } from "../api/client";
import { useBookWithSession, useCatalog, useSession } from "../api/hooks";
import { SessionProblem } from "./SessionProblem";
import { Splash } from "./Splash";
import { canShow, initialWizard, wizardReducer, type Step } from "./state";
import { BarberStep } from "./steps/BarberStep";
import { DoneStep } from "./steps/DoneStep";
import { ReviewStep } from "./steps/ReviewStep";
import { ServiceStep } from "./steps/ServiceStep";
import { TimeStep } from "./steps/TimeStep";
import { useStepHistory } from "./useStepHistory";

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
  const booking = useBookWithSession(token ?? "");
  const [appointment, setAppointment] = useState<AppointmentResponse>();
  const [bookingError, setBookingError] = useState<string>();
  const [sessionLost, setSessionLost] = useState<ApiError>();

  // Atrás del celular/navegador = paso anterior (antes de cualquier "return": los hooks van siempre).
  useStepHistory(
    state.step,
    (step) => dispatch({ type: "goTo", step }),
    (step) => canShow(state, step),
  );

  // Al cambiar de paso, volver arriba (en el celular el botón queda abajo).
  // Con llaves: un efecto solo puede devolver una función de limpieza, y en Chrome reciente
  // scrollTo() devuelve una promesa. Sin llaves, React la toma como limpieza y se rompe.
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [state.step]);

  if (!token) return <SessionProblem error="NO_TOKEN" />;
  if (sessionLost) return <SessionProblem error={sessionLost} />;
  if (session.error) return <SessionProblem error={session.error} onRetry={() => void session.refetch()} />;
  if (catalog.error) return <SessionProblem error={catalog.error} onRetry={() => void catalog.refetch()} />;
  if (!splashDone || !session.data || !catalog.data) return <Splash />;

  const { barbers, services } = catalog.data;
  const barber = barbers.find((b) => b.id === state.barberId);
  const service = services.find((s) => s.id === state.serviceId);
  const backToBarber = () => dispatch({ type: "goTo", step: "barber" });
  const backToService = () => dispatch({ type: "goTo", step: "service" });
  /** "← Atrás": paso anterior. useStepHistory alinea el historial, igual que con el atrás del celular. */
  const PREVIOUS: Partial<Record<Step, Step>> = { service: "barber", time: "service", review: "time" };
  const back = () => {
    const prev = PREVIOUS[state.step];
    if (prev) dispatch({ type: "goTo", step: prev });
  };

  /** Reserva de verdad. Cada respuesta de la API lleva a un lugar distinto. */
  const confirm = () => {
    if (!barber || !service || !state.start) return;
    setBookingError(undefined);
    // El catálogo trae ids como texto; el contrato solo acepta los conocidos. Se valida antes de enviar.
    const body = SessionBookingBody.safeParse({ barberId: barber.id, serviceId: service.id, start: state.start });
    if (!body.success) return setBookingError("No pudimos preparar la reserva. Vuelve a elegir barbero y servicio.");
    booking.mutate(
      body.data,
      {
        onSuccess: (appt) => {
          setAppointment(appt);
          dispatch({ type: "booked" });
        },
        onError: (err) => {
          if (!(err instanceof ApiError)) return setBookingError("No pudimos conectar. Revisa tu internet e inténtalo de nuevo.");
          if (err.code === "CONFLICT") return dispatch({ type: "slotTaken" }); // hooks.ts ya refrescó los horarios
          if (err.status === 404 || err.status === 410) return setSessionLost(err); // enlace vencido o usado
          setBookingError(err.message); // 422 fuera de horario / en el pasado, 5xx...
        },
      },
    );
  };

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
          editing={state.returnToReview}
          onChoose={(barberId) => dispatch({ type: "chooseBarber", barberId })}
        />
      );
    case "service":
      return (
        <ServiceStep
          barber={barber!}
          services={services}
          initialServiceId={state.serviceId}
          editing={state.returnToReview}
          onChoose={(serviceId) => dispatch({ type: "chooseService", serviceId })}
          onChangeBarber={backToBarber}
          onBack={back}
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
          notice={state.notice}
          onChooseDate={(date) => dispatch({ type: "chooseDate", date })}
          onChooseTime={(start) => dispatch({ type: "chooseTime", start })}
          onChangeService={backToService}
          onBack={back}
        />
      );
    case "review":
      if (!service || !state.start) return null;
      return (
        <ReviewStep
          barber={barber!}
          service={service}
          start={state.start}
          clientName={session.data.clientName}
          submitting={booking.isPending}
          error={bookingError}
          onConfirm={confirm}
          onBack={back}
          onChangeBarber={() => dispatch({ type: "edit", step: "barber" })}
          onChangeService={() => dispatch({ type: "edit", step: "service" })}
          onChangeTime={() => dispatch({ type: "edit", step: "time" })}
        />
      );
    case "done":
      return appointment ? <DoneStep appointment={appointment} barber={barber!} /> : null;
  }
}
