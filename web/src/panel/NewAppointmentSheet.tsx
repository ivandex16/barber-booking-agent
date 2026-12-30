// Nueva cita desde el panel (cliente que llama o llega): barbero, servicio, día, hora libre y datos.
// Las reglas son las mismas que en la reserva del cliente: la API solo ofrece horas que de verdad están libres.

import { can } from "./permissions";
import { Link } from "@tanstack/react-router";
import { useState, type FormEvent } from "react";
import { PanelBookingBody, WALK_IN_NAME, type AgendaResponse, type PanelAppointment } from "@contract";
import { clockLabelWithPeriod, dayNumber, minutesOf, monthLabel, todayInBogota } from "../dates";
import { cop, duration, normalizePhone } from "../format";
import { errorText } from "./AuthPages";
import { ConsentCheckbox } from "./ConsentCheckbox";
import { promotionHint } from "./clientPromotions";
import { useClient, useClientByPhone, useMe, useCreateAppointment, usePanelSlots } from "./hooks";
import { Button, Field, FormError, Segmented, Select, Sheet } from "./ui";

type ClientMode = "contact" | "walkIn";

function ClientHint({ slug, id }: { slug: string; id: string }) {
  const { data, isFetching, isError } = useClient(slug, id);
  if (!data || isFetching || isError) return null;
  const hint = promotionHint(data.promotions, todayInBogota());
  return hint && <span className="w-full font-medium text-text [overflow-wrap:anywhere]">{hint}</span>;
}

export function NewAppointmentSheet({
  slug,
  agenda,
  initialDate,
  onClose,
  onCreated,
}: {
  slug: string;
  agenda: AgendaResponse;
  initialDate: string;
  onClose: () => void;
  onCreated: (appointment: PanelAppointment) => void;
}) {
  // Un barbero inactivo aparece en la agenda si tiene citas viejas, pero ya no recibe nuevas.
  const barbers = agenda.barbers.filter((b) => b.active);
  const [barberId, setBarberId] = useState(barbers[0]?.id ?? "");
  const offered = (id: string) => agenda.services.filter((s) => barbers.find((b) => b.id === id)?.serviceIds.includes(s.id));
  const [serviceId, setServiceId] = useState(offered(barbers[0]?.id ?? "")[0]?.id ?? "");
  const services = offered(barberId);
  const [date, setDate] = useState(initialDate);
  const [start, setStart] = useState<string>();
  const [mode, setMode] = useState<ClientMode>("contact");
  const [walkInName, setWalkInName] = useState("");
  const walkIn = mode === "walkIn";
  const [phone, setPhone] = useState("");
  const [typedName, setTypedName] = useState<string>();
  const [consent, setConsent] = useState(false);
  const clientPhone = walkIn ? "" : normalizePhone(phone);
  const shop = useMe().data?.shops.find((s) => s.slug === slug);
  const manage = shop && can(shop, "clients.manage");
  const { client, searching, failed } = useClientByPhone(slug, shop && can(shop, "clients.view_phone") ? clientPhone : "");
  // El nombre sugerido vive solo en la ficha del número actual. Lo escrito a mano tiene prioridad.
  const clientName = typedName ?? client?.name ?? "";
  const showConsent = client !== undefined && !client?.hasConsent;
  const enabled = shop?.promotionsEnabled;
  const last = client?.lastVisit;
  const lastDate = last?.start.slice(0, 10);
  const [error, setError] = useState<string>();
  const slots = usePanelSlots(slug, { barberId, serviceId, date });
  const create = useCreateAppointment(slug);

  // Si cambia barbero, servicio o día, la hora elegida ya no aplica.
  const change = (fn: () => void) => () => {
    fn();
    setStart(undefined);
  };

  function changePhone(value: string) {
    if (normalizePhone(value) !== clientPhone) {
      setConsent(false);
      if (!typedName?.trim()) setTypedName(undefined);
    }
    setPhone(value);
  }

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const slot = { barberId, serviceId, start };
    const body = PanelBookingBody.safeParse(walkIn
      ? { ...slot, walkIn: true, clientName: walkInName.trim() || undefined }
      : { ...slot, clientName: clientName.trim(), clientPhone, ...(showConsent && consent ? { consent: true } : {}) },
    );
    if (!body.success) {
      const field = body.error.issues[0]?.path[0];
      if (field === "start") return setError("Elige una hora.");
      if (field === "clientPhone") return setError("El celular debe tener 10 dígitos y empezar por 3.");
      if (field === "clientName") return setError(walkIn
        ? "Escribe un nombre de 2 a 60 caracteres o deja el campo vacío."
        : "Escribe el nombre del cliente.");
      return setError("Revisa los datos.");
    }
    setError(undefined);
    create.mutate(body.data, { onSuccess: onCreated });
  };

  return (
    <Sheet title="Nueva cita" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Segmented<ClientMode>
          label="Tipo de cliente"
          value={mode}
          options={[{ id: "contact", label: "Con datos" }, { id: "walkIn", label: "De paso" }]}
          onChange={(next) => {
            setMode(next);
            setError(undefined);
          }}
        />
        {walkIn ? (
          <Field label="Nombre (opcional)" autoComplete="off" placeholder={WALK_IN_NAME}
            value={walkInName} onChange={(e) => setWalkInName(e.target.value)} />
        ) : (
          <>
            <div className="flex flex-col gap-1.5">
              <Field label="Celular" type="tel" autoComplete="off" placeholder="300 123 4567"
                value={phone} onChange={(e) => changePhone(e.target.value)} required />
              <div aria-live="polite" className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-muted empty:hidden">
                {searching && "Buscando cliente…"}
                {failed && "No pudimos buscar la ficha. Puedes agendar igual."}
                {client === null && "Cliente nuevo"}
                {client && (
                  <>
                    <span className="[overflow-wrap:anywhere]">
                      {last && lastDate
                        ? `Última visita: ${dayNumber(lastDate)} ${monthLabel(lastDate).slice(0, 3)} · ${last.serviceName} con ${last.barberName}`
                        : "Cliente registrado, sin visitas"}
                    </span>
                    {manage && <Link to="/panel/$slug/clientes/$clientId" params={{ slug, clientId: client.id }}
                      target="_blank" rel="noopener noreferrer" className="font-semibold text-accent hover:underline">
                      Ver ficha
                    </Link>}
                    {manage && enabled && client.hasConsent && <ClientHint slug={slug} id={client.id} />}
                  </>
                )}
              </div>
            </div>
            <Field label="Nombre del cliente" autoComplete="off" value={clientName}
              onChange={(e) => setTypedName(e.target.value || (client ? "" : undefined))} required />
            {showConsent && <ConsentCheckbox checked={consent} onChange={setConsent} />}
          </>
        )}

        <Select
          label="Barbero"
          value={barberId}
          onChange={(e) => {
            const id = e.target.value;
            // Si el barbero nuevo no hace el servicio elegido, se pasa al primero que sí haga.
            change(() => {
              setBarberId(id);
              if (!offered(id).some((s) => s.id === serviceId)) setServiceId(offered(id)[0]?.id ?? "");
            })();
          }}
        >
          {barbers.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </Select>
        <Select label="Servicio" value={serviceId} onChange={(e) => change(() => setServiceId(e.target.value))()}>
          {services.length === 0 && <option value="">Este barbero no tiene servicios</option>}
          {services.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name} · {duration(s.durationMin)} · {cop(s.priceCOP)}
            </option>
          ))}
        </Select>
        <Field label="Día" type="date" min={todayInBogota()} value={date} onChange={(e) => change(() => setDate(e.target.value))()} required />

        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1.5 text-xs font-medium text-muted">Hora libre</legend>
          {slots.isFetching && <span className="text-sm text-muted">Buscando horas libres…</span>}
          {slots.error && <FormError message={errorText(slots.error)} />}
          {slots.data && slots.data.slots.length === 0 && <span className="text-sm text-muted">No hay horas libres ese día con ese barbero.</span>}
          <div className="flex flex-wrap gap-2">
            {slots.data?.slots.map((s) => (
              <button
                key={s}
                type="button"
                aria-pressed={start === s}
                onClick={() => setStart(s)}
                className={`min-h-10 cursor-pointer rounded-[8px] border px-3 text-sm tabular-nums transition-colors ${start === s ? "border-accent bg-accent font-semibold text-on-accent" : "border-border bg-surface-raised hover:border-muted"}`}
              >
                {clockLabelWithPeriod(minutesOf(s))}
              </button>
            ))}
          </div>
        </fieldset>

        <FormError message={error} />
        <Button type="submit" loading={create.isPending} loadingText="Agendando…">
          Agendar
        </Button>
      </form>
    </Sheet>
  );
}
