import { can } from "./permissions";
import { useNavigate, useParams, useSearch } from "@tanstack/react-router";
import { Cake, ChevronRight, FilePlus, Pencil, Plus, Stamp } from "lucide-react";
import { useState } from "react";
import type { Promotion } from "@contract";
import { errorText } from "./AuthPages";
import { usePromotionResults, usePromotions, useSetPromotionStatus } from "./hooks";
import { personLine, manualResultLine, periods, resultLine, resultsRange, type Period } from "./promotionResults";
import { PageBody, PageHeader, PanelFrame } from "./PanelFrame";
import { templates, type Template } from "./promotionForm";
import { PromotionSheet } from "./PromotionSheet";
import { Badge, Button, Card, Empty, FormError, Segmented, Sheet, Skeleton } from "./ui";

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
            <Empty title="Las promociones están apagadas" action={shop.role === "owner" && (
              <Button onClick={() => void navigate({ to: "/panel/$slug/ajustes", params: { slug } })}>Ir a Ajustes</Button>
            )} />
          )}
        </PageBody>
      )}
    </PanelFrame>
  );
}

const icons = { visits: Stamp, birthday: Cake, blank: FilePlus };

function Templates({ onSelect }: { onSelect: (template: Template) => void }) {
  return (
    <div className="flex w-full max-w-md flex-col gap-2">
      {(Object.keys(templates) as Template[]).map((key) => {
        const Icon = icons[key];
        return (
          <Button key={key} variant="ghost" className="gap-3 text-left" onClick={() => onSelect(key)}>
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

type Status = Promotion["status"];
const groups = { active: "Activas", paused: "Pausadas", off: "Apagadas" };

function PromotionList({ slug, manage, showResults }: { slug: string; manage: boolean; showResults: boolean }) {
  const list = usePromotions(slug);
  const { promo } = useSearch({ from: "/panel/$slug/promociones" });
  const navigate = useNavigate({ from: "/panel/$slug/promociones" });
  const promotions = list.data?.promotions ?? [];
  const linked = promotions.find((p) => p.id === promo);
  const [selectedTab, setSelectedTab] = useState<Status>("active");
  const [selectedSheet, setSheet] = useState<"choose" | Template | Promotion>();
  const tab = linked?.status ?? selectedTab;
  const sheet = selectedSheet ?? (manage ? linked : undefined);
  const setTab = (status: Status) => {
    setSelectedTab(status);
    if (promo) void navigate({ search: {}, replace: true });
  };
  const close = (status = tab) => {
    setSheet(undefined);
    setTab(status);
  };
  const [period, setPeriod] = useState<Period>("current");
  const results = usePromotionResults(slug, resultsRange(period), showResults);
  const manual = showResults && results.isSuccess && manualResultLine(results.data.manual);
  const visible = promotions.filter((p) => p.status === tab);
  const options = (Object.keys(groups) as Status[]).map((id) => ({
    id, label: `${groups[id]} ${promotions.filter((p) => p.status === id).length}`,
  }));

  const periodSelector = showResults && (
    <div className="flex w-full max-w-md flex-col gap-2 max-sm:[&_[role=tab]]:flex-auto max-sm:[&_[role=tab]]:px-1">
      <Segmented label="Periodo de resultados" options={periods} value={period} onChange={setPeriod} />
      {results.error && <FormError message="No se pudieron cargar los resultados de este periodo." />}
    </div>
  );

  return (
    <>
      <PageHeader title="Promociones" actions={manage && (
        <Button onClick={() => setSheet("choose")}><Plus className="size-4" aria-hidden="true" /> Nueva promoción</Button>
      )} />
      {list.isPending ? <Skeleton className="h-44" /> : list.error ? <FormError message={errorText(list.error)} /> :
        promotions.length === 0 ? (
          <>
            {periodSelector}
            <Empty title="Todavía no hay promociones" action={manage && <Templates onSelect={setSheet} />}>
              {manage && "Elige una plantilla o empieza en blanco."}
            </Empty>
          </>
        ) : (
          <>
            <div className="flex w-full max-w-md [&_[role=tablist]]:w-full max-sm:[&_[role=tab]]:px-1.5">
              <Segmented label="Estado de las promociones" options={options} value={tab} onChange={setTab} />
            </div>
            {periodSelector}
            {visible.length === 0 && <Empty title={`No hay promociones ${groups[tab].toLowerCase()}`} />}
            <div className="grid items-start gap-4 md:grid-cols-2">
              {visible.map((p) => (
                <Card key={p.id} className="flex min-w-0 flex-col gap-3 break-words">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h2 className="min-w-0 text-lg font-semibold">{p.name}</h2>
                    {p.kind === "personal" ? <Badge tone="accent">Según el cliente</Badge>
                      : <Badge>{p.walkInWithClientCap === "deny" ? "Con ficha" : "Para todos"}</Badge>}
                  </div>
                  <p>{p.summary}</p>
                  {showResults && !results.error && (results.isPending ? <Skeleton className="h-5" /> : (
                    <p className="text-sm text-muted">{resultLine(results.data.results.find((r) => r.promotionId === p.id))}</p>
                  ))}
                  {manage && <Actions slug={slug} promotion={p} edit={() => setSheet(p)} />}
                </Card>
              ))}
            </div>
          </>
        )}
      {manual && <div className="space-y-1 text-sm">
        <p className="text-muted">{manual}</p>
        {results.data?.manual.byPerson?.map((person, index) => (
          <p key={index} className="[overflow-wrap:anywhere]">{personLine(person)}</p>
        ))}
      </div>}
      {manage && sheet === "choose" && (
        <Sheet wrapTitle title="Nueva promoción" onClose={() => close()}><Templates onSelect={setSheet} /></Sheet>
      )}
      {manage && sheet && sheet !== "choose" && (
        <PromotionSheet slug={slug} initial={sheet} onClose={() => close()} onSaved={(p) => close(p.status)} />
      )}
    </>
  );
}

function Actions({ slug, promotion, edit }: { slug: string; promotion: Promotion; edit: () => void }) {
  const [confirm, setConfirm] = useState(false);
  const change = useSetPromotionStatus(slug);
  const setStatus = (status: Status) => change.mutate({ id: promotion.id, status });
  const active = promotion.status === "active";
  const off = promotion.status === "off";
  return (
    <div className="mt-1 border-t border-border pt-3">
      {confirm ? (
        <>
          <p className="mb-3 text-sm">¿Apagar «{promotion.name}»? Deja de aplicarse y pasa a Apagadas. Puedes reactivarla después.</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="danger" loading={change.isPending} onClick={() => setStatus("off")}>Apagar</Button>
            <Button variant="ghost" disabled={change.isPending} onClick={() => setConfirm(false)}>Cancelar</Button>
          </div>
        </>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" disabled={change.isPending} onClick={edit}>
            <Pencil className="size-4" aria-hidden="true" /> Editar
          </Button>
          <Button variant="ghost" loading={change.isPending} onClick={() => setStatus(active ? "paused" : "active")}>
            {active ? "Pausar" : off ? "Reactivar" : "Activar"}
          </Button>
          {!off && <Button variant="danger" disabled={change.isPending} onClick={() => setConfirm(true)}>Apagar</Button>}
        </div>
      )}
    </div>
  );
}
