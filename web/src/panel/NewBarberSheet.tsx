// Agregar un barbero: nombre y especialidad. El id lo genera la API (carlos, carlos-2…).
// Si ya hay alguien con el mismo nombre, avisa (sin bloquear): los clientes no sabrían cuál es cuál.

import { useState, type FormEvent } from "react";
import { NewBarberBody, type PanelBarber } from "@contract";
import { errorText } from "./AuthPages";
import { useCreateBarber } from "./hooks";
import { Button, Field, FormError, Sheet } from "./ui";

const same = (a: string, b: string) => a.trim().localeCompare(b.trim(), "es", { sensitivity: "base" }) === 0;

export function NewBarberSheet({
  slug,
  existing,
  onClose,
  onCreated,
}: {
  slug: string;
  existing: PanelBarber[];
  onClose: () => void;
  onCreated: (barber: PanelBarber) => void;
}) {
  const [name, setName] = useState("");
  const [specialty, setSpecialty] = useState("");
  const [error, setError] = useState<string>();
  const create = useCreateBarber(slug);
  const twin = name.trim().length >= 2 ? existing.find((b) => same(b.name, name)) : undefined;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const body = NewBarberBody.safeParse({ name, specialty: specialty.trim() || undefined });
    if (!body.success) return setError("Escribe un nombre de 2 a 60 letras.");
    setError(undefined);
    create.mutate(body.data, { onSuccess: onCreated });
  };

  return (
    <Sheet title="Nuevo barbero" onClose={onClose}>
      <form onSubmit={submit} className="flex flex-col gap-4">
        <Field label="Nombre" value={name} onChange={(e) => setName(e.target.value)} autoFocus maxLength={60} placeholder="Ej. Carlos Pérez" />
        {twin && (
          <p className="rounded-[var(--radius-md)] border border-accent/50 bg-accent-container/50 px-4 py-3 text-sm text-on-accent-container">
            Ya tienes un barbero llamado <strong>{twin.name}</strong>. Agrega apellido o apodo para que tus clientes los distingan.
          </p>
        )}
        <Field label="Especialidad (opcional)" value={specialty} onChange={(e) => setSpecialty(e.target.value)} maxLength={80} placeholder="Ej. Barba y diseños" />
        <p className="text-sm text-muted">Empieza con horario de martes a sábado, 9:00 a. m. a 7:00 p. m. Lo cambias en el siguiente paso.</p>
        <FormError message={error ?? errorText(create.error)} />
        <Button type="submit" loading={create.isPending}>
          Agregar
        </Button>
      </form>
    </Sheet>
  );
}
