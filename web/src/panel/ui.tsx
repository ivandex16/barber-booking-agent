// Piezas visuales del panel: mismo tema que la reserva (tokens de themes.css), pensado para el celular.

import type { ButtonHTMLAttributes, InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from "react";
import { BRAND } from "../config";

export function Brand() {
  return (
    <span className="font-heading text-lg tracking-[0.02em] uppercase">
      {BRAND.name} <span className="text-accent">{BRAND.suffix}</span>
    </span>
  );
}

/** Pantallas de cuenta (entrar, registro…): una tarjeta centrada con la marca arriba. */
export function AuthLayout({ title, subtitle, children, footer }: { title: string; subtitle?: string; children?: ReactNode; footer?: ReactNode }) {
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-5 py-10">
      <div className="flex flex-col gap-2">
        <Brand />
        <span className="text-xs font-bold tracking-[0.12em] text-muted uppercase">Panel del dueño</span>
      </div>
      <div className="flex flex-col gap-1">
        <h1 className="font-heading text-3xl leading-[0.95] uppercase">{title}</h1>
        {subtitle && <p className="text-muted">{subtitle}</p>}
      </div>
      {children}
      {footer && <div className="flex flex-col gap-2 text-sm text-muted">{footer}</div>}
    </div>
  );
}

const control =
  "w-full rounded-[var(--radius-md)] border border-border bg-surface px-4 py-3 text-base text-text placeholder:text-muted focus:border-accent focus:outline-none disabled:opacity-60";

export function Field({ label, hint, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: string; hint?: string }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-semibold">{label}</span>
      <input {...props} className={control} />
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function Select({ label, children, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { label: string; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-sm font-semibold">{label}</span>
      <select {...props} className={control}>
        {children}
      </select>
    </label>
  );
}

/** Mensaje de error de un formulario (role="alert": el lector de pantalla lo anuncia). */
export function FormError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-[var(--radius-md)] border border-danger/40 bg-danger/10 px-4 py-3 text-sm text-danger">
      {message}
    </p>
  );
}

export function Button({
  children,
  variant = "primary",
  loading,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "ghost" | "danger"; loading?: boolean }) {
  const styles = {
    primary: "bg-accent text-on-accent hover:bg-accent-strong",
    ghost: "border border-border bg-surface text-text hover:bg-surface-raised",
    danger: "border border-danger/50 bg-transparent text-danger hover:bg-danger/10",
  }[variant];
  return (
    <button
      type="button"
      {...props}
      disabled={props.disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex items-center justify-center gap-2 rounded-[var(--radius-md)] px-4 py-3 font-bold transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-text disabled:cursor-not-allowed disabled:opacity-50 ${styles} ${props.className ?? ""}`}
    >
      {loading && <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />}
      {children}
    </button>
  );
}

/** Hoja que sube desde abajo (en pantallas grandes, ventana centrada). Cierra con el fondo o Escape. */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <div
      className="fixed inset-0 z-40 flex items-end justify-center bg-black/60 sm:items-center"
      onClick={onClose}
      onKeyDown={(e) => e.key === "Escape" && onClose()}
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="step-enter flex max-h-[90dvh] w-full max-w-md flex-col gap-4 overflow-y-auto rounded-t-[var(--radius-lg)] border border-border bg-surface p-5 sm:rounded-[var(--radius-lg)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4">
          <h2 className="font-heading text-2xl leading-none uppercase">{title}</h2>
          <button type="button" onClick={onClose} className="text-2xl leading-none text-muted hover:text-text" aria-label="Cerrar">
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
