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
  /** El cliente tocó "Cambiar" en el resumen: al elegir, vuelve directo al resumen. */
  returnToReview?: boolean;
}

export type WizardAction =
  | { type: "chooseBarber"; barberId: string }
  | { type: "chooseService"; serviceId: string }
  | { type: "chooseDate"; date: string }
  | { type: "chooseTime"; start: string }
  | { type: "goTo"; step: Step }
  | { type: "edit"; step: "barber" | "service" | "time" }
  | { type: "slotTaken" }
  | { type: "booked" };

export const SLOT_TAKEN = "Esa hora se acaba de ocupar. Elige otra, por favor.";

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
    // Al cambiar barbero o servicio NO se borran día ni hora: el cliente no tiene que volver a elegirlos.
    // Si con la nueva combinación la hora ya no está libre, el paso 3 la desmarca y el resumen avisa
    // (los dos lo comprueban con la API). Así nunca se confirma algo inválido sin obligar a repetir.
    case "chooseBarber": {
      const next = { ...state, barberId: action.barberId, returnToReview: false };
      if (state.returnToReview && state.serviceId && state.start) return { ...next, step: "review" };
      return { ...next, step: "service" };
    }
    case "chooseService": {
      const next = { ...state, serviceId: action.serviceId, returnToReview: false };
      if (state.returnToReview && state.start) return { ...next, step: "review" };
      return { ...next, step: "time" };
    }
    case "chooseDate":
      return { ...state, date: action.date, start: undefined, notice: undefined };
    case "chooseTime":
      return { ...state, step: "review", start: action.start, notice: undefined, returnToReview: false };
    case "slotTaken":
      // 409 al confirmar: otra persona tomó la hora. Se vuelve al paso 3 sin hora y con aviso.
      return { ...state, step: "time", start: undefined, notice: SLOT_TAKEN };
    case "goTo":
      // Después de reservar no se vuelve atrás (el enlace ya se gastó). Y no se salta a un paso incompleto.
      if (state.step === "done" || !canShow(state, action.step)) return state;
      return { ...state, step: action.step, notice: undefined, returnToReview: false };
    case "edit":
      // "Cambiar" desde el resumen: ir al paso y, al elegir, volver directo al resumen.
      if (state.step !== "review" || !canShow(state, action.step)) return state;
      return { ...state, step: action.step, notice: undefined, returnToReview: true };
    case "booked":
      return { ...state, step: "done" };
  }
}
