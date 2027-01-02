import { notificationHandlers } from "./notifications";
import { teamHandlers } from "./team";
import { setupWorker } from "msw/browser";
import { agendaHandlers } from "./agenda";
import { clientHandlers } from "./clients";
import { handlers } from "./handlers";
import { mfaHandlers } from "./mfa";
import { serviceHandlers } from "./services";
import { promotionHandlers } from "./promotions";

export const worker = setupWorker(...teamHandlers, ...handlers, ...mfaHandlers, ...notificationHandlers, ...clientHandlers, ...agendaHandlers, ...serviceHandlers, ...promotionHandlers);
