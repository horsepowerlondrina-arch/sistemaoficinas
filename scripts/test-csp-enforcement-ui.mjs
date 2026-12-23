import assert from "node:assert/strict";
import { once } from "node:events";
import { readFile, mkdir } from "node:fs/promises";
import { createServer } from "node:http";
import { resolve } from "node:path";
import express from "express";
import { chromium, expect } from "@playwright/test";

// Use the built app and the actual Vercel policy, but no remote hosts or credentials.
const testHost = "osdrive.com.br";
const hostCondition = [{ type: "host", value: testHost }];
const config = JSON.parse(await readFile("vercel.json", "utf8"));
const matchingHeaders = (name) => config.headers.flatMap(rule => rule.headers
  .filter(header => header.key.toLowerCase() === name.toLowerCase())
  .map(header => ({ rule, value: header.value })));

const pageSource = "/((?!assets/plate-ocr-v7/worker\\.js$).*)";
const workerPath = "/assets/plate-ocr-v7/worker.js";
const allEnforced = matchingHeaders("Content-Security-Policy");
assert.equal(allEnforced.length, 2);
const worker = allEnforced.find(header => header.rule.source === workerPath);
assert.ok(worker);
assert.equal(worker.value, "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; worker-src 'none'");
const enforced = allEnforced.filter(header => header.rule.source !== workerPath);
assert.equal(enforced.length, 1, "Expected exactly one enforcing page CSP rule");
assert.equal(enforced[0].rule.source, pageSource);
assert.deepEqual(enforced[0].rule.has, hostCondition);
assert.equal(enforced[0].rule.missing, undefined);
const policy = enforced[0].value;
const directives = Object.fromEntries(policy.split(";").map(s => s.trim().split(/\s+/))
  .filter(([name]) => name).map(([name, ...values]) => [name, values]));
assert.deepEqual(directives["script-src"], ["'self'"], "Inline scripts must not be allowed");
assert.deepEqual(directives["object-src"], ["'none'"]);
assert.deepEqual(directives["frame-ancestors"], ["'none'"]);

const reportOnly = matchingHeaders("Content-Security-Policy-Report-Only");
assert.equal(reportOnly.length, 1);
assert.equal(reportOnly[0].rule.source, pageSource);
assert.deepEqual(reportOnly[0].rule.missing, hostCondition);
assert.equal(reportOnly[0].rule.has, undefined);
assert.doesNotMatch(reportOnly[0].value, /(?:^|;)\s*report-(?:to|uri)\s/);
assert.equal(matchingHeaders("Reporting-Endpoints").length, 0, "Do not collect public CSP reports");
assert.doesNotMatch(policy, /(?:^|;)\s*report-(?:to|uri)\s/);

const dist = resolve("dist");
await readFile(resolve(dist, "client.html"), "utf8"); // run after npm run build
const logo = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9R9C8AAAAASUVORK5CYII=";
const token = "aud21-fixture-token";
const service = "Teste de alinhamento fictício";
const shop = "Oficina Fictícia AUD-21";
const revokedMessage = "Este link está revogado ou indisponível.";
let revoked = false;
const seenPublicApi = [];
const app = express();
app.disable("x-powered-by");
app.use((req, res, next) => {
  res.set("Content-Security-Policy", req.path === workerPath ? worker.value : policy).set("Cache-Control", "no-store");
  next();
});
app.get("/api/public/:token", (req, res) => {
  if (req.params.token !== token) return res.status(404).json({ error: revokedMessage });
  seenPublicApi.push({ cookie: req.get("cookie"), status: revoked ? 404 : 200 });
  if (revoked) return res.status(404).json({ error: revokedMessage });
  return res.json({
    shop: { name: shop, document_logo: logo },
    customer: "Cliente fictício",
    vehicle: "Veículo fictício",
    plate: "ABC1D23",
    km: 45200,
    vehicle_details: { plate: "ABC1D23", brand: "Fiat", model: "Uno 1.0 Fire Flex 8V 4p", year: 2020, model_year: 2021, color: "Prata", fuel: "Flex", chassis: "9BD00000000000001" },
    entered_on: "2026-01-02",
    number: 9921,
    status: "completed",
    items: [{ kind: "service", name: service, price: 5000, quantity: 1 }],
  });
});
// An inert fixture marker proves actual enforcement, unlike checking the header alone.
app.get("/csp-fixture", (_req, res) => res.type("html").send(
  '<!doctype html><meta charset="utf-8"><title>CSP fixture</title><p id="marker">não executado</p>'
    + '<script>document.querySelector("#marker").textContent = "executado";</script>',
));
app.get("/p/:token", (_req, res) => res.sendFile(resolve(dist, "client.html")));
app.get(["/inicio", "/criar-oficina"], (_req, res) => res.sendFile(resolve(dist, "app.html")));
app.get(["/api/session", "/api/workspace"], (_req, res) =>
  res.status(401).json({ error: "Entre na sua conta para continuar." }),
);
app.get("/admin-api/workshop-registration", (_req,res) => res.json({ enabled: true }));
app.use(express.static(dist, { index: false, redirect: false }));

const server = createServer(app);
server.listen(0, "127.0.0.1");
await once(server, "listening");
const origin = `http://127.0.0.1:${server.address().port}`;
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
  browser = await chromium.launch({
    headless: true,
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {}),
  });
  const context = await browser.newContext({ locale: "pt-BR", serviceWorkers: "block" });
  const offOriginRequests = [];
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin === origin) return route.continue();
    offOriginRequests.push(url.origin);
    return route.abort();
  });
  await context.addInitScript(() => {
    window.__aud21Violations = [];
    addEventListener("securitypolicyviolation", event => {
      window.__aud21Violations.push({
        directive: event.effectiveDirective,
        resource: event.blockedURI,
        disposition: event.disposition,
      });
    });
  });

  const page = await context.newPage();
  const pageErrors = [];
  const fonts = [];
  page.on("pageerror", error => pageErrors.push(error.message));
  page.on("response", response => {
    if (response.request().resourceType() === "font")
      fonts.push({ url: new URL(response.url()), ok: response.ok() });
  });

  const publicPath = `/p/${token}`;
  const doc = await page.goto(origin + publicPath);
  assert.equal(doc?.status(), 200);
  assert.equal((await doc.allHeaders())["content-security-policy"], policy);
  const documentTitle = page.getByRole("heading", { name: shop, exact: true });
  await expect(documentTitle).toBeVisible();
  await expect(page.getByText(service, { exact: true })).toBeVisible();
  await expect(page.getByText("45.200 km", { exact: false })).toBeVisible();
  await expect(page.getByText("2020 / 2021", { exact: false })).toBeVisible();
  await expect(page.getByText("Fiat Uno 1.0 Fire Flex 8V 4p", { exact: false })).toBeVisible();
  const evidenceDir = resolve(process.env.RUNNER_TEMP || "/tmp", "order-vehicle-document");
  await mkdir(evidenceDir, { recursive: true });
  await page.screenshot({ path: resolve(evidenceDir, "public-vehicle-desktop.png"), fullPage: true });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.getByText("45.200 km", { exact: false })).toBeVisible();
  await page.screenshot({ path: resolve(evidenceDir, "public-vehicle-mobile.png"), fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  const image = page.getByRole("img", { name: `Logotipo de ${shop}` });
  await expect(image).toBeVisible();
  await expect.poll(() => image.evaluate(img => img.naturalWidth)).toBeGreaterThan(0);

  const fontNames = ["DM Sans Variable", "Manrope Variable"];
  for (const family of fontNames) {
    const loaded = await page.evaluate(async name => {
      const faces = await document.fonts.load(`600 16px "${name}"`, "OSDrive");
      return faces.some(face => face.family.replaceAll('"', "") === name && face.status === "loaded");
    }, family);
    assert.equal(loaded, true, `${family} did not load`);
  }
  for (const slug of ["dm-sans", "manrope"])
    assert.ok(fonts.some(({ url, ok }) => ok && url.origin === origin
      && new RegExp(`/${slug}-[^/]*\\.woff2$`).test(url.pathname)), `No successful local ${slug} font request`);
  assert.deepEqual(await page.locator('link[rel~="preconnect"], link[rel~="dns-prefetch"], link[rel~="stylesheet"]')
    .evaluateAll(links => links.map(link => link.href).filter(href => new URL(href).origin !== location.origin)), [],
  "Do not discover off-origin fonts or stylesheets");

  // Verify the app button invokes native printing; then let Chromium render the actual PDF.
  await page.evaluate(() => {
    window.__aud21PrintCalls = 0;
    window.print = () => { window.__aud21PrintCalls++; };
  });
  const printButton = page.getByRole("button", { name: "Imprimir / salvar PDF" });
  await printButton.click();
  assert.equal(await page.evaluate(() => window.__aud21PrintCalls), 1);
  await page.emulateMedia({ media: "print" });
  await expect(printButton).toBeHidden();
  await expect(documentTitle).toBeVisible();
  await expect(page.getByText(service, { exact: true })).toBeVisible();
  await expect(image).toBeVisible();
  await expect(page.getByText("45.200 km", { exact: false })).toBeVisible();
  const pdf = (await page.pdf({ path: resolve(evidenceDir, "public-vehicle.pdf"), format: "A4", printBackground: true })).toString("latin1");
  assert.match(pdf, /^%PDF-/);
  assert.match(pdf, /\/Type\s*\/Page\b/, "The PDF must contain a rendered page");
  assert.ok(pdf.length > 5_000, "Generated PDF is unexpectedly small");
  assert.deepEqual(await page.evaluate(() => window.__aud21Violations), []);

  revoked = true;
  await page.emulateMedia({ media: "screen" });
  const revokedApi = page.waitForResponse(response => response.url() === origin + "/api/public/" + token);
  await page.reload();
  assert.equal((await revokedApi).status(), 404);
  await expect(page.getByRole("heading", { name: revokedMessage })).toBeVisible();
  await expect(page.getByText(service, { exact: true })).toHaveCount(0);
  await expect(printButton).toHaveCount(0);
  assert.deepEqual(await page.evaluate(() => window.__aud21Violations), []);
  assert.ok(seenPublicApi.some(({ status }) => status === 200));
  assert.ok(seenPublicApi.some(({ status }) => status === 404));
  assert.ok(seenPublicApi.every(({ cookie }) => !cookie), "Public links must be tested without a session");

  await page.goto(origin + "/inicio");
  await expect(page.getByRole("heading", { name: "Entre na sua oficina" })).toBeVisible();
  assert.deepEqual(await page.evaluate(() => window.__aud21Violations), []);

  await page.goto(origin + "/criar-oficina");
  await expect(page.getByRole("heading", { name: "Criar minha oficina" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Receber ativação por e-mail" })).toBeVisible();
  assert.deepEqual(await page.evaluate(() => window.__aud21Violations), []);

  await page.goto(origin + "/csp-fixture");
  await expect.poll(() => page.evaluate(() => window.__aud21Violations)).toContainEqual({
    directive: "script-src-elem",
    resource: "inline",
    disposition: "enforce",
  });
  await expect(page.locator("#marker")).toHaveText("não executado");
  assert.deepEqual(offOriginRequests, [], "Unexpected off-origin browser requests");
  assert.deepEqual(pageErrors, []);
  console.log("AUD-21: CSP restricted to osdrive.com.br, self-hosted variable fonts, public link and revocation without session, print/PDF, and inline script blocking passed.");
} finally {
  await browser?.close();
  await new Promise((done, fail) => server.close(error => error ? fail(error) : done()));
}
