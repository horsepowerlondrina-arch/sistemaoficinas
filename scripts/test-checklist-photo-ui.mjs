import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { once } from "node:events";
import { resolve } from "node:path";
import express from "express";
import { build } from "vite";
import { chromium, expect } from "@playwright/test";

if (process.env.VERCEL || process.env.NODE_ENV === "production") throw Error("ISOLATED_ONLY");
const files = ["checklist-photo-fixture.html", "checklist-photo-fixture.tsx"];
if (files.some(existsSync)) throw Error("FIXTURE_ALREADY_EXISTS");
const output = resolve(process.env.RUNNER_TEMP || "/tmp", "checklist-photo-ui");
mkdirSync(output, { recursive: true });
writeFileSync(files[0], '<div id="root"></div><script type="module" src="/checklist-photo-fixture.tsx"></script>');
writeFileSync(files[1], `import React from 'react';import{createRoot}from'react-dom/client';import{MemoryRouter,Route,Routes}from'react-router-dom';import{AppContext}from'./src/lib/context';import{ChecklistEditor}from'./src/pages/ChecklistEditor';import'./src/styles.css';const ctx={data:{orders:[],vehicles:[],customers:[]},session:{user:{name:'Responsável Fictício'},role:'owner',tenant:{id:'fictional',name:'Oficina Fictícia'}},notify:()=>{},refresh:async()=>{}};createRoot(document.getElementById('root')!).render(<MemoryRouter initialEntries={['/checklists/fictional']}><AppContext.Provider value={ctx as any}><main style={{padding:16}}><Routes><Route path="/checklists/:id" element={<ChecklistEditor/>}/></Routes></main></AppContext.Provider></MemoryRouter>);`);
const bundle = mkdtempSync(resolve(tmpdir(), "checklist-photo-bundle-"));
const config = JSON.parse(readFileSync("vercel.json", "utf8"));
const csp = config.headers.find(rule =>
  rule.has?.some(({ type, value }) => type === "host" && value === "sistema-oficinas-homologacao.vercel.app"),
)?.headers.find(({ key }) => key === "Content-Security-Policy")?.value;
let browser, server;
try {
  if (!csp) throw Error("EXPECTED_TEST_CSP_ENFORCEMENT");
  await build({ build: { outDir: bundle, emptyOutDir: true, rollupOptions: { input: resolve(files[0]) } } });
  const app = express();
  app.use((_request, response, next) => { response.set("Content-Security-Policy", csp); next(); });
  app.use(express.static(bundle));
  server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  browser = await chromium.launch({ headless: true, ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH } : {}) });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const errors = []; page.on("pageerror", error => errors.push(error.message));
  await page.addInitScript(() => {
    window.photoCspViolations = [];
    document.addEventListener("securitypolicyviolation", event => window.photoCspViolations.push(event.effectiveDirective));
  });
  let photos = [{ id: "fictional-photo-1", kind: "front" }];
  let uploads = 0, uploadAttempts = 0, failUploadAt = -1, failDelete = false, gets = 0;
  const writes = [];
  let persisted = { id: "fictional", status: "draft", customer_name: "Cliente Fictício", vehicle_label: "Veículo Fictício", plate: "ABC1D23", inspector: "Responsável Fictício", km: 0, fuel_level: 50, complaint: "", conditions: {}, accessories_notes: "", panel_lights: {}, panel_notes: "", functioning_notes: "", objects_left: "", damages: [], damage_notes: "", customer_confirmed: false, signature_data: "", signature_absent_reason: "" };
  await page.route("**/api/**", async route => {
    const { pathname, searchParams } = new URL(route.request().url());
    if (pathname === "/api/checklists/fictional" && route.request().method() === "GET") {
      gets++;
      return route.fulfill({ json: { ...persisted, photos } });
    }
    if (pathname === "/api/checklists/fictional" && route.request().method() === "PUT") {
      writes.push(route.request().postDataJSON());
      persisted = { ...persisted, ...writes.at(-1) };
      return route.fulfill({ json: { ...persisted, photos } });
    }
    if (pathname === "/api/documents/checklist/fictional") return route.fulfill({ json: { legacy: false, revisions: [] } });
    if (pathname.startsWith("/api/checklist-photos/")) return route.fulfill({ contentType: "image/png", body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Y9R9C8AAAAASUVORK5CYII=", "base64") });
    if (pathname === "/api/checklists/fictional/photos" && route.request().method() === "POST") {
      expect(searchParams.get("kind")).toBe("other");
      expect(route.request().headers()["content-type"]).toBe("image/jpeg");
      expect(route.request().postDataBuffer().length).toBeGreaterThan(100);
      if (++uploadAttempts === failUploadAt)
        return route.fulfill({ status: 503, json: { error: "Falha fictícia ao salvar esta foto." } });
      photos = [...photos, { id: `fictional-photo-${++uploads + 1}`, kind: "other" }];
      return route.fulfill({ status: 201, json: { id: photos.at(-1).id } });
    }
    if (pathname.startsWith("/api/checklists/fictional/photos/") && route.request().method() === "DELETE") {
      if (failDelete) return route.fulfill({ status: 503, json: { error: "Falha fictícia ao excluir a foto." } });
      const photoId = pathname.split("/").at(-1);
      photos = photos.filter(photo => photo.id !== photoId);
      return route.fulfill({ json: { ok: true } });
    }
    throw Error(`UNEXPECTED_API_REQUEST ${route.request().method()} ${pathname}`);
  });
  const document = await page.goto(`http://127.0.0.1:${server.address().port}/checklist-photo-fixture.html`);
  expect(document.headers()["content-security-policy"]).toBe(csp);
  await expect(page.locator(".checklist-photo-grid img")).toHaveCount(1);
  await expect(page.getByText("Foto 1", { exact: true })).toBeVisible();
  await expect(page.locator(".photo-capture-bar select")).toHaveCount(0);
  await expect(page.locator(".checklist-camera-body")).toHaveCount(0);
  expect(await page.locator('input[multiple][type="file"]').count()).toBe(1);
  expect(await page.locator('input[capture="environment"]').count()).toBe(1);
  await page.screenshot({ path: resolve(output, "checklist-photo-mobile.png"), fullPage: true });
  const picture = await page.evaluate(async () => {
    const canvas = document.createElement("canvas"); canvas.width = 200; canvas.height = 150;
    const context = canvas.getContext("2d"); context.fillStyle = "#b3342d"; context.fillRect(0, 0, 200, 150);
    return canvas.toDataURL("image/png").split(",")[1];
  });
  // Fill every editable section before any photo is captured, without saving.
  await page.getByLabel("Quilometragem (km)").fill("123456");
  await page.getByLabel("Nível de combustível").selectOption("75");
  await page.getByLabel(/Responsável pelo checklist/).fill("Inspetor de teste");
  await page.getByLabel("Reclamação do cliente").fill("Reclamação fictícia ainda não salva");
  await page.getByLabel("Rodas e pneus").selectOption("issue");
  await page.getByLabel("Observações dos itens").fill("Acessórios em conferência");
  await page.getByLabel("ABS", { exact: true }).check();
  await page.getByLabel("Outras luzes / mensagens do painel").fill("Aviso fictício no painel");
  await page.getByLabel("Observações de funcionamento").fill("Funcionamento em conferência");
  await page.getByLabel("Objetos deixados no veículo").fill("Objeto fictício");
  await page.locator(".damage-map").click({ position: { x: 50, y: 80 } });
  await page.getByPlaceholder("Descrição da avaria").fill("Marca fictícia");
  await page.getByLabel("Observações das avarias").fill("Detalhe fictício");
  await page.getByLabel("Cliente conferiu as condições registradas").check();
  const canvas = page.locator(".signature-box canvas");
  await canvas.scrollIntoViewIfNeeded();
  const rect = await canvas.boundingBox();
  const blankSignature = await canvas.evaluate(element => element.toDataURL());
  await page.mouse.move(rect.x + 20, rect.y + 25);
  await page.mouse.down();
  await page.mouse.move(rect.x + 90, rect.y + 40, { steps: 6 });
  await page.mouse.up();
  await expect.poll(() => canvas.evaluate(element => element.toDataURL())).not.toBe(blankSignature);
  const signature = await canvas.evaluate(element => element.toDataURL());
  const originalGets = gets;
  async function assertDraftPreserved() {
    await expect(page.getByLabel("Quilometragem (km)")).toHaveValue("123456");
    await expect(page.getByLabel("Nível de combustível")).toHaveValue("75");
    await expect(page.getByLabel(/Responsável pelo checklist/)).toHaveValue("Inspetor de teste");
    await expect(page.getByLabel("Reclamação do cliente")).toHaveValue("Reclamação fictícia ainda não salva");
    await expect(page.getByLabel("Rodas e pneus")).toHaveValue("issue");
    await expect(page.getByLabel("Observações dos itens")).toHaveValue("Acessórios em conferência");
    await expect(page.getByLabel("ABS", { exact: true })).toBeChecked();
    await expect(page.getByLabel("Outras luzes / mensagens do painel")).toHaveValue("Aviso fictício no painel");
    await expect(page.getByLabel("Observações de funcionamento")).toHaveValue("Funcionamento em conferência");
    await expect(page.getByLabel("Objetos deixados no veículo")).toHaveValue("Objeto fictício");
    await expect(page.getByPlaceholder("Descrição da avaria")).toHaveValue("Marca fictícia");
    await expect(page.locator(".damage-marker")).toHaveCount(1);
    await expect(page.getByLabel("Observações das avarias")).toHaveValue("Detalhe fictício");
    await expect(page.getByLabel("Cliente conferiu as condições registradas")).toBeChecked();
    await expect.poll(() => canvas.evaluate(element => element.toDataURL())).toBe(signature);
    expect(gets).toBe(originalGets);
    expect(writes).toHaveLength(0);
  }
  const file = name => ({ name, mimeType: "image/png", buffer: Buffer.from(picture, "base64") });
  const cameraChooser = page.waitForEvent("filechooser");
  await page.getByText("Tirar foto", { exact: true }).click();
  const nativeCamera = await cameraChooser;
  expect(await nativeCamera.element().getAttribute("capture")).toBe("environment");
  await expect(page.locator(".checklist-photo-grid img")).toHaveCount(0);
  await nativeCamera.setFiles(file("camera-ficticia.png"));
  await expect(page.locator(".checklist-photo-grid img")).toHaveCount(2);
  await assertDraftPreserved();

  const chooser = page.waitForEvent("filechooser");
  await page.getByText("Selecionar da galeria", { exact: true }).click();
  const fileChooser = await chooser;
  expect(fileChooser.isMultiple()).toBe(true);
  await expect(page.locator(".checklist-photo-grid img")).toHaveCount(0);
  await fileChooser.setFiles([file("galeria-1.png"), file("galeria-2.png")]);
  await expect(page.locator(".checklist-photo-grid img")).toHaveCount(4);
  await expect(page.getByText("Foto 4", { exact: true })).toBeVisible();
  expect(uploads).toBe(3);
  await assertDraftPreserved();

  // A partial batch must show the one confirmed photo and the failure.
  failUploadAt = uploadAttempts + 2;
  await page.locator('input[multiple][type="file"]').setInputFiles([file("sucesso.png"), file("falha.png")]);
  await expect(page.locator(".checklist-photo-grid img")).toHaveCount(5);
  await expect(page.getByText(/Algumas fotos não foram salvas:.*falha.png/)).toBeVisible();
  await assertDraftPreserved();

  // Failed deletion must not change the gallery; confirmed deletion changes only photos.
  const beforeDelete = photos.length;
  failDelete = true;
  await page.getByRole("button", { name: "Excluir foto" }).first().click();
  await expect(page.getByText("Falha fictícia ao excluir a foto.", { exact: true })).toBeVisible();
  await expect(page.locator(".checklist-photo-grid img")).toHaveCount(beforeDelete);
  await assertDraftPreserved();
  failDelete = false;
  await page.getByRole("button", { name: "Excluir foto" }).first().click();
  await expect(page.locator(".checklist-photo-grid img")).toHaveCount(beforeDelete - 1);
  await expect(page.getByText("Falha fictícia ao excluir a foto.", { exact: true })).toHaveCount(0);
  await assertDraftPreserved();
  await page.screenshot({ path: resolve(output, "checklist-photo-draft-preserved.png"), fullPage: true });

  // Save manually afterwards: all draft values, signature and damage are still submitted.
  await page.getByRole("button", { name: "Salvar rascunho" }).click();
  await expect.poll(() => writes.length).toBe(1);
  expect(writes[0]).toMatchObject({
    km: 123456, fuel_level: 75, inspector: "Inspetor de teste", complaint: "Reclamação fictícia ainda não salva",
    conditions: { "Rodas e pneus": "issue" }, accessories_notes: "Acessórios em conferência",
    panel_lights: { ABS: true }, panel_notes: "Aviso fictício no painel",
    functioning_notes: "Funcionamento em conferência", objects_left: "Objeto fictício",
    damages: [{ type: "Risco", note: "Marca fictícia" }], damage_notes: "Detalhe fictício",
    customer_confirmed: true, signature_data: signature,
  });
  await expect(page.getByRole("button", { name: "Salvar rascunho" })).toBeEnabled();
  await page.reload();
  await expect(page.locator(".checklist-photo-grid img")).toHaveCount(beforeDelete - 1);
  await expect(page.getByLabel("Reclamação do cliente")).toHaveValue("Reclamação fictícia ainda não salva");
  await expect(page.getByPlaceholder("Descrição da avaria")).toHaveValue("Marca fictícia");
  await expect.poll(() => canvas.evaluate(element => element.toDataURL())).toBe(signature);
  await expect.poll(() => page.locator(".checklist-photo-grid img").evaluateAll(images =>
    images.every(image => image.complete && image.naturalWidth > 0),
  )).toBe(true);
  // Android may reload the tab while the camera/file picker is open.
  const complaint = page.getByLabel("Reclamação do cliente");
  await complaint.fill("Texto ainda não salvo antes de abrir a câmera");
  // A reconstructed tab has no access to the previous tab's session storage.
  await page.evaluate(() => sessionStorage.clear());
  await page.reload();
  await expect(complaint).toHaveValue("Texto ainda não salvo antes de abrir a câmera");
  expect(writes).toHaveLength(1);
  await complaint.fill("");
  await page.reload();
  await expect(complaint).toHaveValue("");
  await page.getByRole("button", { name: "Salvar rascunho" }).click();
  await expect.poll(() => writes.length).toBe(2);
  await expect(page.getByRole("button", { name: "Salvar rascunho" })).toBeEnabled();
  persisted.complaint = "Texto salvo no servidor";
  await page.reload();
  await expect(complaint).toHaveValue("Texto salvo no servidor");
  expect(await page.evaluate(() => window.photoCspViolations)).toEqual([]);
  expect(errors).toEqual([]);
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) throw Error("MOBILE_OVERFLOW");
  console.log("AUD-01/21: câmera simulada, galeria e rascunho preservados sob CSP em modo de bloqueio.");
} finally {
  await browser?.close();
  if (server?.listening) await new Promise((done, fail) => server.close(error => error ? fail(error) : done()));
  rmSync(bundle, { recursive: true, force: true });
  for (const file of files) rmSync(file, { force: true });
}
