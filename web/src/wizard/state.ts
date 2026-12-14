// Estado del wizard: en qué paso va el cliente y qué ha elegido.
// Es estado de la INTERFAZ (useReducer). Los datos del servidor (catálogo, horarios) viven en TanStack Query.

export type Step = "barber" | "service" | "time" | "review" | "done";

export const STEP_NUMBER: Record<Exclude<Step, "done">, number> = { barber: 1, service: 2, time: 3, review: 4 };
export const TOTAL_STEPS = 4;

export interface WizardState {
  step: Step;
  barberId?: string;
  serviceId?: string;
  date?: string; // YYYY-MM-DD
  start?: string; // 2026-12-15T10:00:00-05:00
  /** Aviso para mostrar en el paso actual (ej. "esa hora se acaba de ocupar"). */
  notice?: string;
}

export type WizardAction =
  | { type: "chooseBarber"; barberId: string }
  | { type: "chooseService"; serviceId: string }
  | { type: "chooseDate"; date: string }
  | { type: "chooseTime"; start: string }
  | { type: "goTo"; step: Step }
  | { type: "slotTaken" }
  | { type: "booked" };

export const initialWizard: WizardState = { step: "barber" };

/** ¿Se puede mostrar ese paso con lo elegido hasta ahora? (evita pasos vacíos al usar atrás/adelante del navegador) */
export function canShow(state: WizardState, step: Step): boolean {
  switch (step) {
    case "barber":
      return true;
    case "service":
      return !!state.barberId;
    case "time":
      return !!state.barberId && !!state.serviceId;
    case "review":
      return !!state.barberId && !!state.serviceId && !!state.start;
    case "done":
      return state.step === "done";
  }
}

export function wizardReducer(state: WizardState, action: WizardAction): WizardState {
  switch (action.type) {
    case "chooseBarber":
      // Otro barbero trabaja otros días y tiene otros horarios: se borra lo elegido después.
      return state.barberId === action.barberId
        ? { ...state, step: "service" }
        : { step: "service", barberId: action.barberId, serviceId: state.serviceId };
    case "chooseService":
      // Otra duración cambia los horarios libres: se borra la hora, se conserva el día.
      return { ...state, step: "time", serviceId: action.serviceId, start: state.serviceId === action.serviceId ? state.start : undefined };
    case "chooseDate":
      return { ...state, date: action.date, start: undefined, notice: undefined };
    case "chooseTime":
      return { ...state, step: "review", start: action.start, notice: undefined };
    case "slotTaken":
      // 409 al confirmar: otra persona tomó la hora. Se vuelve al paso 3 sin hora y con aviso.
      return { ...state, step: "time", start: undefined, notice: "Esa hora se acaba de ocupar. Elige otra, por favor." };
    case "goTo":
      // Después de reservar no se vuelve atrás (el enlace ya se gastó). Y no se salta a un paso incompleto.
      if (state.step === "done" || !canShow(state, action.step)) return state;
      return { ...state, step: action.step, notice: undefined };
    case "booked":
      return { ...state, step: "done" };
  }
}
