import { ChevronDown } from "lucide-react";
import { useState, type FormEvent } from "react";
import { promotionKind, promotionSummary, type Promotion } from "@contract";
import { cop } from "../format";
import { errorText } from "./AuthPages";
import { useBarbers, useSavePromotion, useServices } from "./hooks";
import {
  changeCondition, changeReward, choices, conditions, days, expiryOptions, fromBody, hasOptions,
  hasWalkInRule, needsServices, newForm, patchForm, quantities, rewards, scopeOptions, validateForm,
  type CatalogItem, type FieldErrors, type PromotionForm, type Template,
} from "./promotionForm";
import { Button, ChoiceChips, Field, FormError, Segmented, Select, Sheet, Skeleton } from "./ui";

type Props = {
  slug: string;
  initial: Promotion | Template;
  onClose: () => void;
  onSaved: (saved: Promotion) => void;
};

export function PromotionSheet({ slug, initial, onClose, onSaved }: Props) {
  const services = useServices(slug);
  const barbers = useBarbers(slug);
  const original = typeof initial === "string" ? undefined : initial;
  const save = useSavePromotion(slug, original?.id);
  const [form, setForm] = useState(() => typeof initial === "string" ? newForm(initial) : fromBody(initial));
  const [more, setMore] = useState(() => hasOptions(form));
  const [submitted, setSubmitted] = useState(false);
  const result = validateForm(form);
  const errors: FieldErrors = submitted ? result.errors : {};
  const catalogError = services.error ?? barbers.error;
  const { conditionKind, rewardKind } = form;
  const quantity = conditionKind === "always" || conditionKind === "first_visit" ? null : quantities[conditionKind];
  const patch = (change: Partial<PromotionForm>) => setForm(patchForm(form, change));
  const walkInRule = hasWalkInRule(form);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (result.body) {
      save.mutate(result.body, { onSuccess: onSaved });
      return;
    }
    setSubmitted(true);
    if (hasOptions(form)) setMore(true);
    const element = event.currentTarget;
    requestAnimationFrame(() => element.querySelector('[role="alert"]')?.scrollIntoView({ block: "center" }));
  }

  function scope(field: "serviceIds" | "barberIds" | "stampServiceIds", label: string, items: CatalogItem[]) {
    const value = form[field];
    const required = field === "serviceIds" && needsServices(rewardKind);
    const options = choices(items, original?.[field] ?? null, value ?? []);
    return (
      <fieldset className="flex min-w-0 flex-col gap-2">
        <legend className="mb-2 text-sm font-semibold">{label}</legend>
        <Segmented
          label={label}
          options={[...scopeOptions(required)]}
          value={value === null ? "all" : "choose"}
          onChange={(mode) => patch({ [field]: mode === "all" ? null : value ?? [] })}
        />
        {value !== null && (
          options.length ? (
            <ChoiceChips label={label} options={options} value={value} onChange={(next) => patch({ [field]: next })} />
          ) : <p className="text-sm text-muted">No hay opciones activas.</p>
        )}
        {field === "serviceIds" && <p className="text-xs text-muted">Un combo cuenta como un servicio aparte.</p>}
        <FormError message={errors[field]} />
      </fieldset>
    );
  }

  const names = (items: CatalogItem[]) => Object.fromEntries(items.map(({ id, name }) => [id, name]));
  const preview = services.data && barbers.data && (
    <div role="status" className="mt-2 max-h-[20dvh] overflow-y-auto rounded-[var(--radius-md)] border border-border bg-surface-raised p-3 break-words">
      <p className="mb-1 text-xs font-semibold text-accent">Así se verá</p>
      <p className="text-text">{result.body
        ? promotionSummary(result.body, { services: names(services.data), barbers: names(barbers.data) })
        : "Completa los campos para ver el resumen"}</p>
    </div>
  );

  return (
    <Sheet wrapTitle title={original ? "Editar promoción" : "Nueva promoción"} subtitle={preview} onClose={onClose}>
      {catalogError ? <FormError message={errorText(catalogError)} /> : !services.data || !barbers.data ? (
        <Skeleton className="h-80" />
      ) : (
        <form noValidate onSubmit={submit} className="flex flex-col gap-5">
          <div>
            <Field label="Nombre" value={form.name} onChange={(e) => patch({ name: e.target.value })} />
            <FormError message={errors.name} />
          </div>
          <div className="flex flex-col gap-3">
            <Select label="Cuándo aplica" value={conditionKind}
              onChange={(e) => setForm(changeCondition(form, e.target.value as typeof conditionKind))}>
              {Object.entries(conditions).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </Select>
            {quantity && (
              <Field label={quantity[0]} hint={quantity[1]} type="number" inputMode="numeric" value={form.conditionValue}
                onChange={(e) => patch({ conditionValue: e.target.value })} />
            )}
            <FormError message={errors.conditionValue} />
            {promotionKind(conditionKind) === "personal" && (
              <p className="text-xs text-muted">Solo para clientes que autorizaron el uso de sus datos.</p>
            )}
          </div>
          <div className="flex flex-col gap-3">
            <Select label="Qué gana" value={rewardKind}
              onChange={(e) => setForm(changeReward(form, e.target.value as typeof rewardKind))}>
              {Object.entries(rewards).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
            </Select>
            {rewardKind !== "free" && (
              <Field label={rewardKind === "percent" ? "Descuento (%)" : "Valor en pesos"} type="number" inputMode="numeric"
                value={form.rewardValue} onChange={(e) => patch({ rewardValue: e.target.value })}
                hint={rewardKind !== "percent" && form.rewardValue ? cop(Number(form.rewardValue)) : undefined} />
            )}
            <FormError message={errors.rewardValue} />
          </div>
          {conditionKind === "visits" && scope("stampServiceIds", "Qué servicios dan sello", services.data)}
          {scope("serviceIds", conditionKind === "visits" ? "En qué servicios se usa el premio" : "Sobre qué servicios", services.data)}
          {scope("barberIds", "Con qué barberos", barbers.data)}
          {conditionKind === "visits" && (
            <section className="flex flex-col gap-3 border-t border-border pt-4">
              <h3 className="font-semibold">Sellos</h3>
              <Select label="Vencimiento de los sellos" value={form.stampsExpireMonths}
                onChange={(e) => patch({ stampsExpireMonths: e.target.value })}>
                <option value="">No vencen</option>
                {expiryOptions(form.stampsExpireMonths).map(({ months, label }) => <option key={months} value={months}>{label}</option>)}
              </Select>
              <FormError message={errors.stampsExpireMonths} />
            </section>
          )}
          <div className="border-y border-border py-1">
            <Button variant="quiet" className="w-full justify-between" aria-expanded={more} onClick={() => setMore(!more)}>
              Más opciones <ChevronDown className={`size-4 ${more ? "rotate-180" : ""}`} aria-hidden="true" />
            </Button>
            {more && <MoreOptions form={form} patch={patch} errors={errors} />}
          </div>
          {(conditionKind === "visits" || walkInRule || rewardKind === "percent") && (
            <details className="group rounded-[var(--radius-md)] border border-border bg-surface-raised text-sm">
              <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between rounded-[var(--radius-md)] px-4 py-3 font-medium focus-visible:outline-2 focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
                Más reglas
                <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden="true" />
              </summary>
              <div className="flex flex-col gap-4 px-4 pt-2 pb-4">
                {conditionKind === "visits" && (
                  <>
                    <Select label="Cuándo dar el premio" value={form.stampsRewardOn}
                      onChange={(e) => patch({ stampsRewardOn: e.target.value as PromotionForm["stampsRewardOn"] })}>
                      <option value="next">En la visita siguiente</option>
                      <option value="completing">Al completar los sellos</option>
                    </Select>
                    <fieldset className="flex min-w-0 flex-col">
                      <legend className="mb-2 font-medium">¿El canje suma un sello a la tarjeta nueva?</legend>
                      <Segmented label="El canje suma un sello" value={form.redeemVisitEarnsStamp ? "yes" : "no"}
                        options={[{ id: "no", label: "No" }, { id: "yes", label: "Sí" }]}
                        onChange={(value) => patch({ redeemVisitEarnsStamp: value === "yes" })} />
                    </fieldset>
                    {form.stampsExpireMonths && (
                      <div className="flex flex-col gap-1.5">
                        <Select label="Cómo vencen los sellos" value={form.stampsExpiryMode}
                          onChange={(e) => patch({ stampsExpiryMode: e.target.value as PromotionForm["stampsExpiryMode"] })}>
                          <option value="each">Cada uno por separado</option>
                          <option value="card">Todos juntos</option>
                        </Select>
                        {form.stampsExpiryMode === "card" && <p className="text-xs text-muted">El plazo empieza con el primer sello.</p>}
                      </div>
                    )}
                  </>
                )}
                {walkInRule && (
                  <fieldset className="flex min-w-0 flex-col gap-2">
                    <legend className="mb-2 font-medium">¿Aplica a clientes de paso?</legend>
                    <Segmented label="Aplica a clientes de paso" value={form.walkInWithClientCap}
                      options={[{ id: "allow", label: "Sí" }, { id: "deny", label: "No" }]}
                      onChange={(walkInWithClientCap) => patch({ walkInWithClientCap })} />
                    <p className="text-xs text-muted">Sin ficha no se puede contar cuántas veces la usa cada cliente.</p>
                  </fieldset>
                )}
                {rewardKind === "percent" && (
                  <Select label="Redondeo del descuento" value={form.discountRounding}
                    onChange={(e) => patch({ discountRounding: Number(e.target.value) as PromotionForm["discountRounding"] })}>
                    <option value={1}>Al peso más cercano</option>
                    <option value={100}>Hacia abajo a $100</option>
                    <option value={1000}>Hacia abajo a $1.000</option>
                  </Select>
                )}
              </div>
            </details>
          )}
          <FormError message={errorText(save.error)} />
          <div className="flex gap-3">
            <Button type="submit" className="flex-1" loading={save.isPending} loadingText="Guardando…">Guardar</Button>
            <Button variant="ghost" onClick={onClose} disabled={save.isPending}>Cancelar</Button>
          </div>
        </form>
      )}
    </Sheet>
  );
}

function MoreOptions({ form, patch, errors }: {
  form: PromotionForm;
  patch: (change: Partial<PromotionForm>) => void;
  errors: FieldErrors;
}) {
  const input = (key: "validFrom" | "validTo" | "startMin" | "endMin" | "maxUsesPerClient" | "maxUsesTotal",
    label: string, type: "date" | "time" | "number") => (
    <div className="min-w-0">
      <Field label={label} type={type} value={form[key]} onChange={(e) => patch({ [key]: e.target.value })}
        step={type === "time" ? 300 : undefined} inputMode={type === "number" ? "numeric" : undefined} />
      <FormError message={errors[key]} />
    </div>
  );
  return (
    <div className="flex flex-col gap-4 py-4">
      <div className="grid gap-3 sm:grid-cols-2">
        {input("validFrom", "Desde", "date")}
        {input("validTo", "Hasta", "date")}
      </div>
      <div className="flex flex-col gap-2">
        <p className="text-sm font-medium">Días de la semana</p>
        <ChoiceChips compact label="Días de la semana" options={days} value={form.weekdays ?? []}
          onChange={(next) => patch({ weekdays: next.length ? next : null })} />
        <p className="text-xs text-muted">{form.weekdays ? "Quita la selección para aplicar todos los días." : "Aplica todos los días."}</p>
        <FormError message={errors.weekdays} />
      </div>
      <div className="grid grid-cols-2 gap-3">
        {input("startMin", "Hora de inicio", "time")}
        {input("endMin", "Hora final", "time")}
      </div>
      <p className="text-xs text-muted">Las 00:00 como hora final indican medianoche.</p>
      <fieldset className="grid grid-cols-2 gap-3">
        <legend className="mb-2 text-sm font-medium">Máximo de usos</legend>
        {input("maxUsesPerClient", "Por cliente", "number")}
        {input("maxUsesTotal", "En total", "number")}
      </fieldset>
    </div>
  );
}
