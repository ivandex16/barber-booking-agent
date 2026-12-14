import type { ButtonHTMLAttributes, ReactNode } from "react";

/** Botón principal: ancho completo, texto grande en negrita (el contraste sobre --accent lo exige). */
export function PrimaryButton({ children, loading, ...props }: ButtonHTMLAttributes<HTMLButtonElement> & { children: ReactNode; loading?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      disabled={props.disabled || loading}
      aria-busy={loading || undefined}
      className="flex w-full items-center justify-between rounded-[var(--radius-md)] bg-accent px-5 py-4 text-lg font-bold text-on-accent shadow-[var(--shadow-accent)] transition-colors duration-150 hover:bg-accent-strong focus-visible:outline-3 focus-visible:outline-offset-2 focus-visible:outline-text disabled:cursor-not-allowed disabled:bg-disabled disabled:text-muted disabled:shadow-none"
    >
      <span>{children}</span>
      {loading ? <span className="size-5 animate-spin rounded-full border-2 border-current border-t-transparent" aria-hidden="true" /> : <span aria-hidden="true">→</span>}
    </button>
  );
}
