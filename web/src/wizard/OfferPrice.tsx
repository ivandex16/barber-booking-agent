import type { AppointmentResponse } from "@contract";
import { cop } from "../format";
import { offerLabel } from "./offer";

export function OfferPrice({ offer }: { offer: NonNullable<AppointmentResponse["offer"]> }) {
  return (
    <span className="text-sm [overflow-wrap:anywhere]">
      <strong className="font-semibold text-text">{offerLabel(offer)}</strong>{" "}
      <s className="font-normal whitespace-nowrap text-muted">
        <span className="sr-only">Antes </span>{cop(offer.totalCOP + offer.discountCOP)}
      </s>
    </span>
  );
}
