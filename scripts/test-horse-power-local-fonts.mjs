import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import express from "express";
import { chromium, expect } from "@playwright/test";

if (process.env.VERCEL) throw new Error("Fixture isolada: não execute em deployment.");
const config = JSON.parse(await readFile("vercel.json", "utf8"));
assert.equal(config.env.APP_ENV, "horse_power");
const headers = config.headers.flatMap(({ headers }) => headers);
assert.equal(headers.filter(({ key }) => key.toLowerCase() === "content-security-policy").length, 0);
const reportOnly = headers.filter(({ key }) => key.toLowerCase() === "content-security-policy-report-only");
assert.equal(reportOnly.length, 1, "A Horse Power deve continuar em modo de relatório");
const policy = reportOnly[0].value;
assert.doesNotMatch(policy, /(?:^|;)\s*report-(?:to|uri)\s/);

const dist = resolve("dist");
const app = express();
app.use((_req, res, next) => { res.set("Content-Security-Policy-Report-Only", policy); next(); });
app.get("/sistema", (_req, res) => res.sendFile(resolve(dist, "app.html")));
app.get("/", (_req, res) => res.sendFile(resolve(dist, "site/index.html")));
app.get("/contato", (_req, res) => res.sendFile(resolve(dist, "site/contato.html")));
app.get(["/api/session", "/api/workspace"], (_req, res) =>
  res.status(401).json({ error: "Entre na sua conta para continuar." }),
);
app.use(express.static(dist, { index: false }));
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;
let browser;
try {
  browser = await chromium.launch();
  const context = await browser.newContext({ locale: "pt-BR", serviceWorkers: "block" });
  const unexpected = [];
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    unexpected.push(url.origin);
    return route.abort();
  });
  await context.addInitScript(() => {
    window.fontViolations = [];
    addEventListener("securitypolicyviolation", event => window.fontViolations.push(event.effectiveDirective));
  });
  const page = await context.newPage();
  const fonts = [];
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.on("response", response => {
    if (response.request().resourceType() === "font")
      fonts.push({ url: new URL(response.url()), ok: response.ok() });
  });
  const response = await page.goto(origin + "/sistema");
  const responseHeaders = await response.allHeaders();
  assert.equal(responseHeaders["content-security-policy-report-only"], policy);
  assert.equal(responseHeaders["content-security-policy"], undefined);
  await expect(page.locator('input[type="password"]')).toBeVisible();
  for (const family of ["DM Sans Variable", "Manrope Variable"]) {
    const loaded = await page.evaluate(async font => {
      const faces = await document.fonts.load('600 16px "' + font + '"', "Horse Power · Revisão de peças");
      return faces.some(face => face.status === "loaded" && face.family.replaceAll('"', "") === font);
    }, family);
    assert.ok(loaded, family + " não carregou");
  }
  for (const slug of ["dm-sans", "manrope"])
    assert.ok(fonts.some(({ url, ok }) => ok && url.origin === origin && new RegExp("/assets/" + slug + "-[^/]+\\.woff2$").test(url.pathname)));
  assert.deepEqual(await page.evaluate(() => window.fontViolations), []);
  for (const route of ["/", "/contato"]) {
    const publicPage = await page.goto(origin + route);
    assert.equal(publicPage?.status(), 200);
    await expect(page).toHaveTitle(/Horse Power/);
    assert.deepEqual(await page.evaluate(() => window.fontViolations.filter(type => /font|style/.test(type))), []);
  }
  assert.deepEqual(unexpected, []);
  assert.deepEqual(errors, []);
  console.log("AUD-21 HP: fontes locais carregadas; site e sistema sem avisos de fontes sob CSP em modo de relatório.");
} finally {
  await browser?.close();
  await new Promise((done, fail) => server.close(error => error ? fail(error) : done()));
}
