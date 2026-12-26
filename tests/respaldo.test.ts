// SEC-07: cifrado de las copias y lectura de la cadena de conexión.
import { decryptBackup, encryptBackup, pgEnv, type Backup } from "../scripts/respaldo-lib";

const PASS = "una clave larga de prueba";
const backup: Backup = { counts: { shops: 2 }, takenAt: "2026-01-01T00:00:00.000Z", source: "local/prueba", dump: Buffer.from("datos\nsecretos\n") };

test("se descifra igual, y el archivo no deja ver nada", () => {
  const file = encryptBackup(backup, PASS);
  expect(file.toString("latin1")).not.toContain("secretos");
  expect(file.toString("latin1")).not.toContain("shops");
  expect(decryptBackup(file, PASS)).toEqual(backup);
  expect(encryptBackup(backup, PASS).equals(file)).toBe(false); // sal e IV nuevos cada vez
});

test("clave mala, archivo alterado, cortado o ajeno: se rechaza", () => {
  const file = encryptBackup(backup, PASS);
  const altered = Buffer.from(file);
  altered[altered.length - 1]! ^= 1;
  expect(() => decryptBackup(file, "otra clave distinta")).toThrow("clave no es correcta");
  expect(() => decryptBackup(altered, PASS)).toThrow("dañado");
  expect(() => decryptBackup(file.subarray(0, file.length - 4), PASS)).toThrow("dañado");
  expect(() => decryptBackup(Buffer.from("otra cosa"), PASS)).toThrow("no es una copia");
});

test("no cifra con una clave corta", () => {
  expect(() => encryptBackup(backup, "corta")).toThrow("al menos");
});

test("de la URL de Neon salen las variables, con la conexión directa", () => {
  expect(pgEnv("postgresql://due%C3%B1o:c%40ve@ep-x-123-pooler.us-east-2.aws.neon.tech/neondb?sslmode=require")).toEqual({
    PGHOST: "ep-x-123.us-east-2.aws.neon.tech",
    PGPORT: "5432",
    PGUSER: "dueño",
    PGPASSWORD: "c@ve",
    PGDATABASE: "neondb",
    PGSSLMODE: "require",
  });
});
