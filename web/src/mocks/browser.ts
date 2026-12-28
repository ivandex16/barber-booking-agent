import { setupWorker } from "msw/browser";
import { agendaHandlers } from "./agenda";
import { clientHandlers } from "./clients";
import { handlers } from "./handlers";
import { mfaHandlers } from "./mfa";

export const worker = setupWorker(...handlers, ...mfaHandlers, ...clientHandlers, ...agendaHandlers);
