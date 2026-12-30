// Crear o editar un servicio: nombre, descripción, duración, precio, quién lo hace y si se ofrece.
// Cambiar duración o precio no toca las citas ya agendadas (cada cita guarda su precio y su hora de fin).
// Un combo puede decir qué incluye ("Corte + barba" → Corte y Barba): así el panel avisa si a un barbero
// le quitas una parte pero sigue haciendo el combo.

import { useState, type FormEvent } from "react";
import { NewServiceBody, UpdateServiceBody, type PanelBarber, type PanelService } from "@contract";
import { cop } from "../format";
import { imagePath } from "../api/panel";
import { useCreateService, useUpdateService } from "./hooks";
import { ImagePicker } from "./ImagePicker";
import { Avatar, Button, controlClass, Field, FormError, Sheet, Toggle } from "./ui";

const QUICK = [15, 20, 30, 45, 60, 90];

export function ServiceSheet({
  slug,
  service,
  services,
  barbers,
  canEdit,
  canEditPhoto,
  onClose,
}: {
  slug: string;
  /** undefined = servicio nuevo */
  service?: PanelService;
  /** Todos los servicios (para elegir qué incluye un combo y para los avisos). */
  services: PanelService[];
  barbers: PanelBarber[];
  canEdit: boolean;
  canEditPhoto: boolean;
  onClose: () => void;
}) {
  const isNew = !service;
  const [name, setName] = useState(service?.name ?? "");
  const [description, setDescription] = useState(service?.description ?? "");
  const [durationMin, setDuration] = useState(String(service?.durationMin ?? 30));
  const [price, setPrice] = useState(String(service?.priceCOP ?? ""));
  const [barberIds, setBarberIds] = useState<string[]>(service?.barberIds ?? barbers.filter((b) => b.active).map((b) => b.id));
  const [active, setActive] = useState(service?.active ?? true);
  const [includes, setIncludes] = useState<string[]>(service?.includes ?? []);
  // Puede incluir: servicios activos que no son combos (un solo nivel) y que no son él mismo.
  const parts = services.filter((s) => s.id !== service?.id && s.includes.length === 0 && (s.active || includes.includes(s.id)));
  // Si este servicio ya es parte de un combo, no puede ser combo.
  const partOf = service ? services.filter((s) => s.includes.includes(service.id)) : [];
  // Aviso: barberos que le quitas a este servicio pero siguen haciendo un combo que lo incluye.
  const stillInCombo = service
    ? service.barberIds
        .filter((id) => !barberIds.includes(id))
        .flatMap((id) => partOf.filter((c) => c.active && c.barberIds.includes(id)).map((c) => ({ barber: barbers.find((b) => b.id === id)?.name ?? id, combo: c.name })))
    : [];
  const [error, setError] = useState<string>();
  const create = useCreateService(slug);
  const update = useUpdateService(slug, service?.id ?? "");
  const pending = create.isPending || update.isPending;
  const changedMoney = service && (Number(durationMin) !== service.durationMin || Number(price) !== service.priceCOP);

  const toggleBarber = (id: string) => setBarberIds((ids) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]));

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const fields = {
      name: name.trim(),
      description: description.trim() || undefined,
      durationMin: Number(durationMin),
      priceCOP: Number(price.replace(/\D/g, "")),
      barberIds,
      includes,
    };
    if (isNew) {
      const body = NewServiceBody.safeParse(fields);
      if (!body.success) return setError(body.error.issues[0]?.message);
      setError(undefined);
      create.mutate(body.data, { onSuccess: onClose });
    } else {
      const body = UpdateServiceBody.safeParse({ ...fields, description: description.trim() || null, active });
      if (!body.success) return setError(body.error.issues[0]?.message);
      setError(undefined);
      update.mutate(body.data, { onSuccess: onClose });
    }
  };

  return (
    <Sheet title={isNew ? "Nuevo servicio" : service.name} subtitle={!isNew && !service.active ? "Inactivo: no se ofrece" : undefined} onClose={onClose}>
      {service ? (
        <section className="mb-5 flex flex-col gap-2 border-b border-border pb-5">
          <span className="text-xs font-medium text-muted">Imagen (sale en la web de reservas)</span>
          <ImagePicker
            slug={slug}
            path={imagePath.service(service.id)}
            url={(services.find((s) => s.id === service.id) ?? service).imageUrl}
            name={service.name}
            shape="wide"
            what="La imagen"
            canEdit={canEditPhoto}
          />
        </section>
      ) : (
        <p className="mb-4 text-xs text-muted">La imagen se la pones después de crearlo.</p>
      )}
      <form onSubmit={submit} className="flex flex-col gap-4">
        <fieldset disabled={!canEdit} className="flex flex-col gap-4">
          <Field label="Nombre" value={name} maxLength={60} placeholder="Ej. Corte + barba" onChange={(e) => setName(e.target.value)} autoFocus={isNew} />
          <label className="flex flex-col gap-1.5">
            <span className="text-xs font-medium text-muted">Descripción (opcional)</span>
            <textarea
              className={`${controlClass} min-h-20 resize-y`}
              maxLength={200}
              value={description}
              placeholder="Lo que incluye: lavado, toalla caliente…"
              onChange={(e) => setDescription(e.target.value)}
            />
            <span className="self-end text-[11px] text-muted tabular-nums">{description.length}/200</span>
          </label>

          <div className="grid grid-cols-2 gap-3">
            <Field label="Duración (min)" type="number" inputMode="numeric" min={5} max={480} step={5} value={durationMin} onChange={(e) => setDuration(e.target.value)} />
            <Field
              label="Precio (COP)"
              inputMode="numeric"
              value={price}
              placeholder="25000"
              hint={price ? cop(Number(price.replace(/\D/g, "")) || 0) : undefined}
              onChange={(e) => setPrice(e.target.value.replace(/\D/g, ""))}
            />
          </div>
          <div className="flex flex-wrap gap-2" aria-label="Duraciones comunes">
            {QUICK.map((m) => (
              <button
                key={m}
                type="button"
                onClick={() => setDuration(String(m))}
                className={`min-h-9 cursor-pointer rounded-[8px] border px-3 text-xs tabular-nums ${Number(durationMin) === m ? "border-accent bg-accent font-semibold text-on-accent" : "border-border bg-surface-raised text-muted hover:border-muted"}`}
              >
                {m} min
              </button>
            ))}
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-1.5 text-xs font-medium text-muted">¿Quién lo hace?</legend>
            <div className="flex flex-wrap gap-2">
              {barbers.map((b) => {
                const on = barberIds.includes(b.id);
                return (
                  <button
                    key={b.id}
                    type="button"
                    aria-pressed={on}
                    onClick={() => toggleBarber(b.id)}
                    className={`inline-flex min-h-10 cursor-pointer items-center gap-2 rounded-full border py-1 pr-3 pl-1 text-sm transition-colors ${on ? "border-accent bg-accent-container text-on-accent-container" : "border-border bg-surface-raised text-muted hover:border-muted"} ${b.active ? "" : "opacity-60"}`}
                  >
                    <Avatar name={b.name} size="sm" photoUrl={b.photoUrl} />
                    {b.name}
                    {!b.active && <span className="text-[11px]">(inactivo)</span>}
                  </button>
                );
              })}
            </div>
            {barberIds.length === 0 && <p className="text-xs text-danger">Si nadie lo hace, los clientes no lo pueden reservar.</p>}
            {stillInCombo.map(({ barber, combo }) => (
              <p key={barber + combo} className="rounded-[var(--radius-md)] border border-accent/50 bg-accent-container/50 px-3 py-2 text-xs text-on-accent-container">
                {barber} sigue haciendo <strong>{combo}</strong>, que incluye {name || "este servicio"}. Ábrelo y quítaselo si tampoco lo hace.
              </p>
            ))}
          </fieldset>

          {partOf.length > 0 ? (
            <p className="text-xs text-muted">Hace parte de {partOf.map((c) => c.name).join(", ")}.</p>
          ) : (
            parts.length > 0 && (
              <fieldset className="flex flex-col gap-2">
                <legend className="mb-1.5 text-xs font-medium text-muted">¿Es un combo? Marca lo que incluye</legend>
                <div className="flex flex-wrap gap-2">
                  {parts.map((p) => {
                    const on = includes.includes(p.id);
                    return (
                      <button
                        key={p.id}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setIncludes((x) => (on ? x.filter((y) => y !== p.id) : [...x, p.id]))}
                        className={`min-h-9 cursor-pointer rounded-[8px] border px-3 text-sm transition-colors ${on ? "border-accent bg-accent-container text-on-accent-container" : "border-border bg-surface-raised text-muted hover:border-muted"}`}
                      >
                        {p.name}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[11px] text-muted">Sirve para avisarte: si a un barbero le quitas una parte, te recordamos el combo.</p>
              </fieldset>
            )
          )}

          {!isNew && (
            <label className="flex items-center justify-between gap-3 rounded-[var(--radius-md)] border border-border bg-surface-raised px-3 py-2.5 text-sm">
              <span>
                <span className="block font-medium">Se ofrece</span>
                <span className="block text-xs text-muted">
                  {active
                    ? "Aparece en WhatsApp, en la web y en el panel."
                    : `Ya no se puede reservar.${service.upcomingAppointments ? ` Las ${service.upcomingAppointments} citas ya agendadas se mantienen.` : ""}`}
                </span>
              </span>
              <Toggle checked={active} onChange={setActive} label="Se ofrece" />
            </label>
          )}
        </fieldset>

        {changedMoney && (
          <p className="text-xs text-muted">Las citas que ya están agendadas mantienen su precio y su hora; el cambio aplica a las nuevas.</p>
        )}
        <FormError message={error} />
        {canEdit && (
          <Button type="submit" loading={pending} loadingText={isNew ? "Creando…" : "Guardando…"}>
            {isNew ? "Crear servicio" : "Guardar cambios"}
          </Button>
        )}
      </form>
    </Sheet>
  );
}
