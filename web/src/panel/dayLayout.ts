export const PX = 1.2; // 72 px por hora
const TARGET = 24;
type Slot = { start: number; end: number };

// El dibujo deja un píxel libre en cada extremo del turno.
const visibleHeight = (slot: Slot) => (slot.end - slot.start) * PX - 2;

/** Minutos del mismo barbero y día. Devuelve la geometría del botón y de su tarjeta en píxeles. */
export function touchArea(slot: Slot, slots: Slot[], open: number, close: number) {
  const cardHeight = visibleHeight(slot);
  const top = (slot.start - open) * PX + 1;
  const original = { top, height: cardHeight, offset: 0, cardHeight };
  const extra = TARGET - cardHeight;
  if (extra <= 0) return original;

  let above = Math.max(0, top);
  let below = Math.max(0, (close - slot.end) * PX + 1);
  // La agenda puede venir desordenada e incluir cancelaciones superpuestas.
  for (const other of slots) {
    if (other === slot) continue;
    const before = slot.start - other.end;
    const after = other.start - slot.end;
    if (before < 0 && after < 0) return original;
    if ((before === 0 || after === 0) && visibleHeight(other) < TARGET) return original;
    if (before >= 0) above = Math.min(above, before * PX / 2);
    if (after >= 0) below = Math.min(below, after * PX / 2);
  }

  // Centrar y pasar al otro lado lo que no quepa, sin cruzar la mitad de cada hueco.
  const offset = Math.min(above, Math.max(extra / 2, extra - below));
  const bottom = Math.min(below, extra - offset);
  return { top: top - offset, height: cardHeight + offset + bottom, offset, cardHeight };
}
