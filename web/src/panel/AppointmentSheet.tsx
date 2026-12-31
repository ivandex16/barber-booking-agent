// Detalle de una cita: datos del cliente (llamar / WhatsApp) y acciones (cobrar, anular, cancelar, "no vino").
// En el celular sube desde abajo; en computador es un panel a la derecha.

import type { PanelShop } from "./PanelFrame";
import { can } from "./permissions";
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { PanelAppointment } from "@contract";
import { clockLabelWithPeriod, longDateLabel, minutesOf } from "../dates";
import { cop, phoneLabel } from "../format";
import { ApiError } from "../api/client";
import { offeredNotice } from "../wizard/offer";
import { canVoid, chargeChoice, discountLine, manualCharge, type ManualForm } from "./charge";
import { useAppointmentPromotions, useCancelAppointment, useCharge, useMe, useNoShow, useResolveReport, useVoidCharge } from "./hooks";
import { estadoVisual, STATUS_LABEL, StatusBadge } from "./status";
import { useMinuteClock } from "./useMinuteClock";
import { Avatar, Button, ChoiceChips, ContactActions, Field, FormError, Segmented, Sheet } from "./ui";

const emptyManual: ManualForm = { kind: "percent", value: "", reason: "" };

export function AppointmentSheet({ slug, appointment: a, shop, onClose }: { slug: string; shop: PanelShop; appointment: PanelAppointment; onClose: () => void }) {
  const cancel = useCancelAppointment(slug);
  const resolve = useResolveReport(slug, a.id);
  const noShow = useNoShow(slug);
  const charge = useCharge(slug, a.id);
  const voidCharge = useVoidCharge(slug);
  const busy = resolve.isPending || charge.isPending || voidCharge.isPending || cancel.isPending || noShow.isPending;
  const [confirm, setConfirm] = useState<"void" | "cancel">();
  const now = useMinuteClock();
  const started = Date.parse(a.start) <= now.getTime();
  const me = useMe();
  const enabled = shop.promotionsEnabled;
  const cap = shop.role === "owner" ? null : shop.discountCapPct ?? 0;
  const canCharge = can(shop, "appointments.charge");
  const canMark = can(shop, "appointments.no_show");
  const canCancel = can(shop, "appointments.cancel");
  const phone = can(shop, "clients.view_phone") ? a.clientPhone : null;
  const suggest = canCharge && (!!enabled || !!a.offered) && started && a.status === "booked" && !a.charge;
  const promotions = useAppointmentPromotions(slug, a.id, suggest);
  const [selected, setSelected] = useState<string | null>();
  const [form, setForm] = useState(emptyManual);
  const canGiveManual = can(shop, "discounts.manual") && enabled && suggest;
  const manual = canGiveManual && selected === "manual" ? manualCharge(a.priceCOP, form, cap) : undefined;
  const offers = suggest && promotions.isSuccess ? promotions.data : [];
  const { offer, label } = chargeChoice(a.priceCOP, offers, selected);
  const checking = suggest && promotions.isFetching;

  function updateForm(change: Partial<ManualForm>) {
    charge.reset();
    setForm({ ...form, ...change });
  }

  function collect() {
    const body = manual ? manual.body : { promotionId: offer?.promotionId ?? null };
    if (!body) return;
    charge.mutate(body, {
      onSuccess: () => { setConfirm(undefined); setSelected(undefined); setForm(emptyManual); },
      onError: (error) => {
        if (error instanceof ApiError && error.code === "DISCOUNTS_OFF") {
          setSelected(null);
          void me.refetch();
        }
        if (error instanceof ApiError && error.code === "PROMOTION_UNAVAILABLE") {
          setSelected(undefined);
          void promotions.refetch();
        }
      },
    });
  }

  const rows: Array<[string, string]> = [
    ["Fecha", longDateLabel(a.start.slice(0, 10))],
    ["Hora", `${clockLabelWithPeriod(minutesOf(a.start))} – ${clockLabelWithPeriod(minutesOf(a.end))}`],
    ["Servicio", a.serviceName],
    a.charge ? ["Hora de cobro", clockLabelWithPeriod(minutesOf(a.charge.chargedAt))] : ["Precio", cop(a.priceCOP)],
  ];
  if (phone) rows.push(["Celular", phoneLabel(phone)]);

  return (
    <Sheet
      title={a.clientName}
      subtitle={
        <span className="flex flex-wrap items-center gap-2">
          <StatusBadge status={estadoVisual(a, now)} />
          <span>Cita {a.id}</span>
          {can(shop, "clients.manage") && a.clientId && (
            <Link to="/panel/$slug/clientes/$clientId" params={{ slug, clientId: a.clientId }} className="font-semibold text-accent hover:underline">
              Ver historial
            </Link>
          )}
        </span>
      }
      onClose={onClose}
    >
      {canMark && a.noShowReport && (
        <div className="grid gap-3 rounded-[var(--radius-md)] border border-accent p-3">
          <strong>{a.noShowReport.reportedBy} avisa que no vino</strong>
          <Button disabled={busy} onClick={() => resolve.mutate("confirmed", { onSuccess: onClose })}>Confirmar No vino</Button>
          <Button variant="ghost" disabled={busy} onClick={() => resolve.mutate("dismissed", { onSuccess: onClose })}>Sí llegó</Button>
        </div>
      )}
      <ContactActions phone={phone} />
      {!a.clientPhone && !a.clientId && (
        <p className="text-sm text-muted">Cliente de paso, sin datos de contacto</p>
      )}

      <div className="flex items-center gap-3 rounded-[var(--radius-md)] border border-border bg-surface-raised p-3">
        <Avatar name={a.barberName} />
        <div>
          <p className="text-xs text-muted">Barbero</p>
          <p className="font-medium">{a.barberName}</p>
        </div>
      </div>

      <dl className="flex flex-col divide-y divide-border rounded-[var(--radius-md)] border border-border">
        {rows.map(([k, v]) => (
          <div key={k} className="flex items-center justify-between gap-4 px-3 py-2.5 text-sm">
            <dt className="text-muted">{k}</dt>
            <dd className="text-right font-medium tabular-nums first-letter:uppercase">{v}</dd>
          </div>
        ))}
      </dl>

      {a.charge && (
        <div className="flex flex-col gap-1 break-words">
          <p className="font-semibold">{STATUS_LABEL.charged} · {cop(a.charge.totalCOP)}</p>
          {a.charge.discountCOP > 0 && (
            <p className="text-sm text-muted">{discountLine(a.charge)}</p>
          )}
          {a.offered && a.charge.usedOfferedPromotion === false && (
            <p className="text-sm text-muted">{offeredNotice(a.offered)}</p>
          )}
        </div>
      )}

      {a.charge && canVoid(shop, a.charge.chargedAt, now) && (
        confirm === "void" ? (
          <div className="flex flex-col gap-2 rounded-[var(--radius-md)] border border-danger/50 p-3">
            <p className="text-sm">¿Anular el cobro? La cita vuelve a quedar sin cobrar.</p>
            <div className="grid grid-cols-2 gap-2">
              <Button variant="ghost" disabled={busy} onClick={() => setConfirm(undefined)}>No</Button>
              <Button variant="danger" loading={voidCharge.isPending} loadingText="Anulando…"
                onClick={() => voidCharge.mutate(a.id, { onSuccess: () => setConfirm(undefined) })}>
                Sí, anular
              </Button>
            </div>
          </div>
        ) : (
          <Button variant="ghost" disabled={busy} onClick={() => setConfirm("void")}>Anular cobro</Button>
        )
      )}

      {a.status === "booked" && !a.charge && (canCharge || canMark || canCancel) && (
        <div className="flex flex-col gap-2">
          {suggest && promotions.isError && (
            <p role="alert" className="text-sm text-muted">No pudimos consultar las promociones. Puedes cobrar sin descuento.</p>
          )}
          {(offers.length > 0 || canGiveManual) && (
            <div className="flex flex-col gap-2">
              <p className="text-sm font-medium">Descuento</p>
              <ChoiceChips label="Descuento" value={[manual ? "manual" : offer?.promotionId ?? ""]}
                options={[
                  ...offers.map((p) => ({ id: p.promotionId, label: `${p.name} · −${cop(p.discountCOP)}`, disabled: busy })),
                  ...(canGiveManual ? [{ id: "manual", label: "Descuento puntual", disabled: busy }] : []),
                  { id: "", label: "Sin descuento", disabled: busy },
                ]}
                onChange={(next) => { if (next.length) { charge.reset(); setSelected(next.at(-1) || null); } }}
              />
              {offer && <p className="text-sm text-muted" aria-live="polite">{offer.reason}</p>}
            </div>
          )}
          {manual && (
            <div className="flex flex-col gap-2">
              <div className="flex items-end gap-3">
                <Segmented label="Tipo de descuento" value={form.kind}
                  options={[{ id: "percent", label: "%", disabled: busy }, { id: "amount", label: "$", disabled: busy }]}
                  onChange={(kind) => updateForm({ kind })} />
                <div className="min-w-0 flex-1">
                  <Field label={form.kind === "percent" ? "Porcentaje" : "Valor en pesos"} required inputMode="numeric"
                    value={form.value} disabled={busy} aria-invalid={!!manual.valueError}
                    onChange={(e) => updateForm({ value: e.target.value })} />
                </div>
              </div>
              {cap !== null && <p className="text-sm text-muted">Tu máximo: {cap} %</p>}
              <FormError message={manual.valueError} />
              <Field label="Motivo" required hint="No escribas datos personales del cliente."
                value={form.reason} disabled={busy} aria-invalid={!!manual.reasonError}
                onChange={(e) => updateForm({ reason: e.target.value })} />
              <FormError message={manual.reasonError} />
            </div>
          )}
          {charge.error instanceof ApiError && ["FORBIDDEN", "DISCOUNT_CAP", "DISCOUNTS_OFF", "INVALID_DISCOUNT"].includes(charge.error.code) && (
            <FormError message={charge.error.message} />
          )}
          {canCharge && <Button variant="primary" disabled={!started || busy || checking || (!!manual && !manual.body)} loading={charge.isPending} loadingText="Cobrando…"
            onClick={collect}>
            {checking ? "Consultando promociones…" : manual?.label ?? label}
          </Button>}
          {canMark && !a.noShowReport && <Button
            variant="ghost"
            disabled={!started || busy}
            loading={noShow.isPending}
            onClick={() => noShow.mutate(a.id, { onSuccess: onClose })}
            title={started ? undefined : "Se puede marcar cuando llegue la hora de la cita"}
          >
            No vino
          </Button>}
          {canCancel && (confirm === "cancel" ? (
            <div className="flex flex-col gap-2 rounded-[var(--radius-md)] border border-danger/50 p-3">
              <p className="text-sm">¿Cancelar la cita de {a.clientName}? La hora queda libre para otro cliente.</p>
              <div className="grid grid-cols-2 gap-2">
                <Button variant="ghost" disabled={busy} onClick={() => setConfirm(undefined)}>
                  No
                </Button>
                <Button variant="danger" disabled={busy} loading={cancel.isPending} loadingText="Cancelando…" onClick={() => cancel.mutate(a.id, { onSuccess: onClose })}>
                  Sí, cancelar
                </Button>
              </div>
            </div>
          ) : (
            <Button variant="danger" disabled={busy} onClick={() => setConfirm("cancel")}>
              Cancelar cita
            </Button>
          ))}
          {!started && canMark && canCharge && <p className="text-xs text-muted">«Cobrar» y «No vino» se activan cuando llega la hora de la cita.</p>}
        </div>
      )}
    </Sheet>
  );
}
