import { can } from "./permissions";
import { useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { Award, ChevronDown, ChevronRight, Clock, Gift, HeartHandshake, Plus, UserPlus } from "lucide-react";
import { useEffect, useLayoutEffect, useState, type ReactNode } from "react";
import type { Promotion } from "@contract";
import { errorText } from "./AuthPages";
import { usePromotionResults, usePromotions, useSetPromotionStatus } from "./hooks";
import { manualResultLine, periodTotal, personLine, periods, resultLine, resultsRange, type Period } from "./promotionResults";
import { PageBody, PageHeader, PanelFrame } from "./PanelFrame";
import { templates, type Template } from "./promotionForm";
import { PromotionSheet } from "./PromotionSheet";
import { Badge, Button, Fab, Card, Empty, FormError, Menu, Select, Sheet, Skeleton, Toggle } from "./ui";

export function PromotionsPage() {
  const { slug } = useParams({ from: "/panel/$slug/promociones" });
  const navigate = useNavigate();
  return (
    <PanelFrame slug={slug} section="promociones">
      {({ shop }) => (
        <PageBody>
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

const icons = { visits: Award, birthday: Gift, first_visit: UserPlus, win_back: HeartHandshake, slow_hours: Clock, blank: Plus };

function Templates({ onSelect }: { onSelect: (template: Template) => void }) {
  return (
    <div className="flex w-full max-w-md flex-col gap-2">
      {(Object.keys(templates) as Template[]).map((key) => {
        const Icon = icons[key];
        return (
          <Button key={key} variant="ghost" className={`gap-3 text-left ${key === "blank" ? "border-dashed" : ""}`} onClick={() => onSelect(key)}>
            <Icon className="size-5 shrink-0 text-accent" aria-hidden="true" />
            <span className="flex-1">
              <span className="block font-semibold">{templates[key].label}</span>
              <span className="text-xs text-muted">{templates[key].hint}</span>
            </span>
            <ChevronRight className="size-4 shrink-0 text-muted" aria-hidden="true" />
          </Button>
        );
      })}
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
  const linked = promotions.find((p) => p.id === promo);
  const [expanded, setExpanded] = useState(false);
  useEffect(() => {
    if (linked?.status === "off") setExpanded(true);
  }, [linked?.id, linked?.status]);
  const { rows, archived, leaving, finish } = usePromotionRows(promotions);
  const [selectedSheet, setSheet] = useState<"choose" | Template | Promotion>();
  const sheet = selectedSheet ?? (manage ? linked : undefined);
  const close = () => {
    setSheet(undefined);
    if (promo) void navigate({ search: {}, replace: true });
  };
  const [period, setPeriod] = useState<Period>("current");
  const results = usePromotionResults(slug, resultsRange(period), showResults);
  const manual = showResults && results.isSuccess && manualResultLine(results.data.manual);

  function card(p: Promotion) {
    const exiting = p.status !== "off" && leaving.has(p.id);
    return (
      <div key={p.id} inert={exiting} className={exiting ? "promotion-leave" : "promotion-enter"}
        onAnimationEnd={(event) => {
          if (exiting && event.target === event.currentTarget) finish(p.id);
        }}>
        <PromotionCard slug={slug} promotion={p} edit={manage ? () => setSheet(p) : undefined}>
          {showResults && !results.error && (results.isPending ? <Skeleton className="h-5" /> : (
            <p className="border-t border-border pt-3 text-sm text-muted">
              {resultLine(results.data.results.find((r) => r.promotionId === p.id))}
            </p>
          ))}
        </PromotionCard>
      </div>
    );
  }

  return (
    <>
      <PageHeader title="Promociones" actions={manage && (
        <Button className="max-lg:hidden! lg:inline-flex" onClick={() => setSheet("choose")}><Plus className="size-4" aria-hidden="true" /> Nueva promoción</Button>
      )} />
      {showResults && (
        <Card className="flex flex-wrap items-center justify-between gap-4">
          <Select label="Periodo de resultados" value={period} onChange={(event) => setPeriod(event.target.value as Period)}>
            {periods.map(({ id, label }) => <option key={id} value={id}>{label}</option>)}
          </Select>
          {results.error ? <FormError message="No se pudieron cargar los resultados de este periodo." />
            : results.isPending ? <Skeleton className="h-6 w-48" />
            : <p className="font-semibold sm:text-lg" aria-live="polite">{periodTotal(results.data.results)}</p>}
        </Card>
      )}
      {list.isPending ? <Skeleton className="h-44" /> : list.error ? <FormError message={errorText(list.error)} /> :
        promotions.length === 0 ? (
          <Card className="flex flex-col items-center gap-3">
            <h2 className="text-lg font-semibold">Aún no tienes promociones</h2>
            {manage && <>
              <p className="text-sm text-muted">Elige una plantilla para empezar en segundos:</p>
              <Templates onSelect={setSheet} />
            </>}
          </Card>
        ) : (
          <>
            {rows.length > 0 && <div className="grid gap-4 md:grid-cols-2">{rows.map(card)}</div>}
            {archived.length > 0 && (
              <div>
                <Button variant="quiet" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                  <ChevronDown aria-hidden="true" className={`size-4 transition-transform ${expanded ? "rotate-180" : ""}`} />
                  Apagadas ({archived.length})
                </Button>
                <div className="promotion-group" inert={!expanded}>
                  <div><div className="grid gap-4 pt-3 md:grid-cols-2">{archived.map(card)}</div></div>
                </div>
              </div>
            )}
          </>
        )}
      {manual && <Card className="space-y-2">
        <h2 className="text-lg font-semibold">Descuentos puntuales</h2>
        <p>{manual}</p>
        {results.data?.manual.byPerson?.map((person, index) => (
          <p key={index} className="text-sm text-muted [overflow-wrap:anywhere]">{personLine(person)}</p>
        ))}
      </Card>}
      {manage && <Fab label="Nueva promoción" onClick={() => setSheet("choose")} />}
      {manage && sheet === "choose" && (
        <Sheet wrapTitle title="Nueva promoción" onClose={close}><Templates onSelect={setSheet} /></Sheet>
      )}
      {manage && sheet && sheet !== "choose" && (
        <PromotionSheet slug={slug} initial={sheet} onClose={close} onSaved={close} />
      )}
    </>
  );
}

function PromotionCard({ slug, promotion: p, edit, children }: {
  slug: string; promotion: Promotion; edit?: () => void; children: ReactNode;
}) {
  const [confirm, setConfirm] = useState(false);
  const change = useSetPromotionStatus(slug);
  const setStatus = (status: Promotion["status"]) => change.mutate({ id: p.id, status });
  const active = p.status === "active";
  const off = p.status === "off";
  return (
    <Card className="flex h-full flex-col gap-3 [overflow-wrap:anywhere]">
      <div className={`flex items-center justify-between gap-2 ${off ? "flex-wrap" : ""}`}>
        <div className="flex min-w-0 flex-col items-start gap-1 sm:flex-row sm:flex-wrap sm:items-center sm:gap-2">
          <h2 className={`text-lg font-semibold ${off ? "text-muted" : ""}`}>{p.name}</h2>
          <span className="promotion-status w-20"><Badge tone={active ? "success" : "neutral"}>{labels[p.status]}</Badge></span>
        </div>
        {edit && !confirm && (
          <div className="ml-auto flex shrink-0 items-center gap-2">
            {off ? (
              <Button variant="ghost" aria-label={`Reactivar ${p.name}`} loading={change.isPending} onClick={() => setStatus("active")}>Reactivar</Button>
            ) : (
              <Toggle checked={active} label={`Promoción ${p.name}`} disabled={change.isPending}
                onChange={(checked) => setStatus(checked ? "active" : "paused")} />
            )}
            <Menu label={`Acciones de ${p.name}`} disabled={change.isPending} items={[
              { label: "Editar", onSelect: edit },
              ...(off ? [] : [{ label: "Apagar", danger: true, onSelect: () => setConfirm(true) }]),
            ]} />
          </div>
        )}
      </div>
      <div className="flex-1">
        <p>{p.summary}</p>
        <p className="mt-1 text-xs text-muted">
          {p.kind === "personal" ? "Según el cliente" : p.walkInWithClientCap === "deny" ? "Con ficha" : "Para todos"}
        </p>
      </div>
      {children}
      {edit && confirm && !off && (
        <div className="border-t border-border pt-3">
          <p className="mb-3 text-sm">¿Apagar «{p.name}»? Deja de aplicarse y pasa a Apagadas. Puedes reactivarla después.</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="danger" aria-label={`Apagar ${p.name}`} loading={change.isPending} onClick={() => setStatus("off")}>Apagar</Button>
            <Button autoFocus variant="ghost" aria-label={`Cancelar apagado de ${p.name}`} disabled={change.isPending} onClick={() => setConfirm(false)}>Cancelar</Button>
          </div>
        </div>
      )}
    </Card>
  );
}
