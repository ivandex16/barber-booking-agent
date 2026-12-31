import { can } from "./permissions";
import { useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { ArrowRight, Award, Calendar, CalendarClock, ChevronDown, ChevronRight, Clock, Gift, HeartHandshake, Pencil, Plus, Power, Sparkles, Tag, Trash2, UserPlus } from "lucide-react";
import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import type { Promotion } from "@contract";
import { errorText } from "./AuthPages";
import { useDeletePromotion, usePromotionResults, usePromotions, useSetPromotionStatus, useServices } from "./hooks";
import { manualResultLine, periodTotal, personLine, periods, periodText, resultLines, resultsRange, type Period } from "./promotionResults";
import { PageBody, PageHeader, PanelFrame } from "./PanelFrame";
import { promotionPhrase } from "./promotionCard";
import { templates, type Template } from "./promotionForm";
import { Badge, Button, Fab, Card, Empty, FormError, Menu, Select, Sheet, Skeleton, Toggle } from "./ui";

export function PromotionsPage() {
  const { slug } = useParams({ from: "/panel/$slug/promociones" });
  const navigate = useNavigate();
  return (
    <PanelFrame slug={slug} section="promociones">
      {({ shop }) => (
        <PageBody compact>
          {shop.promotionsEnabled ? (
            <PromotionList key={slug} slug={slug} manage={can(shop, "promotions.manage")} showResults={can(shop, "promotions.results")} />
          ) : (
            <>
              <PageHeader title="Promociones" />
              <Empty title="Las promociones están apagadas" action={shop.role === "owner" && (
                <Button onClick={() => void navigate({ to: "/panel/$slug/ajustes", params: { slug } })}>Ir a Ajustes</Button>
              )} />
            </>
          )}
        </PageBody>
      )}
    </PanelFrame>
  );
}

const icons = {
  visits: Award, birthday: Gift, first_visit: UserPlus, win_back: HeartHandshake,
  slow_hours: Clock, blank: Plus, advance: CalendarClock, always: Tag,
};

function Templates({ onSelect, grid = false }: { onSelect: (template: Template) => void; grid?: boolean }) {
  return (
    <div className={`grid grid-cols-1 gap-3 ${grid ? "md:grid-cols-2 md:gap-4 lg:grid-cols-3" : ""}`}>
      {(Object.keys(templates) as Template[]).map((key) => {
        const Icon = icons[key];
        const { label, hint } = templates[key];
        const blank = key === "blank";
        return (
          <Button key={key} variant="ghost" onClick={() => onSelect(key)}
            aria-label={blank ? "Crear desde cero" : `Usar plantilla ${label}`}
            className={`gap-3! bg-surface! p-4! text-left hover:bg-surface-raised! ${blank ? "border-dashed" : ""}
              ${grid ? "md:flex-col md:items-start! md:gap-4! md:p-5!" : ""}`}>
            <span className="grid size-10 shrink-0 place-items-center rounded-[var(--radius-md)] border border-border bg-surface-raised">
              <Icon className="size-5" aria-hidden="true" />
            </span>
            <span className="flex-1">
              <span className={`block text-base font-semibold ${grid ? "md:text-lg md:leading-6" : ""}`}>{label}</span>
              <span className={`block text-sm text-muted ${grid ? "md:mt-1" : ""}`}>{hint}</span>
            </span>
            <ChevronRight className={`size-4 shrink-0 text-muted ${grid ? "md:hidden" : ""}`} aria-hidden="true" />
            {grid && <span className="hidden items-center gap-1.5 text-xs font-medium md:inline-flex">
              {blank ? "Crear desde cero" : "Usar plantilla"} <ArrowRight className="size-4" aria-hidden="true" />
            </span>}
          </Button>
        );
      })}
    </div>
  );
}

function ResultSummary({ uses, discount }: ReturnType<typeof periodTotal>) {
  return (
    <div aria-live="polite" className="text-right text-sm font-semibold tabular-nums">
      <p className="lg:hidden">{uses} {uses === 1 ? "uso" : "usos"} · {discount}</p>
      <div className="hidden items-center gap-6 lg:flex">
        <p><span className="mr-2 font-normal text-muted">Usos:</span><span className="text-lg">{uses}</span></p>
        <span className="h-5 w-px bg-border" />
        <p><span className="mr-2 font-normal text-muted">Total descontado:</span><span className="text-lg">{discount}</span></p>
      </div>
    </div>
  );
}

function Usage({ title, discount, details }: ReturnType<typeof resultLines>) {
  return (
    <div className="text-sm text-muted tabular-nums lg:text-right">
      <p className="lg:text-base lg:font-semibold lg:text-text">{title}</p>
      {discount && <p className="text-xs text-pretty">
        <span className="lg:block lg:text-sm">{discount}</span><span className="lg:hidden"> · </span>{details}
      </p>}
    </div>
  );
}

const labels = { active: "Activa", paused: "Pausada", off: "Apagada" };
const empty: Promotion[] = [];

// La API reordena por estado en cada consulta. Conservamos los puestos hasta salir de la página.
// Las apagadas permanecen en su puesto anterior solo mientras se desvanecen.
function usePromotionRows(promotions: Promotion[]) {
  const [rows, setRows] = useState<Promotion[]>([]);
  useLayoutEffect(() => {
    setRows((previous) => {
      const current = new Map(promotions.map((p) => [p.id, p]));
      const kept = previous.flatMap((row) => {
        const item = current.get(row.id);
        current.delete(row.id);
        if (!item) return [];
        return item.status === "off" ? row : item;
      });
      const added = [...current.values()].filter((p) => p.status !== "off");
      return [...added.filter((p) => p.status === "active"), ...kept, ...added.filter((p) => p.status === "paused")];
    });
  }, [promotions]);

  const off = promotions.filter((p) => p.status === "off");
  const leaving = new Set(off.map((p) => p.id));
  const archived = off.filter((p) => !rows.some((row) => row.id === p.id));
  function finish(id: string) {
    setRows((previous) => previous.filter((row) => row.id !== id));
  }
  return { rows, archived, leaving, finish };
}

function PromotionList({ slug, manage, showResults }: { slug: string; manage: boolean; showResults: boolean }) {
  const list = usePromotions(slug);
  const { promo } = useSearch({ from: "/panel/$slug/promociones" });
  const navigate = useNavigate({ from: "/panel/$slug/promociones" });
  const promotions = list.data?.promotions ?? empty;
  const isEmpty = list.isSuccess && promotions.length === 0;
  const services = useServices(slug);
  const names = Object.fromEntries((services.data ?? []).map(({ id, name }) => [id, name]));
  const linked = promotions.find((p) => p.id === promo);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (linked?.status === "off") setExpanded(true);
  }, [linked?.id, linked?.status]);
  const { rows, archived, leaving, finish } = usePromotionRows(promotions);
  const [choosing, setChoosing] = useState(false);
  const create = (plantilla: Template) => void navigate({
    to: "/panel/$slug/promociones/nueva", params: { slug }, search: { plantilla, paso: 1 },
  });
  const [highlight, setHighlight] = useState<string>();
  useEffect(() => {
    if (!promo || !list.isSuccess || (linked?.status === "off" && !expanded)) return;
    if (linked && !document.getElementById(`promotion-${promo}`)) return;
    setHighlight(linked?.id);
    void navigate({ search: {}, replace: true, resetScroll: false });
  }, [promo, list.isSuccess, linked, expanded, rows, navigate]);

  useEffect(() => {
    if (!highlight) return;
    const target = document.getElementById(`promotion-${highlight}`);
    // Espera a que termine de abrirse el grupo de apagadas.
    const scroll = window.setTimeout(() => target?.scrollIntoView({ block: "center" }),
      target?.closest(".promotion-group") ? 240 : 0);
    const clear = window.setTimeout(() => setHighlight(undefined), 2200);
    return () => { clearTimeout(scroll); clearTimeout(clear); };
  }, [highlight]);

  const [period, setPeriod] = useState<Period>("current");
  const results = usePromotionResults(slug, resultsRange(period), showResults);
  const manual = showResults && results.isSuccess && manualResultLine(results.data.manual);

  function card(p: Promotion) {
    const exiting = p.status !== "off" && leaving.has(p.id);
    return (
      <div key={p.id} id={`promotion-${p.id}`} inert={exiting} data-highlight={highlight === p.id || undefined} className={exiting ? "promotion-leave" : "promotion-enter"}
        onAnimationEnd={(event) => {
          if (exiting && event.target === event.currentTarget) finish(p.id);
        }}>
        <PromotionCard slug={slug} promotion={p} phrase={promotionPhrase(p, names)} edit={manage ? () => void navigate({
          to: "/panel/$slug/promociones/$promotionId/editar", params: { slug, promotionId: p.id }, search: { paso: 1 },
        }) : undefined}>
          {showResults && !results.error && (results.isPending ? <Skeleton className="h-5" /> : (
            <Usage {...resultLines(period, results.data.results.find((r) => r.promotionId === p.id))} />
          ))}
        </PromotionCard>
      </div>
    );
  }

  return (
    <>
      <PageHeader title="Promociones"
        description={isEmpty && manage ? "Atrae más reservas con reglas automáticas para tus clientes."
          : "Descuentos automáticos en WhatsApp, web y recepción."}
        actions={manage && (
          <Button className="max-lg:hidden! lg:inline-flex" onClick={() => setChoosing(true)}><Plus className="size-4" aria-hidden="true" /> Nueva promoción</Button>
        )} />
      {showResults && (!isEmpty || manual || period !== "current") && (
        <Card className="flex items-center justify-between gap-2 rounded-[var(--radius-md)]! p-3.5! lg:gap-4 lg:px-5!">
          <div className="flex shrink-0 items-center gap-3">
            <Calendar className="hidden size-4 text-muted lg:block" aria-hidden="true" />
            <Select label="Periodo" hideLabel className="min-h-10! px-2! py-2! lg:px-3!" value={period}
              onChange={(event) => setPeriod(event.target.value as Period)}>
              {periods.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
            </Select>
          </div>
          {results.error ? <FormError message="No se pudieron cargar los resultados de este periodo." />
            : results.isPending ? <Skeleton className="h-6 w-48" />
            : <ResultSummary {...periodTotal(results.data.results)} />}
        </Card>
      )}
      {list.isPending ? <Skeleton className="h-44" /> : list.error ? <FormError message={errorText(list.error)} /> :
        isEmpty ? (
          <>
            <Card className="flex items-center gap-4 rounded-[var(--radius-md)]! p-4! lg:rounded-[var(--radius-lg)]! lg:p-6!">
              <div className="hidden size-12 shrink-0 place-items-center rounded-[var(--radius-md)] border border-border bg-surface-raised lg:grid">
                <Sparkles className="size-6" aria-hidden="true" />
              </div>
              <div>
                <h2 className="font-semibold lg:text-lg">Aún no tienes promociones</h2>
                <p className="mt-1 text-sm text-muted">{manage ? "Elige una plantilla lista para usar o crea una desde cero."
                  : "Cuando haya promociones, podrás consultarlas aquí."}</p>
              </div>
            </Card>
            {manage && <Templates grid onSelect={create} />}
          </>
        ) : (
          <>
            {rows.length > 0 && <div className="flex flex-col gap-3 lg:gap-4">{rows.map(card)}</div>}
            {archived.length > 0 && (
              <div>
                <Button variant="quiet" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                  <ChevronDown aria-hidden="true" className={`size-4 transition-transform ${expanded ? "rotate-180" : ""}`} />
                  Apagadas ({archived.length})
                </Button>
                <div className="promotion-group" inert={!expanded}>
                  <div><div className="flex flex-col gap-3 pt-3 lg:gap-4">{archived.map(card)}</div></div>
                </div>
              </div>
            )}
          </>
        )}
      {manual && <Card className="rounded-[var(--radius-md)]! p-4! lg:p-5!">
        <div className="flex items-start justify-between gap-3 border-b border-border pb-3 lg:items-center">
          <div>
            <h2 className="font-semibold lg:text-lg">Descuentos puntuales</h2>
            <p className="text-sm text-muted first-letter:uppercase">{periodText[period]} en caja</p>
          </div>
          <div className="shrink-0 text-right tabular-nums">
            <p className="font-semibold lg:text-lg">{manual.discount}</p>
            <p className="text-sm text-muted">{manual.count}</p>
          </div>
        </div>
        <div className="divide-y divide-border">
          {results.data?.manual.byPerson?.map((person, index) => (
            <p key={index} className="py-2 text-sm [overflow-wrap:anywhere] lg:py-2.5">{personLine(person)}</p>
          ))}
        </div>
      </Card>}
      {manage && <Fab label="Nueva promoción" onClick={() => setChoosing(true)} />}
      {manage && choosing && (
        <Sheet wrapTitle title="Nueva promoción" onClose={() => setChoosing(false)}><Templates onSelect={create} /></Sheet>
      )}
    </>
  );
}

function PromotionCard({ slug, promotion: p, phrase, edit, children }: {
  slug: string; promotion: Promotion; phrase: string; edit?: () => void; children: ReactNode;
}) {
  const [confirm, setConfirm] = useState<"off" | "delete">();
  const remove = useDeletePromotion(slug);
  const deleting = confirm === "delete";
  const change = useSetPromotionStatus(slug);
  const setStatus = (status: Promotion["status"]) => change.mutate({ id: p.id, status });
  const active = p.status === "active";
  const off = p.status === "off";
  const Icon = p.conditionKind === "always" && (p.weekdays || p.startMin !== null) ? icons.slow_hours : icons[p.conditionKind];
  return (
    <Card className="rounded-[var(--radius-md)]! p-4! [overflow-wrap:anywhere] motion-safe:transition-colors lg:p-5! [[data-highlight]>&]:border-accent!">
      <div className="grid grid-cols-[minmax(0,1fr)_auto] items-start gap-x-2 gap-y-3 lg:flex lg:items-center lg:gap-6">
        <div className="flex min-w-0 flex-1 items-start gap-4">
          <div className={`hidden size-11 shrink-0 place-items-center rounded-[var(--radius-md)] border border-border bg-surface-raised lg:grid ${active ? "text-text" : "text-muted"}`}>
            <Icon className="size-5" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 lg:gap-3">
              <h2 className={`font-semibold lg:text-lg lg:leading-6 ${off ? "text-muted" : ""}`}>{p.name}</h2>
              <span className="promotion-status w-20 shrink-0"><Badge tone={active ? "success" : "neutral"}>{labels[p.status]}</Badge></span>
            </div>
            <p className="mt-1 text-sm text-balance text-muted">{phrase}</p>
          </div>
        </div>
        {(children || (edit && !confirm)) && (
          <div className="col-span-2 row-start-2 flex items-center justify-between gap-3 border-t border-border pt-3 lg:max-w-[45%] lg:gap-6 lg:border-0 lg:pt-0">
            {children}
            {edit && !confirm && (off ? (
              <Button variant="ghost" aria-label={`Reactivar ${p.name}`} loading={change.isPending} onClick={() => setStatus("active")}>Reactivar</Button>
            ) : (
              <Toggle checked={active} label={`Promoción ${p.name}`} disabled={change.isPending}
                onChange={(checked) => setStatus(checked ? "active" : "paused")} />
            ))}
          </div>
        )}
        {edit && !confirm && (
          <Menu label={`Acciones de ${p.name}`} disabled={change.isPending} items={[
            { label: "Editar", icon: <Pencil className="size-4" aria-hidden="true" />, onSelect: edit },
            ...(off ? [] : [{ label: "Apagar", icon: <Power className="size-4" aria-hidden="true" />, danger: true, onSelect: () => setConfirm("off") }]),
            ...(p.used ? [] : [{ label: "Eliminar", icon: <Trash2 className="size-4" aria-hidden="true" />, danger: true, onSelect: () => setConfirm("delete") }]),
          ]} />
        )}
      </div>
      {edit && confirm && (
        <div className="mt-3 border-t border-border pt-3">
          {deleting ? (
            <p className="mb-3 text-sm">¿Eliminar «{p.name}»? Se borra para siempre y no se puede deshacer.</p>
          ) : (
            <>
              <p className="mb-3 text-sm">¿Apagar «{p.name}»? Deja de aplicarse y pasa a Apagadas. Puedes reactivarla después.</p>
              {p.used && <p className="mb-3 text-sm">No se puede eliminar porque ya se usó; sus usos siguen en los resultados.</p>}
            </>
          )}
          <div className="flex flex-wrap gap-2">
            {deleting ? (
              <Button variant="danger" aria-label={`Eliminar ${p.name}`} loading={remove.isPending}
                onClick={() => remove.mutate(p.id, { onError: () => setConfirm(undefined) })}>Eliminar</Button>
            ) : (
              <Button variant="danger" aria-label={`Apagar ${p.name}`} loading={change.isPending} onClick={() => setStatus("off")}>Apagar</Button>
            )}
            <Button autoFocus variant="ghost" aria-label={`Cancelar ${deleting ? "eliminación" : "apagado"} de ${p.name}`}
              disabled={change.isPending || remove.isPending} onClick={() => setConfirm(undefined)}>Cancelar</Button>
          </div>
        </div>
      )}
    </Card>
  );
}
