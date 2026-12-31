// Piezas visuales del panel. Diseño: Stitch (design/stitch, sistema "FILO BARBER CLUB"):
// fondo casi negro, superficies cálidas, dorado solo para acciones y selección, Anton solo en títulos y cifras.

import { Check, Ellipsis, MessageCircle, Phone, Plus, Scissors, X } from "lucide-react";
import { useId, useEffect, useRef, useState, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";

/** El icono sigue el tamaño de la hora, incluso en las tarjetas de diez minutos. */
export function ChargeMark() {
  return <Check aria-hidden="true" className="ml-1 inline-block size-[1em] align-middle text-current" strokeWidth={3} />;
}

const contactAction =
  "inline-flex min-h-11 items-center justify-center gap-2 rounded-[var(--radius-md)] border border-border bg-surface-raised px-4 text-sm font-medium hover:border-muted";

export function ContactActions({ phone }: { phone: string | null }) {
  if (!phone) return null;
  return (
    <div className="grid grid-cols-2 gap-2">
      <a href={`tel:+57${phone}`} className={contactAction}>
        <Phone className="size-4 shrink-0 text-accent" aria-hidden="true" />
        Llamar
      </a>
      <a href={`https://wa.me/57${phone}`} target="_blank" rel="noopener noreferrer" className={contactAction}>
        <MessageCircle className="size-4 shrink-0 text-accent" aria-hidden="true" />
        WhatsApp
      </a>
    </div>
  );
}

/** Insignia de la marca: tijeras sobre dorado + nombre. */
export function Brand({ compact }: { compact?: boolean }) {
  return (
    <span className="flex items-center gap-3">
      <span className={`flex shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-accent text-on-accent ${compact ? "size-7" : "size-9"}`}>
        <Scissors className={compact ? "size-4" : "size-5"} aria-hidden="true" />
      </span>
      {!compact && (
        <span className="flex flex-col leading-none">
          <span className="font-heading text-lg tracking-wider uppercase">Filo Barber</span>
          <span className="mt-0.5 text-[11px] font-medium tracking-[0.2em] text-accent uppercase">Club · Admin</span>
        </span>
      )}
    </span>
  );
}

/** Pantallas de cuenta (entrar, registro…): tarjeta centrada con la marca arriba. */
export function AuthLayout({ title, subtitle, children, footer }: { title: ReactNode; subtitle?: string; children?: ReactNode; footer?: ReactNode }) {
  return (
    <div className="relative flex min-h-dvh items-center justify-center overflow-hidden px-4 py-10">
      {/* Un brillo dorado muy tenue detrás de la tarjeta. */}
      <div
        className="pointer-events-none absolute inset-0 opacity-60"
        style={{ background: "radial-gradient(60% 45% at 50% 0%, color-mix(in srgb, var(--accent) 14%, transparent), transparent 70%)" }}
        aria-hidden="true"
      />
      <div className="relative flex w-full max-w-[420px] flex-col gap-6 rounded-[var(--radius-lg)] border border-border bg-surface p-6 shadow-[var(--panel-shadow)] sm:p-8">
        <Brand />
        <div className="flex flex-col gap-1.5">
          <h1 className="font-heading text-3xl leading-none uppercase sm:text-4xl">{title}</h1>
          {subtitle && <p className="text-sm text-muted">{subtitle}</p>}
        </div>
        {children}
        {footer && <div className="flex flex-col gap-2 border-t border-border pt-4 text-sm text-muted">{footer}</div>}
      </div>
    </div>
  );
}

export const controlClass =
  "min-h-11 w-full rounded-[var(--radius-md)] border border-border bg-surface-raised px-3.5 py-2.5 text-sm text-text placeholder:text-muted/70 transition-colors focus:border-accent focus:outline-none focus-visible:ring-2 focus-visible:ring-accent/40 disabled:opacity-60";

export function Field({ label, hint, ...props }: InputHTMLAttributes<HTMLInputElement> & { label: ReactNode; hint?: string }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-xs font-medium text-muted">{label}</span>
      <input {...props} className={`${controlClass} tabular-nums read-only:bg-surface read-only:text-muted`} />
      {hint && <span className="text-xs text-muted">{hint}</span>}
    </label>
  );
}

export function Select({ label, hideLabel, children, ...props }: SelectHTMLAttributes<HTMLSelectElement> & { label: string; hideLabel?: boolean; children: ReactNode }) {
  return (
    <label className="flex flex-col gap-1.5">
      <span className={hideLabel ? "sr-only" : "text-xs font-medium text-muted"}>{label}</span>
      <select {...props} className={`${controlClass} ${props.className ?? ""}`}>
        {children}
      </select>
    </label>
  );
}

/** Mensaje de error de un formulario (role="alert": el lector de pantalla lo anuncia). */
export function FormError({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-[var(--radius-md)] border border-danger/50 bg-danger-container/60 px-4 py-3 text-sm text-on-danger-container">
      {message}
    </p>
  );
}

/** Aviso de éxito ("Horario guardado"). */
export function FormSuccess({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <p role="status" className="rounded-[var(--radius-md)] border border-success/40 bg-success-container/60 px-4 py-3 text-sm text-on-success-container">
      {message}
    </p>
  );
}

type Variant = "primary" | "ghost" | "danger" | "quiet";

export function Button({
  children,
  variant = "primary",
  loading,
  loadingText,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant; loading?: boolean; /** Texto mientras carga ("Guardando…"). */ loadingText?: string }) {
  const styles: Record<Variant, string> = {
    primary: "bg-accent text-on-accent font-semibold hover:bg-accent-strong",
    ghost: "border border-border bg-surface-raised text-text hover:border-muted",
    danger: "border border-danger/50 bg-transparent text-danger hover:bg-danger-container/50",
    quiet: "text-muted hover:bg-surface-raised hover:text-text",
  };
  return (
    <button
      type="button"
      {...props}
      disabled={props.disabled || loading}
      aria-busy={loading || undefined}
      className={`inline-flex min-h-11 cursor-pointer items-center justify-center gap-2 rounded-[var(--radius-md)] px-4 py-2.5 text-sm transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent active:scale-[0.99] disabled:cursor-not-allowed disabled:opacity-40 ${styles[variant]} ${props.className ?? ""}`}
    >
      {loading && <span className="size-4 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" />}
      {loading && loadingText ? loadingText : children}
    </button>
  );
}

/** Al final de PageBody, reserva espacio para que se pueda desplazar la última fila sobre el botón. */
export function Fab({ label, onClick, disabled }: { label: string; onClick: () => void; disabled?: boolean }) {
  return (
    <div className="h-[calc(3.5rem+env(safe-area-inset-bottom))] lg:hidden">
      <button type="button" aria-label={label} disabled={disabled} onClick={onClick}
        className="fixed right-4 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-35 grid size-14 cursor-pointer place-items-center rounded-full bg-accent text-on-accent shadow-[var(--panel-shadow)] hover:bg-accent-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:opacity-40 lg:hidden">
        <Plus aria-hidden="true" className="size-6" />
      </button>
    </div>
  );
}

/** Píldora de estado. */
export function Badge({ tone = "neutral", children }: { tone?: "neutral" | "accent" | "success" | "danger"; children: ReactNode }) {
  const styles = {
    neutral: "border border-border bg-surface-raised text-muted",
    accent: "bg-accent-container text-on-accent-container",
    success: "bg-success-container text-on-success-container",
    danger: "bg-danger-container text-on-danger-container",
  }[tone];
  return <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium ${styles}`}>{children}</span>;
}

/** Iniciales en un círculo (los barberos todavía no tienen foto: llega en la fase 5). */
export function Avatar({ name, size = "md", photoUrl }: { name: string; size?: "sm" | "md" | "lg"; /** Foto (fase 5c); si falla, las iniciales. */ photoUrl?: string | null }) {
  const [broken, setBroken] = useState<string | null>(null);
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
  const sizes = { sm: "size-7 text-[11px]", md: "size-9 text-xs", lg: "size-14 text-lg" }[size];
  if (photoUrl && broken !== photoUrl) {
    return (
      <img src={photoUrl} alt="" aria-hidden="true" onError={() => setBroken(photoUrl)} className={`shrink-0 rounded-full border border-border object-cover object-top ${sizes}`} />
    );
  }
  return (
    <span className={`flex shrink-0 items-center justify-center rounded-full border border-border bg-surface-raised font-semibold text-accent ${sizes}`} aria-hidden="true">
      {initials}
    </span>
  );
}

/** Interruptor encendido/apagado (role="switch"). */
export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border px-[3px] transition-colors duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-50 ${checked ? "border-success bg-success" : "border-border bg-surface-raised"}`}
    >
      <span className={`size-4 rounded-full transition-transform duration-150 ${checked ? "translate-x-5 bg-bg" : "bg-muted"}`} />
    </button>
  );
}

/** Tarjeta: superficie con borde fino. */
export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`rounded-[var(--radius-lg)] border border-border bg-surface p-5 sm:p-6 ${className}`}>{children}</section>;
}

type MenuItem = { label: string; icon?: ReactNode; onSelect: () => void; danger?: boolean };

export function Menu({ label, items, disabled }: { label: string; items: MenuItem[]; disabled?: boolean }) {
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const id = useId();
  const focusLast = useRef(false);

  function close() {
    setOpen(false);
    trigger.current?.focus({ preventScroll: true });
  }

  useEffect(() => {
    if (!open) return;
    const buttons = root.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
    buttons?.[focusLast.current ? buttons.length - 1 : 0]?.focus();
    focusLast.current = false;
    function outside(event: MouseEvent) {
      if (!root.current?.contains(event.target as Node)) close();
    }
    document.addEventListener("click", outside, true);
    return () => document.removeEventListener("click", outside, true);
  }, [open]);

  return (
    <div ref={root} className="relative" onBlur={(event) => {
      if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
    }} onKeyDown={(event) => {
      if (event.key === "Escape" && open) {
        event.stopPropagation();
        close();
      }
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      event.preventDefault();
      if (!open) {
        focusLast.current = event.key === "ArrowUp";
        setOpen(true);
        return;
      }
      const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]');
      const index = Array.from(buttons).indexOf(document.activeElement as HTMLButtonElement);
      const next = event.key === "ArrowDown" ? index + 1 : index <= 0 ? buttons.length - 1 : index - 1;
      buttons[next % buttons.length]?.focus();
    }}>
      <button type="button" ref={trigger} disabled={disabled} aria-label={label} aria-haspopup="menu"
        aria-controls={id} aria-expanded={open} onClick={() => setOpen(!open)}
        className="grid size-9 cursor-pointer place-items-center rounded-[var(--radius-md)] border border-border bg-surface-raised text-text hover:border-muted focus-visible:outline-accent lg:size-10">
        <Ellipsis className="size-4 lg:size-5" aria-hidden="true" />
      </button>
      <div id={id} role="menu" aria-label={label} hidden={!open}
        className="absolute right-0 z-20 mt-1 min-w-40 rounded-[var(--radius-md)] border border-border bg-surface-raised p-1.5 shadow-[var(--panel-shadow)]">
        {items.map((item) => (
          <Button key={item.label} role="menuitem" tabIndex={-1} variant="quiet" className="w-full justify-start! hover:bg-surface!"
            onClick={() => { close(); item.onSelect(); }}>
            <span className={`flex items-center gap-2 ${item.danger ? "text-danger" : "text-text"}`}>{item.icon}{item.label}</span>
          </Button>
        ))}
      </div>
    </div>
  );
}

/** Selector de pestañas o vistas (Día/Semana, Horario/Ausencias/Datos). */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: Array<{ id: T; label: string; disabled?: boolean }>;
  onChange: (v: T) => void;
  label: string;
}) {
  return (
    <div role="tablist" aria-label={label} className="inline-flex items-center gap-1 rounded-[var(--radius-md)] border border-border bg-surface p-1">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          role="tab"
          disabled={o.disabled}
          aria-selected={value === o.id}
          onClick={() => onChange(o.id)}
          className={`min-h-9 flex-1 cursor-pointer rounded-[8px] disabled:cursor-not-allowed disabled:opacity-50 px-3.5 text-sm transition-colors duration-150 ${value === o.id ? "bg-accent font-semibold text-on-accent" : "text-muted hover:text-text"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Selección múltiple para servicios, barberos y días. */
export function ChoiceChips<T extends string | number>({ label, options, value, onChange, compact }: {
  label: string;
  options: Array<{ id: T; label: ReactNode; name?: string; disabled?: boolean }>;
  value: T[];
  onChange: (next: T[]) => void;
  compact?: boolean;
}) {
  return (
    <div role="group" aria-label={label} className={compact ? "grid grid-cols-7 gap-1" : "flex flex-wrap gap-2"}>
      {options.map((option) => {
        const selected = value.includes(option.id);
        return (
          <button
            key={option.id}
            type="button"
            aria-label={option.name}
            aria-pressed={selected}
            disabled={option.disabled}
            onClick={() => onChange(selected ? value.filter((id) => id !== option.id) : [...value, option.id])}
            className={`min-h-11 min-w-0 cursor-pointer rounded-[var(--radius-md)] border text-sm break-words disabled:cursor-not-allowed disabled:opacity-50 ${compact ? "" : "px-3"} ${selected ? "border-accent bg-accent-container font-semibold text-on-accent-container" : "border-border bg-surface-raised text-muted hover:border-muted"}`}
          >
            {option.label}
          </button>
        );
      })}
    </div>
  );
}

/** Hoja: sube desde abajo en el celular; en pantallas grandes es un panel a la derecha. Cierra con el fondo o Escape. */
export function Sheet({ title, subtitle, onClose, children, wrapTitle }: {
  title: string; subtitle?: ReactNode; onClose: () => void; children: ReactNode; wrapTitle?: boolean;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden"; // que no se mueva la página de atrás
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
    };
  }, [onClose]);

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 lg:items-stretch lg:justify-end" onClick={onClose} role="presentation">
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="sheet-enter flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-[var(--radius-lg)] border border-border bg-surface shadow-[var(--panel-shadow)] lg:max-h-none lg:max-w-[460px] lg:rounded-none lg:rounded-l-[var(--radius-lg)]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
          <div className="flex min-w-0 flex-col gap-1">
            <h2 className={`font-heading uppercase ${wrapTitle ? "text-xl leading-tight sm:text-2xl" : "truncate text-2xl leading-none"}`}>{title}</h2>
            {subtitle && <div className="text-sm text-muted">{subtitle}</div>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-[var(--radius-md)] text-muted hover:bg-surface-raised hover:text-text"
            aria-label="Cerrar"
          >
            <X className="size-5" aria-hidden="true" />
          </button>
        </div>
        <div className="flex flex-col gap-4 overflow-y-auto px-5 py-5">{children}</div>
      </div>
    </div>
  );
}

/** Estado vacío: qué falta y qué hacer. */
export function Empty({ title, icon, children, action }: { title: string; icon?: ReactNode; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="flex flex-col items-center gap-2 rounded-[var(--radius-lg)] border border-dashed border-border px-6 py-10 text-center">
      {icon && (
        <span aria-hidden="true" className="mb-2 grid size-12 place-items-center rounded-[var(--radius-md)] border border-border bg-surface-raised text-muted">
          {icon}
        </span>
      )}
      <p className="font-semibold">{title}</p>
      {children && <p className="max-w-sm text-sm text-muted">{children}</p>}
      {action}
    </div>
  );
}

/** Placa gris que late mientras carga (sin mover el diseño). */
export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`animate-pulse rounded-[var(--radius-md)] bg-surface-raised ${className}`} aria-hidden="true" />;
}

/** Un mismo name deja al navegador la navegación con flechas y el foco del grupo. */
export function RadioCards<T extends string>({ label, options, value, onChange, disabled }: {
  label: string; options: Array<{ id: T; label: string; description: string }>;
  value: T; onChange: (id: T) => void; disabled?: boolean;
}) {
  const name = useId();
  return (
    <div role="radiogroup" aria-label={label} className="grid gap-2">
      <span className="text-sm font-semibold">{label}</span>
      {options.map((o) => (
        <label key={o.id} className={`flex cursor-pointer items-start gap-3 rounded-[var(--radius-md)] border p-3 text-sm focus-within:ring-2 focus-within:ring-accent ${
          value === o.id ? "border-accent bg-accent-soft" : "border-border bg-surface-raised"
        }`}>
          <input type="radio" name={name} checked={value === o.id} value={o.id} disabled={disabled}
            className="mt-1 size-4 shrink-0 accent-[var(--accent)]" onChange={() => onChange(o.id)} />
          <span><strong className="block">{o.label}</strong><span className="text-muted">{o.description}</span></span>
        </label>
      ))}
    </div>
  );
}
