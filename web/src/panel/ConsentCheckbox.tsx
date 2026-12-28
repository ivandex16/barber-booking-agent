export function ConsentCheckbox({ checked, onChange, required = false }: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  required?: boolean;
}) {
  return (
    <div className="flex flex-col gap-1 text-sm">
      <label className="flex cursor-pointer items-start gap-3">
        <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)}
          required={required} className="size-5 shrink-0 accent-[var(--accent)]" />
        El cliente está de acuerdo en que guardemos sus datos
      </label>
      <a href="/privacidad.html" target="_blank" rel="noopener noreferrer" className="ml-8 w-fit font-semibold text-accent hover:underline">
        Política de privacidad
      </a>
    </div>
  );
}
