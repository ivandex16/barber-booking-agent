// Tarjeta "CITA AGENDADA" en PNG (tarea A6 de PLAN-WHATSAPP.md), como la del video de referencia.
//
//   1) satori convierte un árbol tipo HTML/CSS (flexbox) en SVG, con nuestras fuentes.
//   2) resvg convierte ese SVG en PNG.
//   3) confirmation.ts sube el PNG a Meta y lo manda con el resumen como pie de foto.
//
// No hay navegador ni React: el árbol se arma con objetos { type, props } (lo que JSX genera por dentro).
// Recursos en assets/card/: fuentes Anton e Inter (licencia OFL) y fotos de los barberos en JPG.

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { Resvg } from "@resvg/resvg-js";
import satoriImport from "satori";
import type { AppointmentView } from "../api/booking.service";
import { detectImage, MAX_IMAGE_BYTES } from "../api/images";
import { getStorage } from "../api/storage";
import { FALLBACK_CLIENT_NAME } from "../api/sessions.service";
import type { BarbershopInfo } from "./bot";
import { formatCop, formatDay, formatTime } from "./confirmation";

export const CARD_WIDTH = 1080;
export const CARD_HEIGHT = 1350; // 4:5, el formato vertical que WhatsApp muestra sin recortar
const PAD_X = 72;
const PAD_Y = 60;

/** Colores del tema "mafia" de la web (web/src/theme/themes.css). */
const C = {
  bg: "#0f1522",
  surface: "#1a2233",
  border: "#2c3750",
  text: "#f5f3ef",
  muted: "#a3abbd",
  accent: "#f26a1b",
  success: "#3ccf7a",
};

// satori se publica como ESM y CommonJS. Según quién lo cargue (Node ESM, esbuild, Jest con ts-jest),
// el import por defecto llega como la función o como { default: función }. Esto cubre ambos casos.
type Satori = typeof satoriImport;
const satori: Satori =
  typeof satoriImport === "function" ? satoriImport : (satoriImport as unknown as { default: Satori }).default;

const assetsDir = () => process.env.CARD_ASSETS_DIR ?? path.resolve(process.cwd(), "assets/card");

// ---------------------------------------------------------------------------
// Árbol de elementos (como JSX, pero a mano)
// ---------------------------------------------------------------------------

type Style = Record<string, string | number>;
interface El {
  type: string;
  props: { style?: Style; children?: unknown; [key: string]: unknown };
}

function h(type: string, props: El["props"], ...children: unknown[]): El {
  const kids = children.flat().filter((c) => c !== null && c !== undefined && c !== false);
  return { type, props: { ...props, children: kids.length === 1 ? kids[0] : kids } };
}
const div = (style: Style, ...children: unknown[]) => h("div", { style: { display: "flex", ...style } }, ...children);

/** Check dentro de un círculo verde (SVG: no dependemos de que la fuente tenga "✓"). */
const check = () =>
  h(
    "svg",
    { width: 72, height: 72, viewBox: "0 0 24 24" },
    h("circle", { cx: 12, cy: 12, r: 12, fill: C.success }),
    h("path", { d: "M6.5 12.5l3.5 3.5 7.5-8", stroke: C.bg, "stroke-width": 2.6, fill: "none", "stroke-linecap": "round", "stroke-linejoin": "round" }),
  );

const row = (label: string, value: string, last = false) =>
  div(
    {
      justifyContent: "space-between",
      alignItems: "center",
      padding: "18px 0",
      borderBottom: last ? "none" : `2px solid ${C.border}`,
    },
    div({ fontSize: 30, color: C.muted }, label),
    div({ fontSize: 34, fontWeight: 700, color: C.text }, value),
  );

// ---------------------------------------------------------------------------
// Datos
// ---------------------------------------------------------------------------

/** "Andrés" → "andres": así se llama la foto en assets/card/barbers/. */
const slug = (name: string) =>
  name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-");

function barberPhoto(barber: string): string | null {
  const file = path.join(assetsDir(), "barbers", `${slug(barber)}.jpg`);
  return existsSync(file) ? `data:image/jpeg;base64,${readFileSync(file).toString("base64")}` : null;
}

/** satori lee JPEG y PNG; la web sube las fotos de barberos en JPEG (ImagePicker). */
const CARD_IMAGE_TYPES = ["image/jpeg", "image/png"];

/**
 * La foto que subió el dueño (fase 5c), como data URI. Si no hay, es de la demo (/img/…), no es JPEG/PNG
 * o no se pudo bajar a tiempo, vale la de assets/card/barbers/ por nombre (o null: la inicial).
 */
export async function loadBarberPhoto(appt: Pick<AppointmentView, "barber" | "barberPhotoUrl">, fetchFn: typeof fetch = fetch): Promise<string | null> {
  const url = appt.barberPhotoUrl;
  try {
    const local = url ? getStorage().localPath?.(url) : null;
    if (local) {
      const type = detectImage(readFileSync(local));
      if (type && CARD_IMAGE_TYPES.includes(type.contentType)) return `data:${type.contentType};base64,${readFileSync(local).toString("base64")}`;
    } else if (url && /^https:\/\//.test(url)) {
      const res = await fetchFn(url, { signal: AbortSignal.timeout(4000) });
      const buf = Buffer.from(await res.arrayBuffer());
      const type = res.ok ? detectImage(buf) : null;
      if (type && CARD_IMAGE_TYPES.includes(type.contentType) && buf.length <= MAX_IMAGE_BYTES) return `data:${type.contentType};base64,${buf.toString("base64")}`;
    }
  } catch (err) {
    console.warn("[card] no se pudo usar la foto del barbero:", (err as Error).message);
  }
  return barberPhoto(appt.barber);
}

const minutesBetween = (start: string, end: string) => (Date.parse(end) - Date.parse(start)) / 60_000;

let fontsCache: Parameters<typeof satori>[1]["fonts"] | null = null;
function fonts() {
  if (fontsCache) return fontsCache;
  const read = (f: string) => readFileSync(path.join(assetsDir(), "fonts", f));
  fontsCache = [
    { name: "Anton", data: read("anton-latin-400-normal.woff"), weight: 400, style: "normal" },
    { name: "Inter", data: read("inter-latin-400-normal.woff"), weight: 400, style: "normal" },
    { name: "Inter", data: read("inter-latin-600-normal.woff"), weight: 600, style: "normal" },
    { name: "Inter", data: read("inter-latin-700-normal.woff"), weight: 700, style: "normal" },
  ];
  return fontsCache;
}

// ---------------------------------------------------------------------------
// La tarjeta
// ---------------------------------------------------------------------------

export function bookingCardTree(appt: AppointmentView, shop: BarbershopInfo, photo: string | null = barberPhoto(appt.barber)): El {
  const [time, ampm] = [formatTime(appt.start).replace(/ (a|p)\. m\.$/, ""), formatTime(appt.start).slice(-5)];
  const name = appt.clientName === FALLBACK_CLIENT_NAME ? null : appt.clientName.trim().split(/\s+/)[0]!;
  const anton = { fontFamily: "Anton", textTransform: "uppercase" } as const;

  // Fondo a tamaño completo + contenido con márgenes fijos (en satori el padding se suma al ancho).
  return div(
    {
      width: CARD_WIDTH,
      height: CARD_HEIGHT,
      backgroundColor: C.bg,
      backgroundImage: `linear-gradient(180deg, ${C.accent} 0%, rgba(242,106,27,0.35) 22%, rgba(15,21,34,0) 48%)`,
      fontFamily: "Inter",
      color: C.text,
    },
    div(
    {
      width: CARD_WIDTH - 2 * PAD_X,
      height: CARD_HEIGHT - 2 * PAD_Y,
      marginLeft: PAD_X,
      marginTop: PAD_Y,
      flexDirection: "column",
    },
    // Encabezado: barbería + check
    div(
      { justifyContent: "space-between", alignItems: "center" },
      div({ ...anton, fontSize: 40, letterSpacing: 3 }, shop.name),
      check(),
    ),
    // Título
    div(
      { flexDirection: "column", marginTop: 28 },
      div({ ...anton, fontSize: 132, lineHeight: 1 }, "Cita"),
      div({ ...anton, fontSize: 132, lineHeight: 1, color: C.accent }, "agendada"),
      name ? div({ fontSize: 36, fontWeight: 600, color: C.muted, marginTop: 18 }, `Te esperamos, ${name}`) : null,
    ),
    // Bloque principal: hora y día + foto del barbero
    div(
      {
        marginTop: 36,
        padding: 36,
        borderRadius: 36,
        backgroundColor: C.surface,
        border: `2px solid ${C.border}`,
        justifyContent: "space-between",
        alignItems: "center",
      },
      div(
        { flexDirection: "column" },
        div({ fontSize: 26, fontWeight: 700, color: C.accent, letterSpacing: 3 }, "TU CITA"),
        div(
          { alignItems: "flex-end", marginTop: 6 },
          div({ ...anton, fontSize: 150, lineHeight: 1 }, time),
          div({ fontSize: 44, fontWeight: 700, marginLeft: 14, marginBottom: 18 }, ampm),
        ),
        div({ fontSize: 36, fontWeight: 700, marginTop: 10 }, formatDay(appt.start)),
        div({ fontSize: 30, color: C.muted, marginTop: 8 }, `Hasta las ${formatTime(appt.end)}`),
      ),
      photo
        ? h("img", { src: photo, width: 240, height: 290, style: { borderRadius: 28, objectFit: "cover" } })
        : div(
            { width: 240, height: 290, borderRadius: 28, backgroundColor: C.border, alignItems: "center", justifyContent: "center", ...anton, fontSize: 140 },
            appt.barber.slice(0, 1),
          ),
    ),
    // Detalle
    div(
      { flexDirection: "column", marginTop: 16 },
      row("Servicio", appt.service),
      row("Barbero", appt.barber),
      row("Duración", `${minutesBetween(appt.start, appt.end)} min`),
      row("Precio", formatCop(appt.priceCOP), true),
    ),
    // Pie: código + dirección
    div(
      { marginTop: "auto", justifyContent: "space-between", alignItems: "center" },
      div({ fontSize: 26, color: C.muted, maxWidth: 640 }, shop.address),
      div(
        { padding: "14px 28px", borderRadius: 999, backgroundColor: C.accent, color: "#ffffff", fontSize: 30, fontWeight: 700 },
        `Código ${appt.id}`,
      ),
    ),
    ),
  );
}

/** PNG listo para enviar por WhatsApp. */
export async function renderBookingCard(appt: AppointmentView, shop: BarbershopInfo): Promise<Buffer> {
  // satori espera un ReactNode; nuestro árbol tiene la misma forma ({ type, props }).
  const tree = bookingCardTree(appt, shop, await loadBarberPhoto(appt));
  const svg = await satori(tree as unknown as Parameters<typeof satori>[0], {
    width: CARD_WIDTH,
    height: CARD_HEIGHT,
    fonts: fonts(),
  });
  const png = new Resvg(svg, { fitTo: { mode: "width", value: CARD_WIDTH } }).render().asPng();
  return Buffer.from(png);
}
