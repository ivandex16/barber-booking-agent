import { Award, CalendarClock, ChevronDown, ClockAlert, Gift, Infinity, UserPlus } from "lucide-react";
import { Fragment, type ReactNode } from "react";
import { promotionKind, type PanelService, type Promotion, type PromotionBody } from "@contract";
import { cop } from "../format";
import { promotionPhrase } from "./promotionCard";
import {
  changeCondition, changeReward, choices, conditions, days, expiryOptions, hasWalkInRule,
  needsServices, quantities, rewards, scopeOptions, type CatalogItem, type FieldErrors, type PromotionForm,
} from "./promotionForm";
import { previewPrice } from "./promotionSteps";
import { ChoiceChips, Field, FormError, Segmented, Select, Toggle, controlClass } from "./ui";

type Fields = {
  form: PromotionForm;
  patch: (change: Partial<PromotionForm>) => void;
  errors: FieldErrors;
  services: PanelService[];
  barbers: CatalogItem[];
  original?: Promotion;
};

const card = "rounded-[var(--radius-md)] border border-border bg-surface p-4 lg:rounded-[var(--radius-lg)] lg:p-6";
const selected = "border-accent bg-accent-container font-semibold text-on-accent-container";
const normal = "border-border bg-surface text-muted hover:border-muted";
const choice = "cursor-pointer rounded-[var(--radius-md)] border text-sm focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50";

function Scope({ fields, field, label }: {
  fields: Fields; field: "serviceIds" | "barberIds" | "stampServiceIds"; label: string;
}) {
  const { form, patch, errors, services, barbers, original } = fields;
  const value = form[field];
  const required = field === "serviceIds" && needsServices(form.rewardKind);
  const items = field === "barberIds" ? barbers : services;
  const options = choices(items, original?.[field] ?? null, value ?? []);
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <div className="flex items-center justify-between gap-2 lg:flex-col lg:items-stretch">
        <p className="text-sm font-semibold lg:text-base">{label}</p>
        <div role="group" aria-label={label} className="grid shrink-0 grid-cols-2 gap-1.5 lg:gap-2">
          {scopeOptions(required).map((option) => {
            const all = option.id === "all";
            const checked = all === (value === null);
            return (
              <button type="button" key={option.id} disabled={"disabled" in option && option.disabled} aria-pressed={checked}
                className={`${choice} h-9 px-2 lg:h-11 ${checked ? selected : normal}`}
                onClick={() => patch({ [field]: all ? null : value ?? [] })}>{option.label}</button>
            );
          })}
        </div>
      </div>
      {value !== null && (options.length
        ? <ChoiceChips label={label} options={options} value={value} onChange={(next) => patch({ [field]: next })} />
        : <p className="text-sm text-muted">No hay opciones activas.</p>)}
      {field === "serviceIds" && <p className="text-xs text-muted">Un combo cuenta como un servicio aparte.</p>}
      <FormError message={errors[field]} />
    </div>
  );
}

const conditionInfo = {
  always: [Infinity, "Aplica en cualquier reserva, sin condición."],
  visits: [Award, "Premia cada cierto número de visitas cobradas."],
  birthday: [Gift, "Unos días antes y después de su cumpleaños."],
  first_visit: [UserPlus, "Solo para clientes que vienen por primera vez."],
  win_back: [ClockAlert, "Para clientes que llevan días sin venir."],
  advance: [CalendarClock, "Si reserva con horas de anticipación."],
} as const;

export function ConditionStep(fields: Fields) {
  const { form, patch, errors } = fields;
  return (
    <>
      <section className={`${card} lg:p-5!`}>
        <Field label={<span className="text-sm text-text">Nombre de la promoción</span>} placeholder="Ej. Sellos de fidelidad" value={form.name}
          onChange={(e) => patch({ name: e.target.value })}
        />
        <p className="mt-1.5 hidden text-sm text-muted lg:block">Así la identificarás en tu lista y en los reportes.</p>
        <FormError message={errors.name} />
      </section>
      <div role="radiogroup" aria-label="Cuándo aplica" className="grid gap-3 lg:grid-cols-2 lg:gap-4">
        {(Object.keys(conditions) as (keyof typeof conditions)[]).map((kind) => {
          const [Icon, description] = conditionInfo[kind];
          const checked = form.conditionKind === kind;
          const quantity = kind === "always" || kind === "first_visit" ? null : quantities[kind];
          return (
            <Fragment key={kind}>
              <div className={`relative grid min-w-0 grid-cols-[auto_1fr] content-start items-start gap-3 rounded-[var(--radius-md)] border p-4 lg:gap-3.5 lg:rounded-[var(--radius-lg)] lg:p-5 ${checked ? selected : normal}`}>
                <span className="grid shrink-0 place-items-center lg:size-10 lg:rounded-[var(--radius-md)] lg:border lg:border-border lg:bg-surface-raised lg:text-text">
                  <Icon className="size-5" aria-hidden="true" />
                </span>
                <div className="min-w-0">
                  <button type="button" role="radio" aria-checked={checked}
                    className={`block cursor-pointer text-left font-semibold after:absolute after:inset-0 focus-visible:outline-accent ${checked ? "" : "text-text"}`}
                    onClick={() => patch(changeCondition(form, kind, { rename: !fields.original }))}>{conditions[kind]}</button>
                  <p className="mt-1 text-sm font-normal">{description}</p>
                </div>
                {checked && quantity && (
                  <div className="relative col-span-2 rounded-[var(--radius-md)] border border-border bg-surface px-3.5 py-2.5 text-sm font-normal text-text">
                    <label className="flex flex-wrap items-center gap-2">
                      {kind === "visits" && "Cada"}
                      <input type="number" inputMode="numeric" aria-label={quantity[0]} value={form.conditionValue}
                        className={`${controlClass} min-h-9! w-20! px-1! py-1! text-center text-base! tabular-nums`}
                        onChange={(e) => patch({ conditionValue: e.target.value })} />
                      {quantity[0].toLowerCase()}
                    </label>
                    <p className="mt-2 text-xs text-muted">{quantity[1]}</p>
                    <FormError message={errors.conditionValue} />
                  </div>
                )}
                {checked && promotionKind(kind) === "personal" && (
                  <p className="col-span-2 text-xs font-normal">Solo para clientes que autorizaron el uso de sus datos.</p>
                )}
              </div>
              {checked && kind === "visits" && <StampRules {...fields} />}
            </Fragment>
          );
        })}
      </div>
    </>
  );
}

function StampRules(fields: Fields) {
  const { form, patch, errors } = fields;
  const question = "¿El canje suma un sello a la tarjeta nueva?";
  return (
    <section className={`${card} flex flex-col gap-4 lg:order-last lg:col-span-2 lg:gap-5`}>
      <div>
        <h2 className="font-semibold lg:text-(length:--text-preview)">Reglas de sellos</h2>
        <p className="mt-1 hidden text-sm text-muted lg:block">Define cómo acumula sellos el cliente al completar sus visitas.</p>
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <Scope fields={fields} field="stampServiceIds" label="Qué servicios dan sello" />
        <div>
          <Select label="Vencimiento de los sellos" value={form.stampsExpireMonths}
            onChange={(e) => patch({ stampsExpireMonths: e.target.value })}>
            <option value="">No vencen</option>
            {expiryOptions(form.stampsExpireMonths).map(({ months, label }) => <option key={months} value={months}>{label}</option>)}
          </Select>
          <FormError message={errors.stampsExpireMonths} />
        </div>
      </div>
      <details className="group rounded-[var(--radius-md)] border border-border bg-surface-raised text-sm">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between px-4 py-3 font-medium focus-visible:outline-accent [&::-webkit-details-marker]:hidden">
          Más reglas
          <ChevronDown className="size-4 motion-safe:transition-transform group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="grid gap-4 px-4 pt-2 pb-4 lg:grid-cols-2">
          <Select label="Cuándo dar el premio" value={form.stampsRewardOn}
            onChange={(e) => patch({ stampsRewardOn: e.target.value as PromotionForm["stampsRewardOn"] })}>
            <option value="next">En la visita siguiente</option>
            <option value="completing">Al completar los sellos</option>
          </Select>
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
          <div className="flex items-center justify-between gap-3 lg:col-span-2">
            {question}
            <Toggle label={question} checked={form.redeemVisitEarnsStamp} onChange={(redeemVisitEarnsStamp) => patch({ redeemVisitEarnsStamp })} />
          </div>
        </div>
      </details>
    </section>
  );
}

export function RewardStep(fields: Fields) {
  const { form, patch, errors } = fields;
  const { rewardKind, rewardValue } = form;
  return (
    <>
      <section className="flex flex-col gap-4 lg:gap-5 lg:rounded-[var(--radius-lg)] lg:border lg:border-border lg:bg-surface lg:p-6">
        <div role="group" aria-label="Tipo de premio" className="grid grid-cols-2 gap-2.5 lg:grid-cols-4 lg:gap-3">
          {(Object.keys(rewards) as (keyof typeof rewards)[]).map((kind) => (
            <button key={kind} type="button" aria-pressed={rewardKind === kind}
              className={`${choice} h-12 ${rewardKind === kind ? selected : normal}`}
              onClick={() => kind !== rewardKind && patch(changeReward(form, kind))}>{rewards[kind]}</button>
          ))}
        </div>
        {rewardKind === "percent" ? (
          <div className="flex flex-col gap-4 max-lg:rounded-[var(--radius-md)] max-lg:border max-lg:border-border max-lg:bg-surface max-lg:p-4">
            <div className="flex flex-col gap-3 lg:flex-row lg:items-center">
              <p className="text-sm font-semibold lg:hidden">Porcentaje de descuento</p>
              <span className="hidden text-sm text-muted lg:inline">Valor rápido:</span>
              <div className="grid grid-cols-3 gap-2">
                {[10, 20, 50].map((n) => (
                  <button key={n} type="button" aria-pressed={Number(rewardValue) === n}
                    className={`${choice} h-11 lg:px-5 ${Number(rewardValue) === n ? selected : normal}`}
                    onClick={() => patch({ rewardValue: String(n) })}>{n} %</button>
                ))}
              </div>
              <label className="flex items-center gap-2 text-sm text-muted lg:ml-auto">
                Otro:
                <input aria-label="Otro porcentaje" type="number" inputMode="numeric" value={rewardValue}
                  className={`${controlClass} w-24! text-center text-base! tabular-nums`}
                  onChange={(e) => patch({ rewardValue: e.target.value })} /> %
              </label>
            </div>
            <FormError message={errors.rewardValue} />
            <div className="flex flex-col gap-2 lg:items-start lg:[&_[role=tab]]:min-w-24">
              <p className="text-sm font-medium">Redondeo del descuento</p>
              <Segmented label="Redondeo del descuento" value={String(form.discountRounding)}
                options={[{ id: "1", label: "Al peso" }, { id: "100", label: "A $100" }, { id: "1000", label: "A $1.000" }]}
                onChange={(value) => patch({ discountRounding: Number(value) as PromotionForm["discountRounding"] })} />
              <p className="text-xs text-muted">Las de $100 y $1.000 redondean hacia abajo.</p>
            </div>
          </div>
        ) : rewardKind !== "free" && (
          <div>
            <Field label="Valor en pesos" type="number" inputMode="numeric" value={rewardValue}
              onChange={(e) => patch({ rewardValue: e.target.value })} hint={rewardValue ? cop(Number(rewardValue)) : undefined} />
            <FormError message={errors.rewardValue} />
          </div>
        )}
      </section>
      <div className="grid gap-4 max-lg:rounded-[var(--radius-md)] max-lg:border max-lg:border-border max-lg:bg-surface max-lg:p-4 lg:grid-cols-2">
        <div className={`${card} max-lg:border-0 max-lg:p-0 lg:p-5!`}>
          <Scope fields={fields} field="serviceIds" label={form.conditionKind === "visits" ? "En qué servicios se usa el premio" : "Sobre qué servicios"} />
        </div>
        <div className={`${card} max-lg:rounded-none max-lg:border-x-0 max-lg:border-b-0 max-lg:px-0 max-lg:pb-0 lg:p-5!`}>
          <Scope fields={fields} field="barberIds" label="Con qué barberos" />
        </div>
      </div>
    </>
  );
}

export function Preview({ body, services }: { body?: PromotionBody; services: PanelService[] }) {
  const price = body && previewPrice(body, services);
  const names = Object.fromEntries(services.map(({ id, name }) => [id, name]));
  return (
    <section role="status" className={`${card} flex items-center justify-between gap-3 bg-surface-raised! lg:gap-6 lg:p-5!`}>
      <div className="min-w-0">
        <p className="mb-1 text-sm text-muted">Así se verá</p>
        <p className="text-sm font-semibold [overflow-wrap:anywhere] lg:text-(length:--text-preview)">
          {body ? promotionPhrase(body, names, true) : "Completa los campos para ver cómo queda."}
        </p>
      </div>
      {price && (
        <p className="flex shrink-0 flex-col items-end tabular-nums lg:flex-row lg:items-center lg:gap-3">
          <s className="text-sm text-muted">{cop(price.price)}</s>
          <span className="text-(length:--text-preview) font-semibold text-success lg:font-heading lg:text-(length:--text-price) lg:font-normal">
            {cop(price.final)}<span className="hidden lg:inline"> COP</span>
          </span>
        </p>
      )}
    </section>
  );
}

const weekdays = days.map((day, i) => ({
  ...day, label: <><span className="lg:hidden">{day.label}</span><span className="hidden lg:inline">{["Lun", "Mar", "Mié", "Jue", "Vie", "Sáb", "Dom"][i]}</span></>,
}));

function optional(short: string, full: string) {
  return (
    <span className="text-sm font-medium text-text">
      <span className="lg:hidden">{short}</span>
      <span className="hidden lg:inline">{full} <span className="font-normal text-muted">(opcional)</span></span>
    </span>
  );
}

export function LimitsStep({ form, patch, errors }: Fields) {
  const input = (key: "validFrom" | "validTo" | "startMin" | "endMin" | "maxUsesPerClient" | "maxUsesTotal",
    label: ReactNode, type: "date" | "time" | "number") => (
    <div className="min-w-0">
      <Field label={label} type={type} value={form[key]} onChange={(e) => patch({ [key]: e.target.value })}
        placeholder={type === "number" ? "Sin límite" : undefined}
        step={type === "time" ? 300 : undefined} inputMode={type === "number" ? "numeric" : undefined} />
      <FormError message={errors[key]} />
    </div>
  );
  return (
    <section className={`${card} flex flex-col gap-4 lg:gap-5`}>
      <div className="grid grid-cols-2 gap-3 lg:gap-4 max-lg:[&_input]:min-w-0 max-lg:[&_input]:px-1">
        {input("validFrom", optional("Desde", "Fecha de inicio"), "date")}
        {input("validTo", optional("Hasta", "Fecha de fin"), "date")}
      </div>
      <div className="flex flex-col gap-2 [&_button[aria-pressed=false]]:bg-surface lg:[&_[role=group]]:gap-2">
        {optional("Días válidos", "Días válidos")}
        <ChoiceChips compact label="Días válidos" options={weekdays} value={form.weekdays ?? []}
          onChange={(next) => patch({ weekdays: next.length ? next : null })} />
        <p className="text-xs text-muted">{form.weekdays ? "Quita la selección para aplicar todos los días." : "Aplica todos los días."}</p>
        <FormError message={errors.weekdays} />
      </div>
      <div>
        <div className="grid grid-cols-2 gap-3 lg:gap-4 max-lg:[&_input]:min-w-0 max-lg:[&_input]:px-1">
          {input("startMin", optional("Hora inicio", "Hora de inicio"), "time")}
          {input("endMin", optional("Hora fin", "Hora de fin"), "time")}
        </div>
        <p className="mt-2 text-xs text-muted">Las 00:00 como hora final indican medianoche.</p>
      </div>
      <div className="grid grid-cols-2 gap-3 lg:gap-4">
        {input("maxUsesPerClient", optional("Por cliente", "Máximo por cliente"), "number")}
        {input("maxUsesTotal", optional("En total", "Máximo en total"), "number")}
      </div>
      {hasWalkInRule(form) && (
        <div className="flex flex-col gap-2">
          <p className="text-sm font-medium">¿Aplica a clientes de paso?</p>
          <Segmented label="Aplica a clientes de paso" value={form.walkInWithClientCap}
            options={[{ id: "allow", label: "Sí" }, { id: "deny", label: "No" }]}
            onChange={(walkInWithClientCap) => patch({ walkInWithClientCap })} />
          <p className="text-xs text-muted">Sin ficha no se puede contar cuántas veces la usa cada cliente.</p>
        </div>
      )}
    </section>
  );
}
