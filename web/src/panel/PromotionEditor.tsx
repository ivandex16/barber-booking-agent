import { Link, Navigate, useNavigate, useParams, useRouter, useSearch } from "@tanstack/react-router";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import { useLayoutEffect, useRef, useState, type FormEvent } from "react";
import type { Promotion } from "@contract";
import { errorText } from "./AuthPages";
import { useBarbers, usePromotions, useSavePromotion, useServices } from "./hooks";
import { PanelFrame } from "./PanelFrame";
import { can } from "./permissions";
import { fromBody, newForm, patchForm, validateForm, type PromotionForm, type Template } from "./promotionForm";
import { firstStepWithErrors, stepErrors, type Step } from "./promotionSteps";
import { ConditionStep, LimitsStep, Preview, RewardStep } from "./PromotionFields";
import { Button, FormError, Skeleton } from "./ui";

const list = "/panel/$slug/promociones";
const create = "/panel/$slug/promociones/nueva";
const edit = "/panel/$slug/promociones/$promotionId/editar";
const titles = { 1: "¿Cuándo aplica?", 2: "¿Qué gana el cliente?", 3: "Límites" };

type Route = { slug: string; step: Step; go: (step: Step) => void };

export function NewPromotionPage() {
  const { slug } = useParams({ from: create });
  const { plantilla, paso } = useSearch({ from: create });
  const navigate = useNavigate({ from: create });
  return <EditorFrame slug={slug} template={plantilla} step={paso}
    go={(paso) => void navigate({ search: { plantilla, paso } })} />;
}

export function EditPromotionPage() {
  const { slug, promotionId } = useParams({ from: edit });
  const { paso } = useSearch({ from: edit });
  const navigate = useNavigate({ from: edit });
  return <EditorFrame slug={slug} id={promotionId} step={paso}
    go={(paso) => void navigate({ search: { paso } })} />;
}

function EditorFrame({ id, template, ...route }: Route & { id?: string; template?: Template }) {
  const { slug } = route;
  return (
    <PanelFrame slug={slug} section="promociones" focus>
      {({ shop }) => !shop.promotionsEnabled || !can(shop, "promotions.manage")
        ? <Navigate to={list} params={{ slug }} replace />
        : id ? <Existing key={slug + id} {...route} id={id} />
          : <Editor key={slug + template} {...route} initial={template ?? "blank"} />}
    </PanelFrame>
  );
}

function Unavailable({ slug, error }: { slug: string; error?: unknown }) {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-4 lg:p-8">
      {error ? <FormError message={errorText(error)} /> : <h1>No encontramos esa promoción</h1>}
      <Link to={list} params={{ slug }} className="text-accent">Volver a promociones</Link>
    </main>
  );
}

function Existing({ id, ...route }: Route & { id: string }) {
  const promotions = usePromotions(route.slug);
  if (promotions.isPending) return <Skeleton className="m-4 h-80" />;
  const original = promotions.data?.promotions.find((p) => p.id === id);
  if (!original) return <Unavailable slug={route.slug} error={promotions.error} />;
  return <Editor {...route} initial={original} />;
}

function Progress({ step }: { step: Step }) {
  return (
    <div className="flex gap-1.5 lg:gap-2" aria-hidden="true">
      {[1, 2, 3].map((n) => <span key={n} className={`h-1.5 w-6 rounded-full lg:h-2 lg:w-8 ${n <= step ? "bg-text" : "bg-border"}`} />)}
    </div>
  );
}

function Editor({ slug, initial, step, go }: Route & { initial: Promotion | Template }) {
  const services = useServices(slug);
  const barbers = useBarbers(slug);
  const original = typeof initial === "string" ? undefined : initial;
  const save = useSavePromotion(slug, original?.id);
  const [form, setForm] = useState(() => typeof initial === "string" ? newForm(initial) : fromBody(initial));
  const [attempt, setAttempt] = useState<{ step: Step }>();
  const element = useRef<HTMLFormElement>(null);
  const router = useRouter();
  const navigate = useNavigate();
  const index = router.history.location.state.__TSR_index;
  const start = useRef(index);
  const visited = useRef(new Map<number, Step>());
  const result = validateForm(form);
  const errors = attempt?.step === step ? stepErrors(result.errors, step) : {};
  const ready = !!services.data && !!barbers.data;

  useLayoutEffect(() => {
    if (!ready) return;
    visited.current.set(index, step);
    window.scrollTo(0, 0);
    element.current?.querySelector("h1")?.focus({ preventScroll: true });
  }, [step, ready, index]);

  useLayoutEffect(() => {
    if (attempt?.step === step || save.error) {
      element.current?.querySelector('[role="alert"]')?.scrollIntoView({ block: "center" });
    }
  }, [attempt, step, save.error]);

  const leave = () => void navigate({ to: list, params: { slug }, replace: true });
  function finish() {
    // Reemplazar solo el último paso dejaría los anteriores en el historial.
    const count = router.history.location.state.__TSR_index - start.current;
    if (count <= 0) return leave();
    const unsubscribe = router.subscribe("onResolved", () => {
      unsubscribe();
      leave();
    });
    router.history.go(-count);
  }

  function back() {
    if (step === 1) return leave();
    setAttempt(undefined);
    if (visited.current.get(index - 1) === step - 1) router.history.back();
    else go(step === 3 ? 2 : 1);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (save.isPending) return;
    const invalid = firstStepWithErrors(step === 3 ? result.errors : stepErrors(result.errors, step));
    if (invalid) {
      setAttempt({ step: invalid });
      if (invalid !== step) go(invalid);
    } else if (step !== 3) {
      setAttempt(undefined);
      go(step === 1 ? 2 : 3);
    } else if (result.body) {
      save.mutate(result.body, { onSuccess: finish });
    }
  }

  const error = services.error ?? barbers.error;
  if (error) return <Unavailable slug={slug} error={error} />;
  if (!services.data || !barbers.data) return <Skeleton className="m-4 h-80" />;
  const fields = {
    form, errors, original, services: services.data, barbers: barbers.data,
    patch: (change: Partial<PromotionForm>) => setForm(patchForm(form, change)),
  };
  const label = `Paso ${step} de 3`;
  return (
    <form ref={element} noValidate onSubmit={submit}>
      <header className="sticky top-0 z-30 flex h-14 items-center justify-between border-b border-border bg-surface px-4 lg:hidden">
        <button type="button" onClick={back} disabled={save.isPending} className="flex h-11 items-center gap-3 text-sm font-medium">
          <ArrowLeft className="size-5" /> {label}
        </button>
        <Progress step={step} />
      </header>
      <main className="mx-auto flex w-full max-w-3xl flex-col gap-4 px-4 pt-5 pb-28 lg:box-content lg:w-auto lg:gap-6 lg:p-8">
        <button type="button" disabled={save.isPending} onClick={back}
          className="hidden cursor-pointer items-center gap-2 self-start lg:-mb-3 text-sm text-muted hover:text-text lg:flex">
          <ArrowLeft className="size-4" /> {step === 1 ? "Volver a promociones" : `Volver al paso ${step - 1}`}
        </button>
        <div className="flex items-center justify-between">
          <div>
            <p className="mb-1 hidden text-sm text-muted lg:block">
              {original ? "Editar" : "Nueva"} promoción · {label}{step === 3 && " (todo opcional)"}
            </p>
            <h1 tabIndex={-1} className="font-heading text-(length:--text-step) leading-9 uppercase outline-none lg:text-(length:--text-2xl) lg:leading-11">
              {titles[step]}
            </h1>
            {step !== 2 && <p className="mt-1 text-sm text-muted lg:hidden">{step === 1
              ? "Elige la condición para activar el beneficio." : "Todo en este paso es opcional."}</p>}
          </div>
          <div className="hidden lg:block"><Progress step={step} /></div>
        </div>
        {step === 1 && <ConditionStep {...fields} />}
        {step === 2 && <RewardStep {...fields} />}
        {step === 3 && <LimitsStep {...fields} />}
        {step !== 1 && <Preview body={result.body} services={services.data} />}
        <FormError message={errorText(save.error)} />
        <footer className="fixed inset-x-0 bottom-0 z-30 flex justify-between border-t border-border bg-surface p-4 lg:static lg:bg-transparent lg:p-0 lg:pt-5">
          <Button variant="ghost" className="max-lg:hidden!" disabled={save.isPending} onClick={back}>
            {step === 1 ? "Cancelar" : <><ArrowLeft className="size-4" /> Atrás</>}
          </Button>
          <Button type="submit" loading={save.isPending} loadingText="Guardando…" className="max-lg:h-12 max-lg:w-full">
            {step === 3 ? <><Check className="size-5" /> Guardar promoción</> : <>Continuar <ArrowRight className="size-5" /></>}
          </Button>
        </footer>
      </main>
    </form>
  );
}
