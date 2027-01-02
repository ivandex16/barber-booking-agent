import { useLocation } from "@tanstack/react-router";
import { Check, Star } from "lucide-react";
import { useEffect, useState } from "react";
import { ApiError } from "./api/client";
import { useRating } from "./api/ratings";
import { PrimaryButton } from "./components/PrimaryButton";
import { TopBar } from "./components/TopBar";
import { longDateLabel } from "./dates";
import { starLabel } from "./ratings";
import { applyTheme } from "./theme/themes";

export function RatingPage() {
  const search = useLocation({ select: (location) => location.searchStr });
  const token = new URLSearchParams(search).get("t")?.trim() ?? "";
  return <Rating key={token} token={token} />;
}

function Rating({ token }: { token: string }) {
  const { link, send } = useRating(token);
  const [stars, setStars] = useState(0);
  const [comment, setComment] = useState("");
  const data = link.data;
  const error = link.error ?? send.error;
  const code = error instanceof ApiError ? error.code : undefined;
  const done = send.isSuccess || data?.rated || code === "ALREADY_RATED";
  const title = send.isSuccess ? "¡Gracias!" : done ? "Ya recibimos tu calificación"
    : !token || code === "NOT_FOUND" ? "Este enlace no existe"
    : code === "LINK_EXPIRED" ? "Este enlace venció"
    : link.error ? "No pudimos abrir el enlace" : undefined;

  useEffect(() => {
    if (data && !new URLSearchParams(window.location.search).has("theme")) applyTheme(data.shop.theme);
  }, [data]);

  return (
    <div className="mx-auto flex min-h-dvh max-w-[var(--content-max)] flex-col">
      <TopBar name={data?.shop.name} />
      {title ? (
        <main role="status" className="step-enter flex flex-1 flex-col justify-center gap-4 px-5 pb-12">
          {done && <span className="grid size-12 place-items-center rounded-full bg-accent text-on-accent shadow-[var(--shadow-accent)]">
            <Check aria-hidden="true" className="size-8" />
          </span>}
          <h1 className="font-heading text-2xl leading-tight uppercase">{title}</h1>
          {done && data && <p className="text-muted">Tu opinión nos ayuda a mejorar en {data.shop.name}.</p>}
          {code === "LINK_EXPIRED" && <p className="text-muted">Los enlaces duran 7 días.</p>}
          {link.error && code !== "NOT_FOUND" && code !== "LINK_EXPIRED" && (
            <PrimaryButton loading={link.isFetching} onClick={() => void link.refetch()}>Reintentar</PrimaryButton>
          )}
        </main>
      ) : data ? (
        <main className="step-enter flex flex-1 flex-col gap-8 px-5 py-6">
          <div>
            <h1 className="font-heading text-2xl leading-tight uppercase [overflow-wrap:anywhere]">¿Cómo te fue con {data.barber}?</h1>
            <p className="mt-2 text-muted">{data.service} · {longDateLabel(data.start.slice(0, 10))}</p>
          </div>
          <fieldset disabled={send.isPending}>
            <legend className="sr-only">Calificación</legend>
            <div className="flex justify-between">
              {[1, 2, 3, 4, 5].map((value) => (
                <label key={value} className="cursor-pointer">
                  <input type="radio" className="peer sr-only" name="estrellas" aria-label={starLabel(value)}
                    value={value} checked={stars === value} onChange={() => setStars(value)} />
                  <span className="grid size-12 place-items-center rounded-[var(--radius-sm)] peer-focus-visible:outline-3 peer-focus-visible:outline-text">
                    <Star aria-hidden="true" className={`size-10 ${value <= stars ? "fill-current text-accent" : "text-muted"}`} />
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          <div>
            <label htmlFor="comentario" className="font-semibold">Comentario (opcional)</label>
            <textarea id="comentario" rows={4} maxLength={500} value={comment} disabled={send.isPending}
              onChange={(e) => setComment(e.target.value)} aria-describedby="contador"
              className="mt-2 block w-full rounded-[var(--radius-md)] border border-border bg-surface p-4 text-base focus-visible:outline-accent" />
            <p id="contador" className="mt-1 text-right text-sm text-muted">{comment.length}/500</p>
          </div>
          <div className="mt-auto">
            {send.error && <p role="alert" className="mb-3 text-danger">No pudimos enviar tu calificación. Inténtalo de nuevo.</p>}
            <PrimaryButton disabled={!stars} loading={send.isPending}
              onClick={() => send.mutate({ stars, comment: comment.trim() || undefined })}>
              {send.isPending ? "Enviando…" : send.error ? "Reintentar" : "Enviar calificación"}
            </PrimaryButton>
          </div>
        </main>
      ) : <p role="status" className="p-5 text-muted">Cargando…</p>}
    </div>
  );
}
