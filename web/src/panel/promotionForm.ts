// Los controles dejan números y fechas en blanco. Solo el contrato decide si se pueden guardar.
import { PromotionBody } from "../../../src/api/contract";
import { toHHMM, toMinutes } from "../dates";
import { DAY_NAMES, WEEK } from "./schedule";

export const conditions = {
  always: "Siempre",
  visits: "Al completar visitas",
  birthday: "Cumpleaños",
  first_visit: "Primera visita",
  win_back: "Si no viene hace un tiempo",
  advance: "Si reserva con anticipación",
};
export const quantities = {
  visits: ["Visitas", "De 2 a 50 visitas cobradas."],
  birthday: ["Días antes y después", "De 0 a 15. Con 0 aplica solo el día del cumpleaños."],
  win_back: ["Días sin venir", "De 15 a 365 días desde la última visita."],
  advance: ["Horas antes", "De 1 a 720 horas de anticipación."],
} as const;
export const rewards = {
  percent: "% de descuento",
  amount: "Valor fijo",
  fixed_price: "Precio final fijo",
  free: "Servicio gratis",
};
export const scopeOptions = (required: boolean) => [
  { id: "all", label: "Todos", disabled: required },
  { id: "choose", label: "Elegir" },
] as const;

export function expiryOptions(current: string) {
  // Al editar, conserva también plazos válidos creados por la API fuera de la lista habitual.
  return [...new Set([3, 6, 12, 24, 36, Number(current)])].filter(Boolean).sort((a, b) => a - b)
    .map((months) => ({ months, label: months === 1 ? "1 mes" : `${months} meses` }));
}

export type CatalogItem = { id: string; name: string; active: boolean };
export function choices(items: CatalogItem[], original: string[] | null, selected: string[]) {
  return items.filter((item) => item.active || original?.includes(item.id)).map(({ id, name, active }) => ({
    id, label: active ? name : `${name} (inactivo)`, disabled: !active && !selected.includes(id),
  }));
}

export const days = WEEK.map((id, i) => ({
  id, label: "LMXJVSD".charAt(i), name: DAY_NAMES[id],
}));
export const templates = {
  visits: { label: "Sellos", hint: "50 % al completar 6 visitas. Los sellos vencen a los 12 meses." },
  birthday: { label: "Cumpleaños", hint: "20 % desde 3 días antes hasta 3 días después." },
  blank: { label: "En blanco", hint: "Elige la condición y el premio desde cero." },
};
export type Template = keyof typeof templates;
type Choices = "serviceIds" | "barberIds" | "stampServiceIds" | "weekdays";
export type PromotionForm = {
  [K in keyof PromotionBody]: K extends Choices | "conditionKind" | "rewardKind" ? PromotionBody[K] : string;
};

export function fromBody(body: PromotionBody): PromotionForm {
  const b = PromotionBody.parse(body);
  return {
    ...b,
    conditionValue: String(b.conditionValue ?? ""),
    rewardValue: String(b.rewardValue ?? ""),
    validFrom: b.validFrom ?? "",
    validTo: b.validTo ?? "",
    startMin: b.startMin === null ? "" : toHHMM(b.startMin),
    // El selector de hora representa la medianoche como 00:00, incluso al final del día.
    endMin: b.endMin === null ? "" : toHHMM(b.endMin % 1440),
    maxUsesTotal: String(b.maxUsesTotal ?? ""),
    maxUsesPerClient: String(b.maxUsesPerClient ?? ""),
    stampsExpireMonths: String(b.stampsExpireMonths ?? ""),
  };
}

export function newForm(template: Template): PromotionForm {
  const base: PromotionForm = {
    name: "", conditionKind: "always", conditionValue: "", rewardKind: "percent", rewardValue: "",
    serviceIds: null, barberIds: null, validFrom: "", validTo: "", weekdays: null, startMin: "", endMin: "",
    maxUsesTotal: "", maxUsesPerClient: "", stampServiceIds: null, stampsExpireMonths: "",
  };
  if (template === "blank") return base;
  return {
    ...base, name: templates[template].label, conditionKind: template,
    ...(template === "visits"
      ? { conditionValue: "6", rewardValue: "50", stampsExpireMonths: "12" }
      : { conditionValue: "3", rewardValue: "20" }),
  };
}

export function changeCondition(form: PromotionForm, conditionKind: PromotionBody["conditionKind"]): PromotionForm {
  if (conditionKind === form.conditionKind) return form;
  return { ...form, conditionKind, conditionValue: "", stampServiceIds: null, stampsExpireMonths: "" };
}

export const needsServices = (reward: PromotionBody["rewardKind"]) => reward === "fixed_price" || reward === "free";

export function changeReward(form: PromotionForm, rewardKind: PromotionBody["rewardKind"]): PromotionForm {
  const serviceIds = needsServices(rewardKind) ? form.serviceIds ?? [] : form.serviceIds;
  return { ...form, rewardKind, rewardValue: "", serviceIds };
}

export function hasOptions(f: PromotionForm) {
  return Boolean(f.validFrom || f.validTo || f.weekdays || f.startMin || f.endMin || f.maxUsesTotal || f.maxUsesPerClient);
}

const numberOrNull = (s: string) => s === "" ? null : Number(s);
export type FieldErrors = Partial<Record<keyof PromotionForm, string>>;

export function validateForm(f: PromotionForm) {
  const result = PromotionBody.safeParse({
    ...f,
    conditionValue: numberOrNull(f.conditionValue),
    rewardValue: numberOrNull(f.rewardValue),
    validFrom: f.validFrom || null,
    validTo: f.validTo || null,
    startMin: f.startMin ? toMinutes(f.startMin) : null,
    endMin: f.endMin === "00:00" ? 1440 : f.endMin ? toMinutes(f.endMin) : null,
    maxUsesTotal: numberOrNull(f.maxUsesTotal),
    maxUsesPerClient: numberOrNull(f.maxUsesPerClient),
    stampsExpireMonths: numberOrNull(f.stampsExpireMonths),
  });
  const errors: FieldErrors = {};
  for (const issue of result.error?.issues ?? []) {
    errors[issue.path[0] as keyof PromotionForm] ??= issue.message;
  }
  return { body: result.data, errors };
}
