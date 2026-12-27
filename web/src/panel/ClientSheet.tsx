// La autorización se registra una sola vez. El celular identifica la ficha dentro de la barbería.
import { useState, type FormEvent } from "react";
import { NewClientBody, UpdateClientBody, type ClientDetail } from "@contract";
import { ApiError } from "../api/client";
import { monthLabel } from "../dates";
import { describeError } from "../feedback";
import { phoneLabel } from "../format";
import { useCreateClient, useUpdateClient } from "./hooks";
import { Button, Field, FormError, Select, Sheet } from "./ui";

const days = Array.from({ length: 31 }, (_, i) => i + 1);
const months = Array.from({ length: 12 }, (_, i) => monthLabel(`2000-${String(i + 1).padStart(2, "0")}-01`));

export function ClientSheet({ slug, client, onClose, onSaved }: {
  slug: string;
  client?: ClientDetail;
  onClose: () => void;
  onSaved?: (client: ClientDetail) => void;
}) {
  const [name, setName] = useState(client?.name ?? "");
  const [phone, setPhone] = useState("");
  const [day, setDay] = useState(client?.birthday?.day ?? 0);
  const [month, setMonth] = useState(client?.birthday?.month ?? 0);
  const [consent, setConsent] = useState(false);
  const [error, setError] = useState<string>();
  const [dateError, setDateError] = useState<string>();
  const create = useCreateClient(slug);
  const update = useUpdateClient(slug, client?.id ?? "");
  const pending = create.isPending || update.isPending;
  const birthday = day || month ? { day, month } : null;
  const needsConsent = !client || (!client.consent && !!birthday);

  function submit(e: FormEvent) {
    e.preventDefault();
    if (pending) return;
    setError(undefined);
    setDateError(undefined);
    const callbacks = {
      onSuccess: (saved: ClientDetail) => {
        onClose();
        onSaved?.(saved);
      },
      onError: (err: Error) => setError(err instanceof ApiError && err.code === "CONFLICT"
        ? "Ya hay una ficha con ese celular. Búscala en la lista."
        : describeError(err)),
    };

    if (client) {
      const changes: UpdateClientBody = {};
      if (name.trim() !== client.name) changes.name = name.trim();
      if (birthday?.day !== client.birthday?.day || birthday?.month !== client.birthday?.month) {
        changes.birthday = birthday;
      }
      if (!client.consent && consent) changes.consent = true;
      const body = UpdateClientBody.safeParse(changes);
      if (!body.success) return showError(body.error.issues[0]?.path[0]);
      if (needsConsent && !consent) return setError("Para guardar el cumpleaños, el cliente debe autorizar sus datos.");
      update.mutate(body.data, callbacks);
    } else {
      const body = NewClientBody.safeParse({
        name, phone: phone.replace(/[\s-]/g, ""), birthday: birthday ?? undefined, consent,
      });
      if (!body.success) return showError(body.error.issues[0]?.path[0]);
      create.mutate(body.data, callbacks);
    }
  }

  function showError(field: PropertyKey | undefined) {
    if (field === "birthday") return setDateError(day && month
      ? `El ${day} de ${months[month - 1]} no existe. Elige otro día.`
      : "Elige el día y el mes o selecciona «Sin cumpleaños».");
    if (field === "name") return setError("Escribe un nombre de 2 a 60 caracteres.");
    if (field === "phone") return setError("Escribe un celular de 10 dígitos que empiece por 3.");
    if (field === "consent") return setError("Para crear la ficha, el cliente debe autorizar sus datos.");
    setError("Haz algún cambio antes de guardar.");
  }

  function changeDate(nextDay: number, nextMonth: number) {
    setDay(nextDay);
    setMonth(nextMonth);
    setDateError(undefined);
  }

  return (
    <Sheet title={client ? "Editar ficha" : "Nuevo cliente"} onClose={onClose}>
      <form onSubmit={submit} onChange={() => setError(undefined)} noValidate className="flex flex-col gap-5">
        <Field label="Nombre" value={name} onChange={(e) => setName(e.target.value)} autoComplete="off" maxLength={60} required />
        {client ? (
          <Field label="Celular" value={phoneLabel(client.phone)} readOnly hint="El celular identifica la ficha y no se puede cambiar" />
        ) : (
          <Field label="Celular" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)}
            autoComplete="off" placeholder="300 123 4567" required />
        )}
        <fieldset className="flex min-w-0 flex-col gap-2">
          <legend className="mb-2 text-sm font-medium">Cumpleaños (opcional)</legend>
          <div className="grid grid-cols-2 gap-3">
            <Select label="Día" value={day} aria-invalid={!!dateError}
              onChange={(e) => changeDate(Number(e.target.value), Number(e.target.value) ? month : 0)}>
              <option value={0}>{month && !day ? "Elige el día" : "Sin cumpleaños"}</option>
              {days.map((d) => <option key={d} value={d}>{d}</option>)}
            </Select>
            <Select label="Mes" value={month} aria-invalid={!!dateError}
              onChange={(e) => changeDate(Number(e.target.value) ? day : 0, Number(e.target.value))}>
              <option value={0}>{day && !month ? "Elige el mes" : "Sin cumpleaños"}</option>
              {months.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
            </Select>
          </div>
          <FormError message={dateError} />
        </fieldset>
        {!client?.consent && (
          <div className="flex flex-col gap-1 text-sm">
            <label className="flex cursor-pointer items-start gap-3">
              <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)}
                required={needsConsent} className="size-5 shrink-0 accent-[var(--accent)]" />
              El cliente está de acuerdo en que guardemos sus datos
            </label>
            <a href="/privacidad.html" target="_blank" rel="noopener noreferrer" className="ml-8 w-fit font-semibold text-accent hover:underline">
              Política de privacidad
            </a>
          </div>
        )}
        <FormError message={error} />
        <Button type="submit" loading={pending} loadingText="Guardando…">{client ? "Guardar cambios" : "Crear ficha"}</Button>
      </form>
    </Sheet>
  );
}
