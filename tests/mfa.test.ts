// Verificación en dos pasos (SEC-03b): TOTP, códigos de recuperación y el login en dos pasos.

import request from "supertest";
import { createApp } from "../src/api/app";
import { requestPasswordReset, resetPassword } from "../src/api/auth.service";
import { MfaEnableResponse, MfaRequiredResponse, MfaSetupResponse, MfaStatusResponse } from "../src/api/contract";
import { pool, resetDb } from "../src/api/db";
import { verifyMfaChallenge } from "../src/api/mfa.service";
import { base32Decode, base32Encode, matchTotp, totpCode, totpStep } from "../src/api/totp";

jest.setTimeout(30_000); // varios hashes scrypt por prueba

const app = createApp({ auth: { mailer: { send: async () => {} }, webUrl: "http://web.test" } });
const ANA = { name: "Ana Pérez", email: "ana@ejemplo.com", password: "una-clave-larga-1", shopName: "Barbería Norte" };

const previousKey = process.env.MFA_KEY;
beforeEach(async () => {
  process.env.MFA_KEY = "llave-solo-de-pruebas-0123456789-abcdef";
  await resetDb();
});
afterAll(() => {
  if (previousKey === undefined) delete process.env.MFA_KEY;
  else process.env.MFA_KEY = previousKey;
});

const code = (secret: string, ahead = 0) => totpCode(secret, totpStep(new Date()) + ahead);
const login = (password = ANA.password) => request(app).post("/auth/login").send({ email: ANA.email, password });
const verify = (challenge: string, c: string) => request(app).post("/auth/mfa/verify").send({ challenge, code: c });
const challengeFor = async () => MfaRequiredResponse.parse((await login()).body).challenge;

async function registrar() {
  const agent = request.agent(app);
  await agent.post("/auth/register").send(ANA).expect(201);
  return agent;
}

async function conMfa() {
  const agent = await registrar();
  const setup = MfaSetupResponse.parse((await agent.post("/auth/mfa/setup").send({ password: ANA.password }).expect(200)).body);
  const enabled = MfaEnableResponse.parse((await agent.post("/auth/mfa/enable").send({ code: code(setup.secret) }).expect(200)).body);
  return { agent, secret: setup.secret, recovery: enabled.recoveryCodes };
}

describe("TOTP (RFC 6238)", () => {
  const secret = base32Encode(Buffer.from("12345678901234567890"));

  test("da los valores del RFC (sus 6 últimos dígitos)", () => {
    for (const [seconds, expected] of [
      [59, "287082"],
      [1111111109, "081804"],
      [1234567890, "005924"],
      [2000000000, "279037"],
    ] as const) {
      expect(totpCode(secret, totpStep(new Date(seconds * 1000)))).toBe(expected);
    }
    expect(base32Decode(secret).toString()).toBe("12345678901234567890");
  });

  test("acepta un paso de desfase hacia cada lado y no más", () => {
    const now = new Date(1111111109 * 1000);
    const step = totpStep(now);
    for (const d of [-1, 0, 1]) expect(matchTotp(secret, totpCode(secret, step + d), now)).toBe(step + d);
    for (const d of [-2, 2]) expect(matchTotp(secret, totpCode(secret, step + d), now)).toBeNull();
    expect(matchTotp(secret, "abc123", now)).toBeNull();
  });
});

describe("activar", () => {
  test("pide la contraseña: una sesión sola no basta", async () => {
    const agent = await registrar();
    const res = await agent.post("/auth/mfa/setup").send({ password: "no-es-mi-clave" });
    expect(res.status).toBe(403);
    expect(res.body.error).toBe("WRONG_PASSWORD");
    await request(app).post("/auth/mfa/setup").send({ password: ANA.password }).expect(401);
  });

  test("sin MFA_KEY responde 503 y el login normal sigue igual", async () => {
    const agent = await registrar();
    delete process.env.MFA_KEY;
    expect((await agent.post("/auth/mfa/setup").send({ password: ANA.password })).status).toBe(503);
    expect(MfaStatusResponse.parse((await agent.get("/auth/mfa")).body)).toMatchObject({ available: false, enabled: false });
    expect((await login()).headers["set-cookie"]).toBeDefined();
  });

  test("hasta confirmar el primer código no se exige; el secreto queda cifrado", async () => {
    const agent = await registrar();
    const { secret, otpauthUrl } = (await agent.post("/auth/mfa/setup").send({ password: ANA.password })).body;
    expect(otpauthUrl).toContain(`secret=${secret}`);
    const { rows } = await pool.query(`SELECT secret_encrypted AS s FROM owner_mfa`);
    expect(rows[0].s).toMatch(/^v1\./);
    expect(rows[0].s).not.toContain(secret);
    expect((await login()).headers["set-cookie"]).toBeDefined();
    const malo = await agent.post("/auth/mfa/enable").send({ code: code(secret, 5) });
    expect(malo.status).toBe(401);
  });

  test("al confirmar entrega 10 códigos (guardados con hash), cierra las otras sesiones y no deja volver a empezar", async () => {
    const otra = request.agent(app);
    const agent = await registrar();
    await otra.post("/auth/login").send({ email: ANA.email, password: ANA.password }).expect(200);
    const { secret } = (await agent.post("/auth/mfa/setup").send({ password: ANA.password })).body;
    const res = await agent.post("/auth/mfa/enable").send({ code: code(secret) }).expect(200);
    expect(res.body.recoveryCodes).toHaveLength(10);
    const { rows } = await pool.query(`SELECT code_hash FROM mfa_recovery_codes`);
    expect(rows.map((r) => r.code_hash)).not.toContain(res.body.recoveryCodes[0]);
    await agent.get("/auth/me").expect(200);
    await otra.get("/auth/me").expect(401);
    expect((await agent.post("/auth/mfa/setup").send({ password: ANA.password })).status).toBe(409);
    expect((await agent.get("/auth/mfa")).body).toEqual({ available: true, enabled: true, recoveryCodesLeft: 10 });
  });
});

describe("login en dos pasos", () => {
  test("la contraseña sola no crea sesión; con el código sí, y el reto no sirve dos veces", async () => {
    const { secret } = await conMfa();
    const paso1 = await login();
    expect(paso1.status).toBe(200);
    expect(paso1.headers["set-cookie"]).toBeUndefined();
    const { challenge } = MfaRequiredResponse.parse(paso1.body);
    const paso2 = await verify(challenge, code(secret, 1));
    expect(paso2.status).toBe(200);
    expect(paso2.headers["set-cookie"]![0]).toContain("filo_panel=");
    const repetido = await verify(challenge, code(secret, 1));
    expect(repetido.body.error).toBe("MFA_CHALLENGE_EXPIRED");
  });

  test("un código ya usado no sirve otra vez", async () => {
    const { secret } = await conMfa();
    const usado = code(secret, 1);
    await verify(await challengeFor(), usado).expect(200);
    const res = await verify(await challengeFor(), usado);
    expect(res.status).toBe(401);
    expect(res.body.error).toBe("MFA_INVALID_CODE");
  });

  test("el reto vence a los 5 minutos", async () => {
    const { secret } = await conMfa();
    const challenge = await challengeFor();
    const tarde = new Date(Date.now() + 6 * 60_000);
    const res = await verifyMfaChallenge(challenge, totpCode(secret, totpStep(tarde)), "1.1.1.1", tarde);
    expect(res).toMatchObject({ ok: false, code: "MFA_CHALLENGE_EXPIRED" });
  });

  test("un código de recuperación entra una sola vez, escrito sin guiones y en minúsculas", async () => {
    const { agent, recovery } = await conMfa();
    const escrito = recovery[0]!.replace(/-/g, "").toLowerCase();
    await verify(await challengeFor(), escrito).expect(200);
    expect((await verify(await challengeFor(), recovery[0]!)).status).toBe(401);
    expect((await agent.get("/auth/mfa")).body.recoveryCodesLeft).toBe(9);
  });

  test("5 códigos malos bloquean el segundo paso, aunque luego venga el bueno y aunque pida otro reto", async () => {
    const { secret } = await conMfa();
    const challenge = await challengeFor();
    for (let i = 0; i < 5; i++) expect((await verify(challenge, code(secret, 10))).status).toBe(401);
    const res = await verify(await challengeFor(), code(secret, 1));
    expect(res.status).toBe(429);
    expect(Number(res.headers["retry-after"])).toBeGreaterThan(0);
  });

  test("restablecer la contraseña NO apaga el MFA y anula los retos pendientes", async () => {
    const { secret } = await conMfa();
    const viejo = await challengeFor();
    const reset = await requestPasswordReset(ANA.email);
    expect((await resetPassword(reset!.token, "clave-nueva-larga-9")).ok).toBe(true);
    expect((await verify(viejo, code(secret, 1))).body.error).toBe("MFA_CHALLENGE_EXPIRED");
    expect((await login("clave-nueva-larga-9")).body.mfaRequired).toBe(true);
  });
});

describe("desactivar", () => {
  test("exige contraseña y código; después el login vuelve a ser de un paso", async () => {
    const { agent, recovery } = await conMfa();
    const sinClave = await agent.post("/auth/mfa/disable").send({ password: "no-es-mi-clave", code: recovery[0] });
    expect(sinClave.status).toBe(403);
    const sinCodigo = await agent.post("/auth/mfa/disable").send({ password: ANA.password, code: "000000000000" });
    expect(sinCodigo.status).toBe(401);
    await agent.post("/auth/mfa/disable").send({ password: ANA.password, code: recovery[0] }).expect(204);
    expect((await login()).headers["set-cookie"]).toBeDefined();
    expect((await agent.post("/auth/mfa/disable").send({ password: ANA.password, code: recovery[1] })).status).toBe(409);
  });
});

test("app_user (las consultas por barbería) no puede leer las tablas de MFA", async () => {
  for (const table of ["owner_mfa", "mfa_recovery_codes", "mfa_challenges"]) {
    const { rows } = await pool.query(`SELECT has_table_privilege('app_user', $1, 'SELECT') AS can`, [table]);
    expect(rows[0].can).toBe(false);
  }
});
