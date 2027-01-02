import { touchArea } from "../web/src/panel/dayLayout";

const short = { start: 60, end: 70 };
const area = (...neighbors: typeof short[]) => touchArea(short, [short, ...neighbors], 0, 120);

test("10 min: botón centrado de 24 px, dibujo de 10 px en su hora", () => {
  expect(area()).toEqual({ top: 66, height: 24, offset: 7, cardHeight: 10 });
});

test("con una vecina larga pegada, crece solo hacia el lado libre", () => {
  expect(area({ start: 30, end: 60 })).toMatchObject({ height: 24, offset: 0 });
  expect(area({ start: 70, end: 100 })).toMatchObject({ height: 24, offset: 14 });
});

test("cada lado respeta la mitad del hueco incluso con citas desordenadas", () => {
  expect(area({ start: 80, end: 110 }, { start: 30, end: 60 })).toMatchObject({ height: 16, offset: 0 });
  expect(area({ start: 70, end: 100 }, { start: 20, end: 50 })).toMatchObject({ height: 16, offset: 6 });
});

test("dos cortas contiguas conservan sus áreas originales", () => {
  const next = { start: 70, end: 80 };
  expect(area(next)).toMatchObject({ height: 10, offset: 0 });
  expect(touchArea(next, [short, next], 0, 120)).toMatchObject({ height: 10, offset: 0 });
});

test("los límites del día desplazan la zona extra al lado libre", () => {
  expect(touchArea(short, [short], 60, 120)).toMatchObject({ top: 0, height: 24, offset: 1 });
  expect(touchArea(short, [short], 0, 70)).toMatchObject({ top: 60, height: 24, offset: 13 });
});

test("20 min: los 22 px visibles reciben un píxel extra por lado", () => {
  expect(touchArea({ start: 60, end: 80 }, [], 0, 120)).toEqual({ top: 72, height: 24, offset: 1, cardHeight: 22 });
});

test("una tarjeta de más de 24 px no cambia", () => {
  expect(touchArea({ start: 60, end: 90 }, [], 0, 120)).toEqual({ top: 73, height: 34, offset: 0, cardHeight: 34 });
});
