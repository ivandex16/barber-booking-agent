import { ThemeSwitcher } from "./dev/ThemeSwitcher";
import { Wizard } from "./wizard/Wizard";

export function App() {
  return (
    <div className="mx-auto min-h-dvh max-w-[var(--content-max)] bg-bg">
      <Wizard />
      {import.meta.env.DEV && <ThemeSwitcher />}
    </div>
  );
}
