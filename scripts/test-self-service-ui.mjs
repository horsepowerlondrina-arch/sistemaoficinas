import { spawn } from "node:child_process";
import { mkdirSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { withFreshActivation } from "./e2e/isolated-activation.mjs";
import { chromium, expect } from "@playwright/test";
import { workshopLegalVersions } from "../shared/workshopLegal.ts";
if (process.env.VERCEL || process.env.NODE_ENV === "production") throw Error("ISOLATED_ONLY");
const output = resolve(process.env.RUNNER_TEMP || "/tmp", "self-service-ui"); mkdirSync(output, { recursive: true });
const child = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", "5184", "--strictPort"], { stdio: "ignore" });
let browser;
try {
  let ready = false;
  for (let i = 0; i < 60; i++) { try { if ((await fetch("http://127.0.0.1:5184")).ok) { ready = true; break; } } catch {} await delay(250); }
  if (!ready) throw Error("TEST_SERVER_UNAVAILABLE");
  browser = await chromium.launch();
  const signupContext = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
  const page = await signupContext.newPage();
  const errors = []; page.on("pageerror", () => errors.push("PAGE_ERROR"));
  let sent = 0, attempts = 0;
  await page.route("**/admin-api/workshop-registration", async route => {
    if (route.request().method() === "GET") return route.fulfill({ json: { enabled: true, legal: workshopLegalVersions } });
    const body = route.request().postDataJSON();
    if (body.plan_code !== "professional" || body.workshop.name !== "Oficina Fictícia de Teste") throw Error("FORM_PAYLOAD_MISMATCH");
    if (body.legal?.terms_accepted !== true || body.legal?.privacy_acknowledged !== true ||
        body.legal?.terms_version !== workshopLegalVersions.terms_version ||
        body.legal?.privacy_version !== workshopLegalVersions.privacy_version) throw Error("LEGAL_PAYLOAD_MISMATCH");
    if (++attempts === 1) return route.fulfill({ status: 409, json: {
      code: "legal_version_outdated", error: "Leia as versões atuais e confirme novamente.",
    } });
    sent++; return route.fulfill({ status: 202, json: { message: "Se o cadastro puder prosseguir, você receberá o e-mail de ativação. Confira a caixa de entrada." } });
  });
  await page.goto("http://127.0.0.1:5184/criar-oficina");
  await expect(page.getByRole("heading", { name: "Criar minha oficina" })).toBeVisible();
  const submit = page.getByRole("button", { name: "Receber ativação por e-mail" });
  const terms = page.getByRole("checkbox", { name: /Li e aceito os Termos de Uso/ });
  const privacy = page.getByRole("checkbox", { name: /Declaro que li a Política de Privacidade/ });
  await expect(terms).not.toBeChecked();
  await expect(privacy).not.toBeChecked();
  await expect(submit).toBeDisabled();
  await page.screenshot({ path: resolve(output, "signup-desktop.png"), fullPage: true });
  const documents = await page.context().newPage();
  await documents.route("**/admin-api/workshop-registration", route => route.fulfill({ json: { enabled: true, legal: workshopLegalVersions } }));
  for (const [label, version] of [["Termos de Uso", workshopLegalVersions.terms_version], ["Política de Privacidade", workshopLegalVersions.privacy_version]]) {
    const href = await page.getByRole("link", { name: label }).getAttribute("href");
    if (!href?.endsWith("/" + version)) throw Error("VERSION_LINK_MISSING");
    await documents.goto("http://127.0.0.1:5184" + href);
    await expect(documents.getByRole("heading", { name: label + " do OSDrive", exact: true })).toBeVisible();
    await expect(documents.getByText(version, { exact: false })).toBeVisible();
    await documents.screenshot({ path: resolve(output, version.startsWith("termos") ? "signup-terms-desktop.png" : "signup-privacy-desktop.png"), fullPage: true });
  }
  await documents.goto("http://127.0.0.1:5184/criar-oficina/documentos/termos/version-invalid");
  await expect(documents.getByRole("heading", { name: "Documento indisponível" })).toBeVisible();
  await documents.close();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: resolve(output, "signup-mobile.png"), fullPage: true });
  if (await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)) throw Error("MOBILE_OVERFLOW");
  await page.getByLabel("Nome da oficina", { exact: true }).fill("Oficina Fictícia de Teste");
  await page.getByLabel("Nome do responsável").fill("Master Fictício");
  await page.getByLabel("E-mail do responsável").fill("ficticio@testes.osdrive.com.br");
  await page.getByLabel("Plano inicial").selectOption("professional");
  await terms.check();
  await expect(submit).toBeDisabled();
  await privacy.check();
  await expect(submit).toBeEnabled();
  await submit.click();
  await expect(page.getByRole("alert")).toContainText("confirme novamente");
  await expect(terms).not.toBeChecked();
  await expect(privacy).not.toBeChecked();
  await expect(page.getByLabel("Nome da oficina", { exact: true })).toHaveValue("Oficina Fictícia de Teste");
  await expect(submit).toBeDisabled();
  await terms.check();
  await privacy.check();
  await submit.click();
  await expect(page.getByRole("status")).toContainText("ativação");
  if (sent !== 1 || attempts !== 2 || errors.length) throw Error("SUBMISSION_OR_RUNTIME_FAILURE");
  await page.screenshot({ path: resolve(output, "signup-confirmation-mobile.png"), fullPage: true });
  await page.context().addCookies([{name:'test_owner_sentinel',value:'unchanged',url:'http://127.0.0.1:5184'}]);
  let accepted = 0;
  for (const n of [1,2]) await withFreshActivation(browser, async (activation, context) => {
    if ((await context.cookies()).length) throw Error('ACTIVATION_REUSED_COOKIES');
    const token = String(n).repeat(64), email = `collaborator-${n}@testes.osdrive.com.br`;
    await context.route('**/api/employee-invites/**', async route => {
      const body = route.request().postDataJSON();
      if (body.token !== token) throw Error('PREVIOUS_INVITE_TOKEN_REUSED');
      if (route.request().url().endsWith('/info')) return route.fulfill({json:{workshop_name:'Oficina Fictícia',email,account_exists:false}});
      if (!body.password || body.name !== 'Colaborador Fictício') throw Error('ACTIVATION_PAYLOAD_MISMATCH');
      accepted++;return route.fulfill({json:{ok:true}});
    });
    await activation.goto('http://127.0.0.1:5184/aceitar-convite#'+token);
    await expect(activation.getByLabel('E-mail convidado')).toHaveValue(email);
    await activation.getByLabel('Seu nome',{exact:true}).fill('Colaborador Fictício');
    await activation.getByLabel('Crie sua senha (mínimo de 12 caracteres)').fill('Synthetic-Invite-Password-Only');
    await activation.getByRole('button',{name:'Aceitar convite',exact:true}).click();
    await expect(activation.getByText('Convite aceito. A conta está vinculada à oficina.')).toBeVisible();
  });
  if (accepted !== 2 || !(await page.context().cookies()).some(c=>c.name==='test_owner_sentinel'&&c.value==='unchanged')) throw Error('ACTIVATION_ISOLATION_FAILED');
  console.log("Self-service, versioned legal documents, acceptance and two independent activations passed with fictitious API fixtures.");
} finally { await browser?.close(); child.kill("SIGTERM"); }
