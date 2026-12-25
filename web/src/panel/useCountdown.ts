// Cuenta regresiva para los 429 (Retry-After): el botón queda desactivado mientras tanto.

import { useEffect, useState } from "react";

/**
 * Segundos que faltan desde que llegó un error con espera. `key` reinicia la cuenta
 * con cada error nuevo (el objeto del error de la mutación). 0 = ya se puede intentar.
 */
export function useCountdown(seconds: number | undefined, key: unknown): number {
  const [left, setLeft] = useState(0);
  useEffect(() => {
    if (!seconds) return setLeft(0);
    const until = Date.now() + seconds * 1000;
    const tick = () => setLeft(Math.max(0, Math.ceil((until - Date.now()) / 1000)));
    tick();
    const id = window.setInterval(tick, 1000);
    return () => window.clearInterval(id);
  }, [seconds, key]);
  return left;
}
