// Los controles dejan números y fechas en blanco. Solo el contrato decide si se pueden guardar.
import { PromotionBody, promotionKind } from "../../../src/api/contract";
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
  visits: { label: "Sellos", hint: "Con 6 sellos, la siguiente visita sale al 50 %" },
  birthday: { label: "Cumpleaños", hint: "20 % en la semana de su cumpleaños" },
  first_visit: { label: "Primera visita", hint: "Bienvenida a clientes nuevos" },
  win_back: { label: "Te extrañamos", hint: "Si lleva 45 o más días sin venir" },
  slow_hours: { label: "Horas flojas", hint: "Lunes a jueves, de 2:00 a 5:00 p. m." },
  blank: { label: "En blanco", hint: "Crear una regla desde cero" },
};
export type Template = keyof typeof templates;
type TextInput = "conditionValue" | "rewardValue" | "validFrom" | "validTo" | "startMin" | "endMin"
  | "maxUsesTotal" | "maxUsesPerClient" | "stampsExpireMonths";
export type PromotionForm = {
  [K in keyof PromotionBody]: K extends TextInput ? string : PromotionBody[K];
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
    stampsRewardOn: "next", redeemVisitEarnsStamp: false, stampsExpiryMode: "each",
    walkInWithClientCap: "allow", discountRounding: 1,
  };
  if (template === "blank") return base;
  const form = { ...base, name: templates[template].label, rewardValue: "20" };
  switch (template) {
    case "visits":
      return { ...form, conditionKind: template, conditionValue: "6", rewardValue: "50", stampsExpireMonths: "12" };
    case "birthday":
      return { ...form, conditionKind: template, conditionValue: "3" };
    case "first_visit":
      return { ...form, conditionKind: template, rewardValue: "15" };
    case "win_back":
      return { ...form, conditionKind: template, conditionValue: "45" };
    case "slow_hours":
      return { ...form, weekdays: [1, 2, 3, 4], startMin: "14:00", endMin: "17:00" };
  }
}

export function hasWalkInRule(form: PromotionForm) {
  return promotionKind(form.conditionKind) === "calendar" && Number(form.maxUsesPerClient) > 0;
}

export function patchForm(form: PromotionForm, change: Partial<PromotionForm>): PromotionForm {
  const next = { ...form, ...change };
  if (next.conditionKind !== "visits") {
    next.stampServiceIds = null;
    next.stampsExpireMonths = "";
    next.stampsRewardOn = "next";
    next.redeemVisitEarnsStamp = false;
  }
  if (!next.stampsExpireMonths) next.stampsExpiryMode = "each";
  if (!hasWalkInRule(next)) next.walkInWithClientCap = "allow";
  if (next.rewardKind !== "percent") next.discountRounding = 1;
  return next;
}

const conditionNames: Record<PromotionBody["conditionKind"], string> = {
  visits: templates.visits.label,
  birthday: templates.birthday.label,
  first_visit: templates.first_visit.label,
  win_back: templates.win_back.label,
  advance: "Reserva anticipada",
  always: "Descuento",
};
const automaticNames = new Set([
  ...Object.values(conditionNames),
  ...Object.values(templates).map((template) => template.label),
]);

export function changeCondition(
  form: PromotionForm, conditionKind: PromotionBody["conditionKind"], { rename = false } = {},
): PromotionForm {
  if (conditionKind === form.conditionKind) return form;
  const name = rename && automaticNames.has(form.name.trim()) ? conditionNames[conditionKind] : form.name;
  return patchForm(form, { name, conditionKind, conditionValue: "" });
}

export const needsServices = (reward: PromotionBody["rewardKind"]) => reward === "fixed_price" || reward === "free";

export function changeReward(form: PromotionForm, rewardKind: PromotionBody["rewardKind"]): PromotionForm {
  const serviceIds = needsServices(rewardKind) ? form.serviceIds ?? [] : form.serviceIds;
  return patchForm(form, { rewardKind, rewardValue: "", serviceIds });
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
