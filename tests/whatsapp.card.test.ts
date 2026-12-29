// A6: tarjeta "CITA AGENDADA" en PNG (satori + resvg). No necesita Postgres ni Meta.

import type { AppointmentView } from "../src/api/booking.service";
import { FALLBACK_CLIENT_NAME } from "../src/api/sessions.service";
import { bookingCardTree, CARD_HEIGHT, CARD_WIDTH, loadBarberPhoto, renderBookingCard } from "../src/whatsapp/card";

const shop = { name: "Filo Barber Club", address: "Calle 30 # 8-15, Cartagena", hours: "" };
const cita: AppointmentView = {
  offer: null,
  id: "A005",
  barber: "Luis",
  barberPhotoUrl: "/img/barbers/luis.webp",
  service: "Corte + barba",
  priceCOP: 35000,
  clientName: "Mateo Pérez",
  clientPhone: "3001234567",
  start: "2026-12-16T10:00:00-05:00",
  end: "2026-12-16T10:50:00-05:00",
  status: "booked",
};

/** Todo el texto del árbol, para revisar qué dice la tarjeta sin mirar la imagen. */
function textOf(node: unknown): string {
  if (typeof node === "string" || typeof node === "number") return String(node);
  if (Array.isArray(node)) return node.map(textOf).join(" ");
  if (node && typeof node === "object" && "props" in node) return textOf((node as { props: { children?: unknown } }).props.children);
  return "";
}

/** Alto y ancho de un PNG: están en el encabezado IHDR (bytes 16–23). */
const pngSize = (png: Buffer) => ({ width: png.readUInt32BE(16), height: png.readUInt32BE(20) });

describe("contenido de la tarjeta", () => {
  test("lleva título, nombre, hora, día, servicio, barbero, duración, precio y código", () => {
    const text = textOf(bookingCardTree(cita, shop));
    for (const expected of ["Filo Barber Club", "Cita", "agendada", "Te esperamos, Mateo", "10:00", "a. m.", "Miércoles 16 de diciembre",
      "Hasta las 10:50 a. m.", "Corte + barba", "Luis", "50 min", "$35.000", "Código A005"]) {
      expect(text).toContain(expected);
    }
  });

  test("sin nombre de perfil no dice 'Te esperamos, Cliente'", () => {
    expect(textOf(bookingCardTree({ ...cita, clientName: FALLBACK_CLIENT_NAME }, shop))).not.toContain("Te esperamos");
  });

  test("usa la foto del barbero (con tilde en el nombre: Andrés → andres.jpg)", () => {
    const tree = JSON.stringify(bookingCardTree({ ...cita, barber: "Andrés" }, shop));
    expect(tree).toContain("data:image/jpeg;base64,");
  });

  test("barbero sin foto: muestra su inicial en vez de romperse", () => {
    const tree = bookingCardTree({ ...cita, barber: "Zoe" }, shop);
    expect(JSON.stringify(tree)).not.toContain("data:image/jpeg");
    expect(textOf(tree)).toContain("Z");
  });
});

describe("renderBookingCard", () => {
  // La primera vez carga fuentes y el motor de layout (WASM): puede tardar unos segundos.
  test("devuelve un PNG de 1080×1350 que pesa menos de 1 MB", async () => {
    const png = await renderBookingCard(cita, shop);
    expect(png.subarray(0, 8)).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    expect(pngSize(png)).toEqual({ width: CARD_WIDTH, height: CARD_HEIGHT });
    expect(png.length).toBeLessThan(1024 * 1024);
  }, 30_000);
});

describe("foto del barbero (fase 5c)", () => {
  const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  const WEBP = Buffer.concat([Buffer.from("RIFF"), Buffer.alloc(4), Buffer.from("WEBPVP8 ")]);
  const fakeFetch = (body: Buffer, status = 200) => (async () => new Response(new Uint8Array(body), { status })) as unknown as typeof fetch;
  const demoPhoto = () => loadBarberPhoto({ barber: "Luis", barberPhotoUrl: null });

  test("usa la foto subida (https) si es JPEG", async () => {
    const photo = await loadBarberPhoto({ barber: "Luis", barberPhotoUrl: "https://media.test/s/barbers/luis-1.jpg" }, fakeFetch(JPEG));
    expect(photo).toBe(`data:image/jpeg;base64,${JPEG.toString("base64")}`);
  });

  test("WebP, error o URL de la demo → la foto de assets por nombre", async () => {
    const porNombre = await demoPhoto();
    expect(await loadBarberPhoto({ barber: "Luis", barberPhotoUrl: "https://media.test/x.webp" }, fakeFetch(WEBP))).toBe(porNombre);
    expect(await loadBarberPhoto({ barber: "Luis", barberPhotoUrl: "https://media.test/x.jpg" }, fakeFetch(JPEG, 404))).toBe(porNombre);
    expect(await loadBarberPhoto({ barber: "Luis", barberPhotoUrl: "/img/barbers/luis.webp" })).toBe(porNombre);
  });
});
