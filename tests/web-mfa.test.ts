// Lógica de la verificación en dos pasos del panel (web/src/panel/mfa.ts), sin navegador ni React.

import {
  formatWait,
  groupSecret,
  isMfaRequired,
  isSessionExpired,
  isTooManyRequests,
  mfaErrorView,
  normalizeCode,
  parseRetryAfter,
  recoveryCodesText,
} from "../web/src/panel/mfa";

const apiErr = (status: number, code: string, extra: { retryAfterSec?: number; message?: string } = {}) => ({
  status,
  code,
  message: extra.message ?? `mensaje ${code}`,
  retryAfterSec: extra.retryAfterSec,
});

describe("normalizeCode", () => {
  it("acepta 6 dígitos con espacios", () => {
    expect(normalizeCode(" 123 456 ")).toEqual({ code: "123456", kind: "app" });
  });
  it("acepta un código de recuperación en cualquier forma y lo deja con guiones", () => {
    expect(normalizeCode("abcd efgh jklm")).toEqual({ code: "ABCD-EFGH-JKLM", kind: "recovery" });
    expect(normalizeCode("ABCD-EFGH-JKLM")).toEqual({ code: "ABCD-EFGH-JKLM", kind: "recovery" });
  });
  it("rechaza lo que no es ni uno ni otro", () => {
    for (const bad of ["", "12345", "1234567", "abc", "ABCD-EFGH-JKL1", "ABCD-EFGH-JKLM-N"]) expect(normalizeCode(bad)).toBeNull();
  });
});

describe("isMfaRequired", () => {
  const challenge = "a".repeat(43);
  it("reconoce la respuesta con reto", () => {
    expect(isMfaRequired({ mfaRequired: true, challenge })).toBe(true);
  });
  it("una respuesta de dueño no es reto", () => {
    expect(isMfaRequired({ id: "x", name: "y", email: "z", shops: [] })).toBe(false);
    expect(isMfaRequired({ mfaRequired: true, challenge: "corto" })).toBe(false);
    expect(isMfaRequired(null)).toBe(false);
  });
});

describe("parseRetryAfter y formatWait", () => {
  it("segundos o fecha HTTP", () => {
    expect(parseRetryAfter("120")).toBe(120);
    const now = Date.parse("2026-12-25T12:00:00Z");
    expect(parseRetryAfter("Fri, 25 Dec 2026 12:01:30 GMT", now)).toBe(90);
    expect(parseRetryAfter("Fri, 25 Dec 2026 11:00:00 GMT", now)).toBe(0);
  });
  it("sin cabecera o mal formada: null", () => {
    expect(parseRetryAfter(null)).toBeNull();
    expect(parseRetryAfter("pronto")).toBeNull();
  });
  it("formatea la espera", () => {
    expect(formatWait(45)).toBe("45 s");
    expect(formatWait(61)).toBe("2 min");
    expect(formatWait(900)).toBe("15 min");
  });
});

describe("solo UNAUTHENTICATED cierra la sesión", () => {
  it("401 UNAUTHENTICATED sí", () => {
    expect(isSessionExpired(apiErr(401, "UNAUTHENTICATED"))).toBe(true);
    expect(mfaErrorView(apiErr(401, "UNAUTHENTICATED"), "disable").sessionExpired).toBe(true);
  });
  it.each(["MFA_INVALID_CODE", "MFA_CHALLENGE_EXPIRED", "INVALID_CREDENTIALS"])("401 %s no", (code) => {
    expect(isSessionExpired(apiErr(401, code))).toBe(false);
    expect(mfaErrorView(apiErr(401, code), "disable").sessionExpired).toBeUndefined();
  });
  it("un error que no es de la API tampoco", () => {
    expect(isSessionExpired(new Error("red"))).toBe(false);
  });
});

describe("mfaErrorView", () => {
  it("429 TOO_MANY_ATTEMPTS y RATE_LIMITED se tratan igual, con Retry-After", () => {
    for (const code of ["TOO_MANY_ATTEMPTS", "RATE_LIMITED"]) {
      const e = apiErr(429, code, { retryAfterSec: 120 });
      expect(isTooManyRequests(e)).toBe(true);
      expect(mfaErrorView(e, "login")).toMatchObject({ waitSec: 120, field: "form" });
      expect(mfaErrorView(e, "login").message).toContain("2 min");
    }
  });
  it("429 sin Retry-After espera un minuto", () => {
    expect(mfaErrorView(apiErr(429, "RATE_LIMITED"), "enable").waitSec).toBe(60);
  });
  it("código inválido al desactivar: pide esperar al siguiente código", () => {
    const v = mfaErrorView(apiErr(401, "MFA_INVALID_CODE"), "disable");
    expect(v.field).toBe("code");
    expect(v.message).toContain("espera al siguiente código");
  });
  it("contraseña mala va al campo de contraseña", () => {
    expect(mfaErrorView(apiErr(403, "WRONG_PASSWORD"), "setup")).toMatchObject({ field: "password" });
  });
  it("reto vencido: volver a correo y contraseña", () => {
    expect(mfaErrorView(apiErr(401, "MFA_CHALLENGE_EXPIRED"), "login").restart).toBe(true);
  });
  it.each(["MFA_ALREADY_ENABLED", "MFA_NOT_ENABLED"])("409 %s: vuelve a consultar el estado", (code) => {
    expect(mfaErrorView(apiErr(409, code), "enable").refreshStatus).toBe(true);
  });
  it("503: no disponible", () => {
    expect(mfaErrorView(apiErr(503, "MFA_UNAVAILABLE"), "setup").message).toContain("no está disponible");
    expect(mfaErrorView(apiErr(503, "UNKNOWN"), "setup").message).toContain("no está disponible");
  });
  it("sin conexión", () => {
    expect(mfaErrorView(new TypeError("Failed to fetch"), "login").message).toContain("internet");
  });
});

describe("formato", () => {
  it("agrupa la clave de 4 en 4", () => {
    expect(groupSecret("JBSWY3DPEHPK3PXP")).toBe("JBSW Y3DP EHPK 3PXP");
  });
  it("el texto copiado lleva todos los códigos", () => {
    const text = recoveryCodesText(["AAAA-BBBB-CCCC", "DDDD-EEEE-FFFF"]);
    expect(text).toContain("AAAA-BBBB-CCCC\nDDDD-EEEE-FFFF");
    expect(text).toContain("UNA sola vez");
  });
});
