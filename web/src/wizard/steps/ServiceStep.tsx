// Paso 2: elige tu servicio. Lista con precio y duración; el elegido se resalta y se expande con su foto.
// El botón muestra el total ("Continuar · $25.000") y está deshabilitado hasta elegir.

import { Scissors } from "lucide-react";
import { useState } from "react";
import type { CatalogBarber, CatalogService } from "@contract";
import { ChosenCard } from "../../components/ChosenCard";
import { PrimaryButton } from "../../components/PrimaryButton";
import { StepLayout } from "../../components/StepLayout";
import { cop, duration } from "../../format";

export function ServiceStep({
  barber,
  services,
  initialServiceId,
  editing = false,
  onChoose,
  onChangeBarber,
}: {
  barber: CatalogBarber;
  services: CatalogService[];
  initialServiceId?: string;
  /** Vino de "Cambiar" en el resumen: el botón vuelve al resumen. */
  editing?: boolean;
  onChoose: (serviceId: string) => void;
  onChangeBarber: () => void;
}) {
  const [selectedId, setSelectedId] = useState(initialServiceId);
  const selected = services.find((s) => s.id === selectedId);

  return (
    <StepLayout
      step={2}
      footer={
        <PrimaryButton disabled={!selected} onClick={() => selected && onChoose(selected.id)}>
          {selected ? `${editing ? "Guardar cambio" : "Continuar"} · ${cop(selected.priceCOP)}` : "Elige un servicio"}
        </PrimaryButton>
      }
    >
      <ChosenCard label="Tu barbero" title={barber.name} imageUrl={barber.photoUrl} actions={[{ label: "Cambiar", onClick: onChangeBarber }]} />
      <h1 className="font-heading text-2xl leading-[0.95] uppercase">Elige tu servicio</h1>

      <div role="radiogroup" aria-label="Servicios" className="flex flex-col gap-2">
        {services.map((s) => (
          <ServiceRow key={s.id} service={s} selected={s.id === selectedId} onSelect={() => setSelectedId(s.id)} />
        ))}
      </div>
    </StepLayout>
  );
}

function ServiceRow({ service, selected, onSelect }: { service: CatalogService; selected: boolean; onSelect: () => void }) {
  const [imageFailed, setImageFailed] = useState(false);
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      onClick={onSelect}
      className={`grid grid-cols-[20px_1fr_auto] items-center gap-x-3 gap-y-0.5 rounded-[var(--radius-md)] border px-4 py-3 text-left transition-colors duration-150 focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-text ${
        selected ? "border-accent bg-accent-soft" : "border-border bg-surface hover:bg-surface-raised"
      }`}
    >
      <span
        aria-hidden="true"
        className={`row-span-2 size-[18px] rounded-full border-2 border-accent ${selected ? "bg-[radial-gradient(var(--accent)_0_40%,transparent_45%)]" : ""}`}
      />
      <span className="font-heading text-lg uppercase">{service.name}</span>
      <span className="font-bold text-accent">{cop(service.priceCOP)}</span>
      <span className="text-sm text-muted">{service.description}</span>
      <span className="text-right text-sm whitespace-nowrap text-muted">{duration(service.durationMin)}</span>

      {/* Se expande solo el elegido. grid-rows 0fr → 1fr anima la altura sin medirla con JS. */}
      <span className={`col-span-3 grid transition-[grid-template-rows] duration-300 ${selected ? "grid-rows-[1fr]" : "grid-rows-[0fr]"}`}>
        <span className="overflow-hidden">
          <span className="mt-3 flex h-24 items-center justify-center overflow-hidden rounded-[var(--radius-sm)] bg-surface text-muted">
            {service.imageUrl && !imageFailed ? (
              <img src={service.imageUrl} alt="" className="size-full object-cover" onError={() => setImageFailed(true)} loading="lazy" />
            ) : (
              <Scissors aria-hidden="true" className="size-8" />
            )}
          </span>
        </span>
      </span>
    </button>
  );
}
