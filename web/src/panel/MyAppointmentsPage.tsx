import { useState } from "react";
import { useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { useMutation, useQuery } from "@tanstack/react-query";
import { CheckCircle2 } from "lucide-react";
import { panelApi } from "../api/panel";
import { addDays, clockLabelWithPeriod, longDateLabel, minutesOf, todayInBogota } from "../dates";
import { PanelFrame } from "./PanelFrame";
import { DaySelector } from "./DaySelector";
import { Button, Card, FormError, Sheet, Skeleton } from "./ui";
import { useMinuteClock } from "./useMinuteClock";
import { errorText } from "./AuthPages";
import { barberDay, reportState } from "./myAppointments";

export function MyAppointmentsPage() {
  const { slug } = useParams({ from: "/panel/$slug/mis-citas" });
  return <PanelFrame slug={slug} section="mis-citas">{({ me, shop }) =>
    <Schedule key={slug} slug={slug} account={me.id} barberId={shop.barberId!} />}
  </PanelFrame>;
}

function Schedule({ slug, account, barberId }: { slug: string; account: string; barberId: string }) {
  const now = useMinuteClock();
  const today = todayInBogota(now);
  const { dia } = useSearch({ from: "/panel/$slug/mis-citas" });
  const navigate = useNavigate({ from: "/panel/$slug/mis-citas" });
  const day = barberDay(dia, today);
  const [confirm, setConfirm] = useState<string>();
  const query = useQuery({
    queryKey: ["my-appointments", account, slug, barberId, day],
    queryFn: () => panelApi.myAppointments(slug, day), refetchInterval: 60_000, retry: false,
  });
  const report = useMutation({
    mutationFn: (id: string) => panelApi.report(slug, id),
    onSuccess: () => setConfirm(undefined),
    onSettled: () => query.refetch(),
  });
  const items = query.data?.appointments;
  const target = items?.find((a) => a.id === confirm && reportState(a, now) === "ready");
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="font-heading text-[length:var(--text-xl)] uppercase">Mis citas</h1>
        <DaySelector today={today} day={day} min={today} max={addDays(today, 7)} go={(dia) => void navigate({ search: { dia } })} />
      </div>
      <p className="text-sm font-semibold first-letter:uppercase">{day === addDays(today, 1) && "Mañana · "}{longDateLabel(day)}</p>
      {query.isPending && <Skeleton className="h-32" />}
      <FormError message={errorText(query.error)} />
      {items?.length === 0 && <Card>No tienes citas este día.</Card>}
      {items?.map((a) => {
        const state = reportState(a, now);
        const attended = a.status === "attended";
        return (
          <Card key={a.id} className={`grid gap-2 [overflow-wrap:anywhere] ${attended ? "text-muted" : ""}`}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <time dateTime={a.start} className="text-xl font-bold tabular-nums">{clockLabelWithPeriod(minutesOf(a.start))}</time>
              {attended && <span className="flex items-center gap-1 text-sm"><CheckCircle2 className="size-4" /> Atendida</span>}
            </div>
            <div><h2 className="font-semibold">{a.clientName}</h2><p className="text-sm text-muted">{a.serviceName}</p></div>
            {state === "waiting" && <p className="text-sm text-muted">
              {minutesOf(a.start) + 15 >= 1440 ? "Consulta con la caja si el cliente no llega."
                : `Podrás avisar desde las ${clockLabelWithPeriod(minutesOf(a.start) + 15)}`}
            </p>}
            {state === "sent" && <p role="status" className="text-sm font-medium text-accent">Aviso enviado · lo revisa la caja</p>}
            {state === "ready" && <Button variant="ghost" onClick={() => { report.reset(); setConfirm(a.id); }}>Avisar que no vino</Button>}
          </Card>
        );
      })}
      {target && <Sheet title="¿Avisar que no vino?" wrapTitle onClose={() => { if (!report.isPending) setConfirm(undefined); }}>
        <p>La caja revisará si {target.clientName} llegó a la cita de las {clockLabelWithPeriod(minutesOf(target.start))}</p>
        <FormError message={errorText(report.error)} />
        <Button loading={report.isPending} onClick={() => report.mutate(target.id)}>Enviar aviso</Button>
        <Button variant="ghost" disabled={report.isPending} onClick={() => setConfirm(undefined)}>Volver</Button>
      </Sheet>}
    </>
  );
}
