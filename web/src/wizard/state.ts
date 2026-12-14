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
}

export type WizardAction =
  | { type: "chooseBarber"; barberId: string }
  | { type: "chooseService"; serviceId: string }
  | { type: "chooseDate"; date: string }
  | { type: "chooseTime"; start: string }
  | { type: "goTo"; step: Step }
  | { type: "booked" };

export const initialWizard: WizardState = { step: "barber" };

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
      return { ...state, date: action.date, start: undefined };
    case "chooseTime":
      return { ...state, step: "review", start: action.start };
    case "goTo":
      return { ...state, step: action.step };
    case "booked":
      return { ...state, step: "done" };
  }
}
