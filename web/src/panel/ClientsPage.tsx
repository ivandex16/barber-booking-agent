// /panel/:slug/clientes — la búsqueda queda en el formulario, nunca en la URL.
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { ChevronRight, UserPlus } from "lucide-react";
import { useState } from "react";
import type { ClientSearchResponse } from "@contract";
import { dayNumber, monthLabel } from "../dates";
import { phoneLabel, visitsLabel } from "../format";
import { errorText } from "./AuthPages";
import { ClientSheet } from "./ClientSheet";
import { useClientSearch } from "./hooks";
import { PageBody, PageHeader, PanelFrame } from "./PanelFrame";
import { Avatar, Badge, Button, Fab, Card, Empty, Field, FormError, Skeleton } from "./ui";

function ClientRow({ slug, client }: { slug: string; client: ClientSearchResponse[number] }) {
  const last = client.lastVisit;
  const date = last?.start.slice(0, 10);
  return (
    <Link
      to="/panel/$slug/clientes/$clientId"
      params={{ slug, clientId: client.id }}
      className="flex items-center gap-3 px-4 py-4 transition-colors hover:bg-surface-raised focus-visible:bg-surface-raised sm:px-6"
    >
      <Avatar name={client.name} />
      <div className="grid min-w-0 flex-1 gap-1 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_auto] md:items-center md:gap-5">
        <div className="min-w-0">
          <p className="truncate font-semibold">{client.name}</p>
          {client.phone && <p className="text-sm text-muted tabular-nums">{phoneLabel(client.phone)}</p>}
        </div>
        <div className="min-w-0 text-sm text-muted">
          {last && date ? (
            <p className="truncate">
              <span className="text-text">{dayNumber(date)} {monthLabel(date).slice(0, 3)}</span> · {last.serviceName} con {last.barberName}
            </p>
          ) : "Sin visitas"}
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-1 md:min-w-36 md:flex-col md:items-end md:pt-0">
          <span className="text-xs font-medium tabular-nums md:text-sm">{visitsLabel(client.visits)}</span>
          {!client.hasConsent && <Badge>Sin autorización</Badge>}
        </div>
      </div>
      <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden="true" />
    </Link>
  );
}

function ClientList({ slug }: { slug: string }) {
  const navigate = useNavigate();
  const [creating, setCreating] = useState(false);
  const [q, setQ] = useState("");
  const { data, error, isPending, searching } = useClientSearch(slug, q);
  const count = data?.length ?? 0;
  const resultLabel = !q.trim() && count === 20
    ? "Las 20 fichas más recientes. Busca por nombre o celular para encontrar otras."
    : `${count} ${count === 1 ? "resultado" : "resultados"}`;

  return (
    <PageBody>
      <PageHeader eyebrow="Fichas" title="Clientes" actions={
        <Button className="max-lg:hidden! lg:inline-flex" onClick={() => setCreating(true)}>
          <UserPlus className="size-4" aria-hidden="true" /> Nuevo cliente
        </Button>
      } />
      {creating && (
        <ClientSheet
          slug={slug}
          onClose={() => setCreating(false)}
          onSaved={({ id }) => void navigate({ to: "/panel/$slug/clientes/$clientId", params: { slug, clientId: id } })}
        />
      )}
      <div className="flex flex-col gap-3">
        <Field
          type="search"
          label="Buscar por nombre o celular"
          autoComplete="off"
          maxLength={60}
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <p aria-live="polite" className="text-xs text-muted">
          {searching ? "Buscando…" : !error && resultLabel}
        </p>
        {isPending && <Skeleton className="h-48" />}
        {error && <FormError message={errorText(error)} />}
        {data && count > 0 && (
          <Card className="overflow-hidden p-0!">
            <div className="divide-y divide-border">
              {data.map((client) => <ClientRow key={client.id} slug={slug} client={client} />)}
            </div>
          </Card>
        )}
        {data && count === 0 && !searching && !error && (
          q.trim() ? (
            <div className="[overflow-wrap:anywhere]"><Empty title={`No encontramos clientes con «${q.trim()}»`} /></div>
          ) : (
            <Empty title="Todavía no hay clientes.">Las fichas se crean solas cuando alguien reserva.</Empty>
          )
        )}
      </div>
      <Fab label="Nuevo cliente" onClick={() => setCreating(true)} />
    </PageBody>
  );
}

export function ClientsPage() {
  const { slug } = useParams({ from: "/panel/$slug/clientes" });
  return <PanelFrame slug={slug} section="clientes">{() => <ClientList key={slug} slug={slug} />}</PanelFrame>;
}
