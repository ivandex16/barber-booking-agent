// /panel/:slug/clientes/:clientId — ficha editable e historial de solo lectura.
import { useState } from "react";
import { Stars } from "./Ratings";
import { Link, useParams } from "@tanstack/react-router";
import { ArrowLeft, Cake, ClipboardCheck, Pencil } from "lucide-react";
import type { ClientDetailResponse, PanelAppointment } from "@contract";
import { ApiError } from "../api/client";
import { clockLabelWithPeriod, minutesOf, TIME_ZONE, todayInBogota } from "../dates";
import { cop, phoneLabel, visitsLabel } from "../format";
import { errorText } from "./AuthPages";
import { promotionLine } from "./clientPromotions";
import { ClientSheet } from "./ClientSheet";
import { useClient } from "./hooks";
import { DesktopNoticeBell, PageBody, PanelFrame } from "./PanelFrame";
import { estadoVisual, StatusBadge } from "./status";
import { useMinuteClock } from "./useMinuteClock";
import { Avatar, Badge, Button, Card, ChargeMark, ContactActions, Empty, FormError, Skeleton } from "./ui";

const sourceLabel = { web: "en la web", whatsapp: "por WhatsApp", panel: "en el local" };
const fullDate = new Intl.DateTimeFormat("es-CO", { timeZone: TIME_ZONE, dateStyle: "long" });
const appointmentDate = new Intl.DateTimeFormat("es-CO", { timeZone: TIME_ZONE, day: "numeric", month: "short", year: "numeric" });
const birthdayDate = new Intl.DateTimeFormat("es-CO", { timeZone: "UTC", day: "numeric", month: "long" });

function ClientData({ client: { birthday, consent } }: { client: ClientDetailResponse }) {
  return (
    <Card>
      <h2 className="mb-4 text-lg font-semibold">Datos</h2>
      <dl className="grid gap-4 text-sm md:grid-cols-[1fr_2fr]">
        <div>
          <dt className="mb-1 flex items-center gap-2 text-muted">
            <Cake className="size-4" aria-hidden="true" /> Cumpleaños
          </dt>
          <dd>{birthday ? birthdayDate.format(Date.UTC(2000, birthday.month - 1, birthday.day)) : "Sin cumpleaños"}</dd>
        </div>
        <div>
          <dt className="mb-1 flex items-center gap-2 text-muted">
            <ClipboardCheck className="size-4" aria-hidden="true" /> Autorización
          </dt>
          <dd>
            {consent
              ? `Autorizó el ${fullDate.format(new Date(consent.at))} ${sourceLabel[consent.source]}`
              : "Sin autorización registrada. Se registra en su próxima reserva por la web o WhatsApp."}
          </dd>
        </div>
      </dl>
    </Card>
  );
}

function Appointments({ title, items, empty }: { title: string; items: PanelAppointment[]; empty: string }) {
  const now = useMinuteClock();
  return (
    <Card>
      <h2 className="text-lg font-semibold">{title}</h2>
      {items.length === 0 ? (
        <p className="mt-3 text-sm text-muted">{empty}</p>
      ) : (
        <ul className="mt-2 divide-y divide-border">
          {items.map((a) => {
            const status = estadoVisual(a, now);
            return (
              <li key={a.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-2 py-4 text-sm last:pb-0 md:grid-cols-[12rem_minmax(0,1fr)_auto_7rem]">
                <time dateTime={a.start} className="tabular-nums">
                  {appointmentDate.format(new Date(a.start))}
                  <span className={status === "charged" ? "block text-success" : "block text-muted"}>
                    {clockLabelWithPeriod(minutesOf(a.start))}{status === "charged" && <ChargeMark />}
                  </span>
                </time>
                <div className="col-start-1 row-start-2 [overflow-wrap:anywhere] md:col-auto md:row-auto">
                  <p className="font-medium">{a.serviceName}</p>
                  <p className="text-muted">{a.barberName}</p>
                  {a.rating && <Stars value={a.rating} />}
                </div>
                <span className="text-right font-medium tabular-nums">{cop(a.priceCOP)}</span>
                <div className="justify-self-end"><StatusBadge status={status} /></div>
              </li>
            );
          })}
        </ul>
      )}
    </Card>
  );
}

function ClientProfile({ slug, id, enabled }: { slug: string; id: string; enabled: boolean }) {
  const [editing, setEditing] = useState(false);
  const { data: client, error, isPending } = useClient(slug, id);
  if (isPending) return <><Skeleton className="h-20" /><Skeleton className="h-44" /><Skeleton className="h-60" /></>;
  if (error instanceof ApiError && (error.status === 400 || error.status === 404)) {
    return (
      <Empty title="No encontramos esa ficha" action={
        <Link to="/panel/$slug/clientes" params={{ slug }} className="py-3 font-semibold text-accent">Volver a Clientes</Link>
      } />
    );
  }
  if (error) return <FormError message={errorText(error)} />;
  const today = todayInBogota();

  return (
    <>
      <header className="grid grid-cols-2 items-center gap-4 border-b border-border pb-6 lg:flex lg:gap-2">
        <Link
          to="/panel/$slug/clientes"
          params={{ slug }}
          aria-label="Volver a Clientes"
          className="flex size-11 shrink-0 items-center justify-center rounded-[var(--radius-md)] border border-border bg-surface text-muted hover:border-muted hover:text-text"
        >
          <ArrowLeft className="size-4" aria-hidden="true" />
        </Link>
        <Button variant="ghost" className="shrink-0 justify-self-end lg:order-last" onClick={() => setEditing(true)}>
          <Pencil className="size-4" aria-hidden="true" /> Editar
        </Button>
        <div className="col-span-2 flex min-w-0 items-center gap-3 sm:gap-4 lg:mr-auto lg:ml-2">
          <Avatar name={client.name} size="lg" />
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 title={client.name} className="line-clamp-2 font-heading text-[28px] leading-8 uppercase [overflow-wrap:anywhere] lg:line-clamp-none lg:text-[32px] lg:leading-9">
                {client.name}
              </h1>
              {!client.consent && <Badge>Sin autorización</Badge>}
            </div>
            <p className="mt-1 text-sm text-muted tabular-nums">{client.phone && phoneLabel(client.phone) + " · "}{visitsLabel(client.visits)}</p>
          </div>
        </div>
        <DesktopNoticeBell />
        {client.phone && <div className="col-span-2 shrink-0"><ContactActions phone={client.phone} /></div>}
      </header>
      {editing && <ClientSheet slug={slug} client={client} onClose={() => setEditing(false)} />}
      <ClientData client={client} />
      {enabled && client.promotions.length > 0 && (
        <Card>
          <h2 className="mb-3 text-lg font-semibold">Promociones</h2>
          <ul className="grid gap-2 text-sm [overflow-wrap:anywhere]">
            {client.promotions.map((p) => <li key={p.promotionId}>{promotionLine(p, client.promotions, today)}</li>)}
          </ul>
        </Card>
      )}
      <Appointments title="Próximas citas" items={client.upcoming} empty="Sin citas próximas" />
      <Appointments title="Historial" items={client.history} empty="Sin citas anteriores" />
    </>
  );
}

export function ClientPage() {
  const { slug, clientId } = useParams({ from: "/panel/$slug/clientes/$clientId" });
  return (
    <PanelFrame slug={slug} section="clientes">
      {({ shop }) => <PageBody><ClientProfile enabled={shop.promotionsEnabled} key={clientId} slug={slug} id={clientId} /></PageBody>}
    </PanelFrame>
  );
}
