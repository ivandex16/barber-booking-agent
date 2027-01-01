import { useEffect, useState } from "react";
import type { ClientAppointment, ClientLinkResponse } from "@contract";
import { ApiError } from "./api/client";
import { useChangeAppointment, useClientLink } from "./api/clientLinks";
import { useCatalog } from "./api/hooks";
import { BarberAvatar } from "./components/BarberAvatar";
import { PrimaryButton } from "./components/PrimaryButton";
import { StepLayout } from "./components/StepLayout";
import { TopBar } from "./components/TopBar";
import { whatsappLink } from "./config";
import { clockLabelWithPeriod, longDateLabel, minutesOf } from "./dates";
import { cop } from "./format";
import { ShopProvider, useShop } from "./shop";
import { applyTheme } from "./theme/themes";
import { SessionProblem } from "./wizard/SessionProblem";
import { SLOT_TAKEN } from "./wizard/state";
import { TimeStep } from "./wizard/steps/TimeStep";
import { useOrderedSteps } from "./wizard/useStepHistory";

const steps = ["list", "time", "review"] as const;
const linkClass = "py-2 font-semibold underline underline-offset-4 focus-visible:outline-3 focus-visible:outline-text";
const when = (start: string) => `${longDateLabel(start.slice(0, 10))}, ${clockLabelWithPeriod(minutesOf(start))}`;

function Loading() {
  return (
    <div role="status" aria-label="Cargando citas" className="flex flex-col gap-4 px-5 pt-6 motion-safe:animate-pulse">
      <div className="h-10 w-1/2 rounded-[var(--radius-sm)] bg-surface" />
      <div className="h-44 rounded-[var(--radius-md)] bg-surface" />
      <div className="h-44 rounded-[var(--radius-md)] bg-surface" />
    </div>
  );
}

export function ClientAppointmentsPage() {
  const token = new URLSearchParams(window.location.search).get("t") ?? "";
  const link = useClientLink(token);
  const shop = link.data?.shop;
  useEffect(() => {
    if (shop && !new URLSearchParams(window.location.search).has("theme")) applyTheme(shop.theme);
  }, [shop]);

  return (
    <div className="mx-auto max-w-[var(--content-max)]">
      <ShopProvider shop={shop}>
        {!token || link.error ? (
          <SessionProblem clientLink error={token ? link.error : "NO_TOKEN"} onRetry={() => void link.refetch()} />
        ) : link.data ? (
          <Appointments key={token} token={token} data={link.data} />
        ) : <Loading />}
      </ShopProvider>
    </div>
  );
}

function Appointments({ token, data }: { token: string; data: ClientLinkResponse }) {
  const [step, setStep] = useState<typeof steps[number]>("list");
  const [selected, setSelected] = useState<string>();
  const [date, setDate] = useState<string>();
  const [start, setStart] = useState<string>();
  const [cancelId, setCancelId] = useState<string>();
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const change = useChangeAppointment(token);
  const catalog = useCatalog(selected ? data.shop.slug : undefined);
  const current = data.appointments.find((a) => a.id === selected);
  const barber = catalog.data?.barbers.find((b) => b.id === current?.barberId);
  const service = catalog.data?.services.find((s) => s.id === current?.serviceId);
  const available = barber && service && barber.serviceIds.includes(service.id);
  const first = data.clientName?.trim().split(/\s+/)[0];
  const reserve = whatsappLink("Hola, quiero reservar una cita", useShop()?.whatsapp);

  useOrderedSteps(steps, step, (target) => {
    setError("");
    setStep(target);
  }, (target) =>
    target === "list" || (!!current?.canChange && (target === "time" || !!start)));
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [step]);
  useEffect(() => {
    if (status || error) window.scrollTo({ top: 0 });
  }, [status, error]);
  useEffect(() => {
    if (step !== "list" && !current?.canChange) setStep("list");
    if (step === "time" && catalog.data && !available) {
      setStep("list");
    }
  }, [step, current, catalog.data, available]);

  function submit(id: string, newStart?: string) {
    setError("");
    change.mutate({ id, start: newStart }, {
      onSuccess: () => {
        setStatus(newStart ? "Cita cambiada" : "Cita cancelada");
        setSelected(undefined);
        setCancelId(undefined);
        setStep("list");
      },
      onError: (err) => {
        if (err instanceof ApiError && err.code === "CONFLICT") {
          setStart(undefined);
          setError(SLOT_TAKEN);
          setStep("time");
          return;
        }
        setError(err instanceof ApiError ? err.message : "No pudimos conectar. Revisa tu internet e inténtalo de nuevo.");
        setStep("list");
        setCancelId(undefined);
      },
    });
  }

  if (change.error instanceof ApiError && change.error.status === 410) {
    return <SessionProblem clientLink error={change.error} />;
  }

  if (step === "review" && current && start) {
    return (
      <StepLayout step={2} total={2} footer={
        <PrimaryButton loading={change.isPending} onClick={() => submit(current.id, start)}>
          Confirmar cambio
        </PrimaryButton>
      }>
        <h1 className="font-heading text-xl uppercase">Pasar tu cita al {when(start)}</h1>
        <div className="flex items-center gap-3 rounded-[var(--radius-md)] border border-border bg-surface p-4">
          <BarberAvatar name={current.barber} photoUrl={current.barberPhotoUrl} />
          <div>
            <p>{current.service} con {current.barber}</p>
            <p className="text-sm text-muted">Hora anterior</p>
            <p className="text-sm">{when(current.start)}</p>
          </div>
        </div>
        <button className={linkClass + " self-start"} disabled={change.isPending} onClick={() => setStep("time")}>
          Elegir otra hora
        </button>
      </StepLayout>
    );
  }

  if (step === "time" && current) {
    if (catalog.error) return <SessionProblem clientLink error={catalog.error} onRetry={() => void catalog.refetch()} />;
    if (!catalog.data) return <Loading />;
    if (available) {
      return (
        <TimeStep
          barber={barber}
          service={service}
          businessHours={catalog.data.businessHours}
          initialDate={date}
          initialStart={start}
          notice={error}
          onBack={() => { setStep("list"); setError(""); }}
          onChooseDate={setDate}
          onChooseTime={(value) => { setStart(value); setStep("review"); setError(""); }}
        />
      );
    }
  }

  return (
    <>
      <TopBar />
      <main className="step-enter flex flex-col gap-4 px-5 pt-4 pb-6">
        <h1 className="font-heading text-2xl leading-none uppercase">Tus citas</h1>
        <p className="text-muted">
          {first ? `Hola, ${first}.` : "Hola."} Puedes cancelar o cambiar la hora si aún estás a tiempo.
        </p>
        {status && <p role="status" className="font-semibold text-success">{status}</p>}
        {error && <p role="alert" className="text-danger">{error}</p>}
        {!data.appointments.length && (
          <>
            <p>No tienes citas pendientes.</p>
            {reserve ? (
              <a className="rounded-[var(--radius-md)] bg-accent px-5 py-4 text-center text-lg font-bold text-on-accent hover:bg-accent-strong" href={reserve}>
                Reservar por WhatsApp
              </a>
            ) : <p className="text-muted">Para reservar, vuelve al chat de WhatsApp.</p>}
          </>
        )}
        {data.appointments.map((a) => (
          <Ticket key={a.id} appointment={a} busy={change.isPending} confirming={cancelId === a.id}
            unavailable={selected === a.id && !!catalog.data && !available}
            onCancel={() => submit(a.id)}
            onConfirm={(show) => { setCancelId(show ? a.id : undefined); setStatus(""); setError(""); }}
            onMove={() => {
              setSelected(a.id);
              setCancelId(undefined);
              setStart(undefined);
              setDate(a.start.slice(0, 10));
              setStatus("");
              setError("");
              setStep("time");
            }}
          />
        ))}
      </main>
    </>
  );
}

function Ticket({ appointment: a, confirming, busy, unavailable, onCancel, onConfirm, onMove }: {
  appointment: ClientAppointment;
  confirming: boolean;
  busy: boolean;
  unavailable: boolean;
  onCancel: () => void;
  onConfirm: (show: boolean) => void;
  onMove: () => void;
}) {
  const contact = whatsappLink(`Hola, necesito cambiar mi cita ${a.code}`, useShop()?.whatsapp);
  return (
    <article className="flex flex-col gap-3 rounded-[var(--radius-md)] border border-l-4 border-border border-l-accent bg-surface p-4">
      <div className="flex items-center gap-3">
        <BarberAvatar name={a.barber} photoUrl={a.barberPhotoUrl} className="size-14" />
        <div className="min-w-0">
          <h2 className="font-heading text-xl leading-none">{clockLabelWithPeriod(minutesOf(a.start))}</h2>
          <p className="mt-1 text-sm text-muted">{longDateLabel(a.start.slice(0, 10))}</p>
        </div>
      </div>
      <div className="flex items-baseline justify-between gap-2">
        <p className="min-w-0 break-words">{a.service} con {a.barber}</p>
        <strong>{cop(a.priceCOP)}</strong>
      </div>
      {!a.canChange || unavailable ? (
        contact ? <a href={contact} className={linkClass}>Para cambiarla, escríbenos</a>
          : <p className="text-muted">Para cambiarla, escríbenos por WhatsApp con el código {a.code}.</p>
      ) : confirming ? (
        <div role="group" aria-label="Confirmar cancelación" className="border-t border-border pt-3">
          <p>¿Cancelar la cita del {when(a.start)}?</p>
          <div className="mt-2 flex justify-between">
            <button disabled={busy} onClick={onCancel} className={linkClass + " text-danger"}>Sí, cancelar</button>
            <button autoFocus disabled={busy} onClick={() => onConfirm(false)} className={linkClass + " px-3"}>No</button>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-4">
          <PrimaryButton disabled={busy} onClick={onMove}>Cambiar hora</PrimaryButton>
          <button disabled={busy} className={linkClass + " text-danger"} onClick={() => onConfirm(true)}>Cancelar</button>
        </div>
      )}
    </article>
  );
}
