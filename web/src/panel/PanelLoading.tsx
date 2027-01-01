export function PanelLoading() {
  return (
    <div className="flex min-h-dvh items-center justify-center" aria-busy="true">
      <span className="size-8 animate-spin rounded-full border-2 border-accent border-t-transparent" aria-label="Cargando" />
    </div>
  );
}
