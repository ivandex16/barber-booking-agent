// Orquesta el flujo: carga sesión y catálogo, muestra la bienvenida y el paso actual.

import { useEffect, useReducer, useState } from "react";
import { SessionBookingBody, type AppointmentResponse } from "@contract";
import { ApiError } from "../api/client";
import { useBookWithSession, useCatalog, useSession } from "../api/hooks";
import { ShopProvider } from "../shop";
import { applyTheme } from "../theme/themes";
import { SessionProblem } from "./SessionProblem";
import { Splash } from "./Splash";
import { canShow, initialWizard, wizardReducer } from "./state";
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

/** La barbería de la sesión queda disponible para todos los pasos (barra de arriba, horas libres…). */
export function Wizard() {
  const token = new URLSearchParams(window.location.search).get("t");
  const session = useSession(token);
  return (
    <ShopProvider shop={session.data?.shop}>
      <WizardFlow />
    </ShopProvider>
  );
}

function WizardFlow() {
  const token = new URLSearchParams(window.location.search).get("t");
  const session = useSession(token);
  const shop = session.data?.shop;
  const catalog = useCatalog(shop?.slug);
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

  // El tema de colores es el que eligió la barbería en Ajustes (salvo ?theme=… en la URL, para vistas previas).
  useEffect(() => {
    if (shop && !new URLSearchParams(window.location.search).has("theme")) applyTheme(shop.theme);
  }, [shop]);

  if (!token) return <SessionProblem error="NO_TOKEN" />;
  if (sessionLost) return <SessionProblem error={sessionLost} />;
  if (session.error) return <SessionProblem error={session.error} onRetry={() => void session.refetch()} />;
  if (catalog.error) return <SessionProblem error={catalog.error} onRetry={() => void catalog.refetch()} />;
  if (!splashDone || !session.data || !catalog.data) return <Splash />;

  const { barbers, services } = catalog.data;
  const barber = barbers.find((b) => b.id === state.barberId);
  // Solo los servicios que hace el barbero elegido (fase 5a); si cambió de barbero, el anterior puede no aplicar.
  const offered = barber ? services.filter((s) => barber.serviceIds.includes(s.id)) : services;
  const service = offered.find((s) => s.id === state.serviceId);
  const backToBarber = () => dispatch({ type: "goTo", step: "barber" });
  const backToService = () => dispatch({ type: "goTo", step: "service" });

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
    return <BarberStep photoFrame={session.data.shop.photoFrame} barbers={barbers} onChoose={(barberId) => dispatch({ type: "chooseBarber", barberId })} />;
  }

  // Si el barbero elegido no hace el servicio que estaba elegido (cambió de barbero), se vuelve a elegir servicio.
  if ((state.step === "time" || state.step === "review") && !service) {
    return (
      <ServiceStep
        barber={barber!}
        services={offered}
        onChoose={(serviceId) => dispatch({ type: "chooseService", serviceId })}
        onChangeBarber={backToBarber}
      />
    );
  }

  switch (state.step) {
    case "barber":
      return (
        <BarberStep
          photoFrame={session.data.shop.photoFrame}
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
          services={offered}
          initialServiceId={state.serviceId}
          editing={state.returnToReview}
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
          notice={state.notice}
          onChooseDate={(date) => dispatch({ type: "chooseDate", date })}
          onChooseTime={(start) => dispatch({ type: "chooseTime", start })}
          onChangeBarber={backToBarber}
          onChangeService={backToService}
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
          onChangeBarber={() => dispatch({ type: "edit", step: "barber" })}
          onChangeService={() => dispatch({ type: "edit", step: "service" })}
          onChangeTime={() => dispatch({ type: "edit", step: "time" })}
        />
      );
    case "done":
      return appointment ? <DoneStep appointment={appointment} barber={barber!} /> : null;
  }
}
