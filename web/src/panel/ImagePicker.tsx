// Subir, cambiar o quitar una imagen (foto de barbero, imagen de servicio, logo). Fase 5c.
// Muestra la foto nueva al instante, con "Subiendo…" encima, mientras viaja a la API.
// Los avisos de listo / error salen de useImage (toasts); los errores de lectura, aquí mismo.

import { ImagePlus, Trash2, Upload } from "lucide-react";
import { useEffect, useRef, useState, type DragEvent } from "react";
import type { ImagePath } from "../api/panel";
import { toast } from "../toast";
import { useImage } from "./hooks";
import { ImageReadError, prepareImage, type ImagePreset } from "./image";
import { Avatar, Button } from "./ui";

type Shape = "circle" | "wide" | "square";

const FRAME: Record<Shape, string> = {
  circle: "size-28 rounded-full",
  wide: "aspect-[4/3] w-44 rounded-[var(--radius-md)]",
  square: "size-28 rounded-[var(--radius-md)]",
};

export function ImagePicker({
  slug,
  path,
  url,
  name,
  shape,
  preset = "photo",
  what,
  canEdit,
  hint,
}: {
  slug: string;
  path: ImagePath;
  url: string | null;
  /** Para las iniciales cuando no hay foto. */
  name: string;
  shape: Shape;
  preset?: ImagePreset;
  /** "La foto", "La imagen", "El logo". */
  what: string;
  canEdit: boolean;
  hint?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const { upload, remove } = useImage(slug, path, what);
  const [preview, setPreview] = useState<string | null>(null); // la foto elegida, mientras sube
  const [broken, setBroken] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const busy = upload.isPending || remove.isPending;

  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  async function pick(file: File | undefined) {
    if (!file || busy) return;
    try {
      const image = await prepareImage(file, preset);
      setPreview(URL.createObjectURL(image));
      await upload.mutateAsync(image).catch(() => undefined); // el aviso de error ya salió (toast)
    } catch (err) {
      toast.error({ title: "No se pudo usar esa imagen", description: err instanceof ImageReadError ? err.message : undefined });
    } finally {
      setPreview(null);
      if (input.current) input.current.value = "";
    }
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (canEdit) void pick(e.dataTransfer.files[0]);
  };

  const shown = preview ?? (url && broken !== url ? url : null);
  const label = what.replace(/^(La|El) /, "").toLowerCase();

  return (
    <div className="flex flex-wrap items-center gap-4">
      <div
        className={`relative grid shrink-0 place-items-center overflow-hidden border bg-surface-raised transition-colors ${FRAME[shape]} ${
          dragging ? "border-accent ring-2 ring-accent/40" : "border-border"
        }`}
        onDragOver={(e) => {
          if (!canEdit) return;
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
      >
        {shown ? (
          <img src={shown} alt={`${what} de ${name}`} className={`size-full ${preset === "logo" ? "object-contain p-2" : "object-cover object-top"}`} onError={() => setBroken(url)} />
        ) : shape === "circle" ? (
          <span className="scale-[1.6]">
            <Avatar name={name} size="lg" />
          </span>
        ) : (
          <ImagePlus className="size-8 text-muted" aria-hidden="true" />
        )}
        {busy && (
          <span className="absolute inset-0 grid place-items-center bg-bg/70 backdrop-blur-[2px]" role="status">
            <span className="flex flex-col items-center gap-1.5 text-xs font-medium">
              <span className="size-5 animate-spin rounded-full border-2 border-accent border-t-transparent" aria-hidden="true" />
              {upload.isPending ? "Subiendo…" : "Quitando…"}
            </span>
          </span>
        )}
      </div>

      {canEdit && (
        <div className="flex min-w-0 flex-col gap-2">
          <div className="flex flex-wrap gap-2">
            <Button variant="ghost" onClick={() => input.current?.click()} disabled={busy}>
              <Upload className="size-4" aria-hidden="true" />
              {url ? `Cambiar ${label}` : `Subir ${label}`}
            </Button>
            {url && (
              <Button variant="quiet" onClick={() => remove.mutate()} disabled={busy}>
                <Trash2 className="size-4" aria-hidden="true" />
                Quitar
              </Button>
            )}
          </div>
          <p className="text-xs text-muted">{hint ?? "JPG o PNG desde tu celular o computador. La ajustamos antes de subirla."}</p>
          <input ref={input} type="file" accept="image/*" className="hidden" aria-label={`Elegir ${label}`} onChange={(e) => void pick(e.target.files?.[0])} />
        </div>
      )}
    </div>
  );
}
