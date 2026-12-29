import { useSyncExternalStore } from "react";

const minute = 60_000;
const listeners = new Set<() => void>();
let timer: number;

function tick() {
  window.clearTimeout(timer);
  timer = window.setTimeout(tick, minute - Date.now() % minute);
  listeners.forEach((notify) => notify());
}

function subscribe(notify: () => void) {
  if (!listeners.size) {
    tick();
    document.addEventListener("visibilitychange", tick);
  }
  listeners.add(notify);
  return () => {
    listeners.delete(notify);
    if (!listeners.size) {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", tick);
    }
  };
}

// Un único reloj para la agenda, la hoja abierta y la ficha. Las citas empiezan y terminan en minutos exactos.
const currentMinute = () => Math.floor(Date.now() / minute) * minute;
export const useMinuteClock = () => new Date(useSyncExternalStore(subscribe, currentMinute));
