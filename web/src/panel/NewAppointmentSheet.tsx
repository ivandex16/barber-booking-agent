// Nueva cita desde el panel (cliente que llama o llega): barbero, servicio, día, hora libre y datos.
// Las reglas son las mismas que en la reserva del cliente: la API solo ofrece horas que de verdad están libres.

import { useState, type FormEvent } from "react";
import { PanelBookingBody, type AgendaResponse, type PanelAppointment } from "@contract";
import { clockLabelWithPeriod, minutesOf, todayInBogota } from "../dates";
import { cop, duration } from "../format";
import { errorText } from "./AuthPages";
import { useCreateAppointment, usePanelSlots } from "./hooks";
import { Button, Field, FormError, Select, Sheet } from "./ui";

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
  const [clientName, setClientName] = useState("");
  const [clientPhone, setClientPhone] = useState("");
  const [error, setError] = useState<string>();
  const slots = usePanelSlots(slug, { barberId, serviceId, date });
  const create = useCreateAppointment(slug);

  // Si cambia barbero, servicio o día, la hora elegida ya no aplica.
  const change = (fn: () => void) => () => {
    fn();
    setStart(undefined);
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const body = PanelBookingBody.safeParse({ barberId, serviceId, start, clientName: clientName.trim(), clientPhone });
    if (!body.success) {
      const field = body.error.issues[0]?.path[0];
      return setError(
        field === "start" ? "Elige una hora." : field === "clientPhone" ? "El celular debe tener 10 dígitos y empezar por 3." : field === "clientName" ? "Escribe el nombre del cliente." : "Revisa los datos.",
      );
    }
    setError(undefined);
    create.mutate(body.data, { onSuccess: onCreated });
  };

  return (
    <Sheet title="Nueva cita" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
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

        <Field label="Nombre del cliente" autoComplete="off" value={clientName} onChange={(e) => setClientName(e.target.value)} required />
        <Field
          label="Celular"
          inputMode="numeric"
          maxLength={10}
          placeholder="3001234567"
          value={clientPhone}
          onChange={(e) => setClientPhone(e.target.value.replace(/\D/g, ""))}
          required
        />
        <FormError message={error ?? errorText(create.error)} />
        <Button type="submit" loading={create.isPending}>
          Agendar
        </Button>
      </form>
    </Sheet>
  );
}
