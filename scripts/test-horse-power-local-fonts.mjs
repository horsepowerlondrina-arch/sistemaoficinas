import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import express from "express";
import { chromium, expect } from "@playwright/test";

if (process.env.VERCEL) throw new Error("Fixture isolada: não execute em deployment.");
const config = JSON.parse(await readFile("vercel.json", "utf8"));
assert.equal(config.env.APP_ENV, "horse_power");
const host = [{ type: "host", value: "oficinahorsepower.com.br" }];
const matching = name => config.headers.flatMap(rule => rule.headers
  .filter(({ key }) => key.toLowerCase() === name)
  .map(({ value }) => ({ rule, value })));
const pageSource = "/((?!assets/plate-ocr-v7/worker\\.js$).*)";
const workerPath = "/assets/plate-ocr-v7/worker.js";
const allEnforced = matching("content-security-policy");
assert.equal(allEnforced.length, 2);
const worker = allEnforced.find(header => header.rule.source === workerPath);
assert.ok(worker);
assert.equal(worker.value, "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'none'");
const enforced = allEnforced.filter(header => header.rule.source !== workerPath);
assert.equal(enforced.length, 1, "Expected exactly one enforcing page CSP rule");
assert.equal(enforced[0].rule.source, pageSource);
assert.deepEqual(enforced[0].rule.has, host);
assert.equal(enforced[0].rule.missing, undefined);
const reports = matching("content-security-policy-report-only");
assert.equal(reports.length, 1);
assert.equal(reports[0].rule.source, pageSource);
assert.deepEqual(reports[0].rule.missing, host);
assert.equal(reports[0].rule.has, undefined);
const policy = enforced[0].value;
assert.equal(reports[0].value, policy);
const directives = Object.fromEntries(policy.split(";").map(s => s.trim().split(/\s+/))
  .map(([name, ...values]) => [name, values]));
assert.deepEqual(directives["script-src"], ["'self'"]);
assert.deepEqual(directives["object-src"], ["'none'"]);
assert.deepEqual(directives["frame-ancestors"], ["'none'"]);
assert.equal(matching("reporting-endpoints").length, 0);
assert.doesNotMatch(policy, /(?:^|;)\s*report-(?:to|uri)\s/);

const dist = resolve("dist");
const app = express();
app.use((req, res, next) => { res.set("Content-Security-Policy", req.path === workerPath ? worker.value : policy); next(); });
app.get("/sistema", (_req, res) => res.sendFile(resolve(dist, "app.html")));
app.get("/", (_req, res) => res.sendFile(resolve(dist, "site/index.html")));
app.get("/contato", (_req, res) => res.sendFile(resolve(dist, "site/contato.html")));
app.get("/privacidade", (_req, res) => res.sendFile(resolve(dist, "privacidade.html")));
app.get("/p/:token", (_req, res) => res.sendFile(resolve(dist, "client.html")));
app.get("/api/public/:token", (req, res) => {
  assert.equal(req.get("cookie"), undefined);
  if (req.params.token !== "link-fixture") return res.status(404).json({ error: "Link revogado ou indisponível." });
  return res.json({
    shop: { name: "Oficina Fictícia" }, customer: "Cliente fictício", vehicle: "Veículo fictício",
    number: 1024, status: "completed", entered_on: "2026-01-02",
    items: [{ kind: "service", name: "Revisão fictícia", price: 5000, quantity: 1 }],
  });
});
// Esta página existe só no teste local. O marcador inofensivo não deve rodar.
app.get("/csp-fixture", (_req, res) => res.type("html").send(
  '<!doctype html><meta charset="utf-8"><p id="marker">não executado</p>'
  + '<script>document.querySelector("#marker").textContent = "executado";</script>',
));
app.get(["/api/session", "/api/workspace"], (_req, res) =>
  res.status(401).json({ error: "Entre na sua conta para continuar." }),
);
app.use(express.static(dist, { index: false }));
const server = app.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = "http://127.0.0.1:" + server.address().port;
const workerResponse = await fetch(origin + workerPath);
assert.equal(workerResponse.status, 200);
assert.equal(workerResponse.headers.get("content-security-policy"), worker.value);
await workerResponse.arrayBuffer();
for (const filename of ["eng.traineddata.gz", "tesseract-core-lstm.wasm.js"]) {
  const response = await fetch(origin + "/assets/plate-ocr-v7/" + filename);
  assert.equal(response.status, 200, `Missing local OCR asset: ${filename}`);
  await response.arrayBuffer();
}
let browser;
try {
  browser = await chromium.launch();
  const context = await browser.newContext({ locale: "pt-BR", viewport: { width: 390, height: 844 }, serviceWorkers: "block" });
  const unexpected = [];
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    unexpected.push(url.origin);
    return route.abort();
  });
  await context.addInitScript(() => {
    window.cspViolations = [];
    addEventListener("securitypolicyviolation", event => window.cspViolations.push({ directive: event.effectiveDirective, mode: event.disposition }));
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
  assert.equal(responseHeaders["content-security-policy"], policy);
  assert.equal(responseHeaders["content-security-policy-report-only"], undefined);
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
  assert.deepEqual(await page.evaluate(() => window.cspViolations), []);
  for (const route of ["/", "/contato", "/privacidade"]) {
    const publicPage = await page.goto(origin + route);
    assert.equal(publicPage?.status(), 200);
    await expect(page).toHaveTitle(/Horse Power/i);
    if (route !== "/privacidade") {
      const menu = page.locator("[data-menu-toggle]");
      await expect(menu).toHaveAttribute("aria-expanded", "false");
      await menu.click();
      await expect(menu).toHaveAttribute("aria-expanded", "true");
      await page.keyboard.press("Escape");
      await expect(menu).toHaveAttribute("aria-expanded", "false");
      await expect(page.locator('script[type="application/ld+json"]')).not.toHaveCount(0);
    }
    assert.deepEqual(await page.evaluate(() => window.cspViolations), []);
  }
  await page.goto(origin + "/p/link-fixture");
  await expect(page.getByRole("heading", { name: "Oficina Fictícia" })).toBeVisible();
  await expect(page.getByText("Revisão fictícia", { exact: true })).toBeVisible();
  await page.evaluate(() => {
    window.printCalls = 0;
    window.print = () => { window.printCalls++; };
  });
  await page.getByRole("button", { name: "Imprimir / salvar PDF" }).click();
  assert.equal(await page.evaluate(() => window.printCalls), 1);
  const pdf = await page.pdf({ format: "A4" });
  assert.equal(pdf.subarray(0, 5).toString(), "%PDF-");
  assert.ok(pdf.length > 5000);
  assert.deepEqual(await page.evaluate(() => window.cspViolations), []);
  await page.goto(origin + "/p/link-revogado-fixture");
  await expect(page.getByText("Link revogado ou indisponível.")).toBeVisible();
  assert.deepEqual(await page.evaluate(() => window.cspViolations), []);

  await page.goto(origin + "/csp-fixture");
  await expect.poll(() => page.evaluate(() => window.cspViolations)).toContainEqual({
    directive: "script-src-elem", mode: "enforce",
  });
  await expect(page.locator("#marker")).toHaveText("não executado");
  assert.deepEqual(unexpected, []);
  assert.deepEqual(errors, []);
  console.log("AUD-21 HP: CSP em bloqueio restrita ao domínio oficial; fontes, site, links e PDF aprovados.");
} finally {
  await browser?.close();
  await new Promise((done, fail) => server.close(error => error ? fail(error) : done()));
}
