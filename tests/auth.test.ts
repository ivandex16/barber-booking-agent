// Fase 2 del plan SaaS: cuentas de dueño, sesiones con cookie y "olvidé mi contraseña".
// Con supertest.agent las cookies viajan entre peticiones, como en un navegador.

import request from "supertest";
import { createApp } from "../src/api/app";
import { LOGIN_EMAIL_CEILING, requestPasswordReset, resetPassword, slugify } from "../src/api/auth.service";
import { OwnerResponse } from "../src/api/contract";
import { pool, resetDb } from "../src/api/db";
import type { Mail } from "../src/api/mailer";
import { hashPassword, verifyPassword } from "../src/api/passwords";

const sent: Mail[] = [];
const app = createApp({ auth: { mailer: { send: async (m) => void sent.push(m) }, webUrl: "http://web.test" } });

const ANA = { name: "Ana Pérez", email: "Ana@Ejemplo.com", password: "una-clave-larga-1", shopName: "Barbería Norte" };

async function registrar(datos = ANA) {
  const agent = request.agent(app);
  const res = await agent.post("/auth/register").send(datos);
  return { agent, res };
}

beforeEach(async () => {
  await resetDb();
  sent.length = 0;
});

describe("contraseñas (scrypt)", () => {
  test("verifica la correcta y rechaza otra; la misma contraseña da hashes distintos (sal)", async () => {
    const a = await hashPassword("clave-de-prueba");
    const b = await hashPassword("clave-de-prueba");
    expect(a).toMatch(/^scrypt\$32768\$8\$1\$/);
    expect(a).not.toBe(b);
    expect(await verifyPassword("clave-de-prueba", a)).toBe(true);
    expect(await verifyPassword("clave-de-prueba!", a)).toBe(false);
    expect(await verifyPassword("clave-de-prueba", "basura")).toBe(false);
  });

  test("slug de la barbería: sin tildes ni símbolos", () => {
    expect(slugify("Barbería Los Ángeles #1")).toBe("barberia-los-angeles-1");
    expect(slugify("!!!")).toBe("barberia");
  });
});

describe("registro", () => {
  test("crea dueño + barbería, abre sesión con cookie httpOnly y /auth/me responde", async () => {
    const { agent, res } = await registrar();
    expect(res.status).toBe(201);
    const owner = OwnerResponse.parse(res.body); // cumple el contrato
    expect(owner).toMatchObject({ name: "Ana Pérez", email: "ana@ejemplo.com" }); // correo en minúsculas
    expect(owner.shops).toEqual([expect.objectContaining({ slug: "barberia-norte", name: "Barbería Norte", role: "owner" })]);

    const cookie = String(res.headers["set-cookie"]);
    expect(cookie).toContain("filo_panel=");
    expect(cookie).toContain("HttpOnly");
    expect(cookie).toContain("SameSite=Lax");

    const me = await agent.get("/auth/me");
    expect(me.status).toBe(200);
    expect(me.body.email).toBe("ana@ejemplo.com");
  });

  test("el mismo correo (con otras mayúsculas) no se registra dos veces", async () => {
    await registrar();
    const { res } = await registrar({ ...ANA, email: "ANA@ejemplo.com", shopName: "Otra" });
    expect(res.status).toBe(409);
    expect(res.body.error).toBe("EMAIL_TAKEN");
  });

  test("contraseña corta o correo inválido: 400", async () => {
    expect((await registrar({ ...ANA, password: "corta" })).res.status).toBe(400);
    expect((await registrar({ ...ANA, email: "no-es-correo" })).res.status).toBe(400);
  });

  test("dos barberías con el mismo nombre reciben slugs distintos", async () => {
    await registrar();
    const { res } = await registrar({ ...ANA, email: "beto@ejemplo.com" });
    expect(res.body.shops[0].slug).toBe("barberia-norte-2");
  });

  test("en la base no hay contraseñas ni tokens en claro", async () => {
    const { res } = await registrar();
    const token = /filo_panel=([^;]+)/.exec(String(res.headers["set-cookie"]))![1]!;
    const { rows: owners } = await pool.query(`SELECT password_hash FROM owners`);
    expect(owners[0].password_hash).not.toContain(ANA.password);
    const { rows: sessions } = await pool.query(`SELECT token_hash FROM owner_sessions`);
    expect(sessions[0].token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(sessions[0].token_hash).not.toBe(decodeURIComponent(token));
  });
});

describe("login", () => {
  test("correcto: abre sesión; el correo no distingue mayúsculas", async () => {
    await registrar();
    const agent = request.agent(app);
    const res = await agent.post("/auth/login").send({ email: "ANA@ejemplo.com ", password: ANA.password });
    expect(res.status).toBe(200);
    expect((await agent.get("/auth/me")).status).toBe(200);
  });

  test("contraseña mala y correo que no existe dan EXACTAMENTE la misma respuesta", async () => {
    await registrar();
    const mala = await request(app).post("/auth/login").send({ email: ANA.email, password: "otra-clave-larga" });
    const noExiste = await request(app).post("/auth/login").send({ email: "nadie@ejemplo.com", password: "otra-clave-larga" });
    expect(mala.status).toBe(401);
    expect(noExiste.status).toBe(401);
    expect(mala.body).toEqual(noExiste.body);
    expect(mala.headers["set-cookie"]).toBeUndefined();
  });

  test("tras 5 intentos fallidos se bloquea 15 min, incluso con la contraseña correcta; otro correo no se afecta", async () => {
    await registrar();
    await registrar({ ...ANA, email: "beto@ejemplo.com", shopName: "Beto" });
    for (let i = 0; i < 5; i++) {
      expect((await request(app).post("/auth/login").send({ email: ANA.email, password: "mala-mala-mala" })).status).toBe(401);
    }
    const bloqueado = await request(app).post("/auth/login").send({ email: ANA.email, password: ANA.password });
    expect(bloqueado.status).toBe(429);
    expect(bloqueado.body.error).toBe("TOO_MANY_ATTEMPTS");
    expect(Number(bloqueado.headers["retry-after"])).toBeGreaterThan(800);
    expect((await request(app).post("/auth/login").send({ email: "beto@ejemplo.com", password: ANA.password })).status).toBe(200);
  });

  describe("bloqueo por correo + IP (SEC-03a)", () => {
    const intento = (ip: string, email: string, password: string) =>
      request(app).post("/auth/login").set("X-Forwarded-For", ip).send({ email, password });

    test("un extraño que se equivoca 5 veces se bloquea él, no el dueño: el dueño entra desde su IP", async () => {
      await registrar();
      for (let i = 0; i < 5; i++) expect((await intento("9.9.9.9", ANA.email, "mala-mala-mala")).status).toBe(401);
      expect((await intento("9.9.9.9", ANA.email, "mala-mala-mala")).status).toBe(429);
      expect((await intento("9.9.9.9", ANA.email, ANA.password)).status).toBe(429); // ni acertando, desde la IP bloqueada
      expect((await intento("1.1.1.1", ANA.email, ANA.password)).status).toBe(200); // el dueño, desde otra IP, entra
    });

    test("rotar IP no sirve: pasado el techo por correo, el login de ese correo se cierra desde cualquier IP", async () => {
      await registrar();
      for (let i = 0; i < LOGIN_EMAIL_CEILING; i++) expect((await intento(`10.0.0.${i + 1}`, ANA.email, "mala-mala-mala")).status).toBe(401);
      const cerrado = await intento("1.1.1.1", ANA.email, ANA.password);
      expect(cerrado.status).toBe(429);
      expect(Number(cerrado.headers["retry-after"])).toBeGreaterThan(0);
    }, 60_000); // 30 hashes scrypt: con toda la suite en paralelo pasa de los 5 s de Jest

    test("restablecer la contraseña por correo es la salida: limpia los fallos de todas las IP", async () => {
      await registrar();
      for (let i = 0; i < LOGIN_EMAIL_CEILING; i++) await intento(`10.0.0.${i + 1}`, ANA.email, "mala-mala-mala");
      expect((await intento("1.1.1.1", ANA.email, ANA.password)).status).toBe(429);
      const reset = await requestPasswordReset(ANA.email);
      expect((await resetPassword(reset!.token, "clave-nueva-larga-9")).ok).toBe(true);
      expect((await intento("1.1.1.1", ANA.email, "clave-nueva-larga-9")).status).toBe(200);
    }, 60_000);

    test("un correo con el separador interno no sirve para inflar los fallos de otro", async () => {
      await registrar();
      for (let i = 0; i < 6; i++) await intento("9.9.9.9", `${ANA.email}\u0001inventado`, "mala-mala-mala");
      const { rows } = await pool.query(`SELECT count(*)::int AS n FROM login_failures`);
      expect(rows[0].n).toBe(0);
      expect((await intento("1.1.1.1", ANA.email, ANA.password)).status).toBe(200);
    });
  });

  test("un login correcto borra los fallos anteriores", async () => {
    await registrar();
    for (let i = 0; i < 4; i++) await request(app).post("/auth/login").send({ email: ANA.email, password: "mala-mala-mala" });
    expect((await request(app).post("/auth/login").send({ email: ANA.email, password: ANA.password })).status).toBe(200);
    const { rows } = await pool.query(`SELECT count(*)::int AS n FROM login_failures`);
    expect(rows[0].n).toBe(0);
  });
});

describe("sesión", () => {
  test("sin cookie, con una inventada o vencida: 401", async () => {
    const { agent } = await registrar();
    expect((await request(app).get("/auth/me")).status).toBe(401);
    expect((await request(app).get("/auth/me").set("Cookie", "filo_panel=inventada")).status).toBe(401);
    await pool.query(`UPDATE owner_sessions SET created_at = now() - interval '31 days', expires_at = now() - interval '1 day'`);
    expect((await agent.get("/auth/me")).status).toBe(401);
  });

  test("logout borra la sesión: la cookie vieja ya no sirve aunque alguien la haya copiado", async () => {
    const { agent, res } = await registrar();
    const copiada = /filo_panel=[^;]+/.exec(String(res.headers["set-cookie"]))![0];
    const out = await agent.post("/auth/logout");
    expect(out.status).toBe(204);
    expect(String(out.headers["set-cookie"])).toContain("Max-Age=0");
    expect((await request(app).get("/auth/me").set("Cookie", copiada)).status).toBe(401);
  });

  test("detrás de HTTPS (Render/Vercel) la cookie es Secure", async () => {
    const res = await request(app).post("/auth/register").set("X-Forwarded-Proto", "https").send(ANA);
    expect(String(res.headers["set-cookie"])).toContain("Secure");
  });
});

describe("panel: solo mis barberías", () => {
  test("veo la mía; la de otro dueño responde 404 (como si no existiera)", async () => {
    const ana = await registrar();
    const beto = await registrar({ ...ANA, email: "beto@ejemplo.com", shopName: "Barbería Sur" });
    expect((await ana.agent.get("/panel/api/shops/barberia-norte")).body).toMatchObject({ slug: "barberia-norte", role: "owner" });
    expect((await beto.agent.get("/panel/api/shops/barberia-norte")).status).toBe(404);
    expect((await request(app).get("/panel/api/shops/barberia-norte")).status).toBe(401);
  });
});

describe("olvidé mi contraseña", () => {
  test("misma respuesta exista o no el correo; solo se envía correo si existe", async () => {
    await registrar();
    const existe = await request(app).post("/auth/password/forgot").send({ email: ANA.email });
    const noExiste = await request(app).post("/auth/password/forgot").send({ email: "nadie@ejemplo.com" });
    expect(existe.status).toBe(200);
    expect(existe.body).toEqual(noExiste.body);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.to).toBe("ana@ejemplo.com");
    expect(sent[0]!.text).toMatch(/http:\/\/web\.test\/panel\/restablecer\?t=[A-Za-z0-9_-]{43}/);
  });

  test("el enlace cambia la contraseña, sirve una sola vez y cierra todas las sesiones", async () => {
    const { agent } = await registrar();
    await request(app).post("/auth/password/forgot").send({ email: ANA.email });
    const token = /t=([A-Za-z0-9_-]{43})/.exec(sent[0]!.text)![1]!;

    const nueva = "otra-clave-muy-larga";
    expect((await request(app).post("/auth/password/reset").send({ token, password: nueva })).status).toBe(200);
    expect((await agent.get("/auth/me")).status).toBe(401); // la sesión anterior se cerró
    expect((await request(app).post("/auth/login").send({ email: ANA.email, password: ANA.password })).status).toBe(401);
    expect((await request(app).post("/auth/login").send({ email: ANA.email, password: nueva })).status).toBe(200);

    const otraVez = await request(app).post("/auth/password/reset").send({ token, password: "y-otra-clave-mas" });
    expect(otraVez.status).toBe(400);
    expect(otraVez.body.error).toBe("INVALID_RESET_TOKEN");
  });

  test("un enlace vencido no sirve", async () => {
    await registrar();
    await request(app).post("/auth/password/forgot").send({ email: ANA.email });
    const token = /t=([A-Za-z0-9_-]{43})/.exec(sent[0]!.text)![1]!;
    await pool.query(`UPDATE password_resets SET created_at = now() - interval '2 hours', expires_at = now() - interval '1 hour'`);
    expect((await request(app).post("/auth/password/reset").send({ token, password: "otra-clave-muy-larga" })).status).toBe(400);
  });
});
