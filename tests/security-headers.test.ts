// SEC-05: cabeceras de seguridad de la API y de la web.
import { readFileSync } from "node:fs";
import path from "node:path";
import express from "express";
import request from "supertest";
import { createApp } from "../src/api/app";

describe("API", () => {
  test.each(["/health", "/no-existe"])("%s responde con las cabeceras", async (url) => {
    const res = await request(createApp()).get(url);
    expect(res.headers["content-security-policy"]).toBe("default-src 'none'; frame-ancestors 'none'");
    expect(res.headers["x-frame-options"]).toBe("DENY");
    expect(res.headers["x-content-type-options"]).toBe("nosniff");
    expect(res.headers["referrer-policy"]).toBe("no-referrer");
    expect(res.headers["strict-transport-security"]).toContain("max-age=");
  });

  test("la cuenta y el panel no se guardan en caché", async () => {
    const app = createApp();
    expect((await request(app).get("/auth/me")).headers["cache-control"]).toBe("no-store");
    expect((await request(app).get("/panel/api/shops/filo/barbers")).headers["cache-control"]).toBe("no-store");
    expect((await request(app).get("/health")).headers["cache-control"]).toBeUndefined();
  });

  test("la página del simulador conserva su script, pero no se puede incrustar", async () => {
    const sim = express.Router();
    sim.get("/", (_req, res) => void res.send("ok"));
    const res = await request(createApp({ whatsappSimulator: sim })).get("/dev/whatsapp");
    expect(res.headers["content-security-policy"]).toBe("frame-ancestors 'none'");
  });
});

describe("web (vercel.json)", () => {
  const vercel = JSON.parse(readFileSync(path.join(__dirname, "..", "web", "vercel.json"), "utf8")) as {
    headers: Array<{ source: string; headers: Array<{ key: string; value: string }> }>;
  };
  const rule = vercel.headers.find((h) => h.headers.some((x) => x.key === "Content-Security-Policy"))!;
  const csp = rule.headers.find((x) => x.key === "Content-Security-Policy")!.value;

  test("no permite scripts externos ni en línea, ni que otra página incruste el sitio", () => {
    expect(csp).toContain("script-src 'self';");
    expect(csp).not.toContain("unsafe-");
    expect(csp).toContain("frame-ancestors 'none'");
  });

  test("no se aplica a /api (la página del simulador de la demo se sirve por ahí)", () => {
    const re = new RegExp(`^${rule.source}$`);
    expect(re.test("/panel/entrar")).toBe(true);
    expect(re.test("/")).toBe(true);
    expect(re.test("/api/dev/whatsapp")).toBe(false);
  });
});
