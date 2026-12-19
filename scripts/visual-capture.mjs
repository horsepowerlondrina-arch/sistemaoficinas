import {isGenericCapture,assertCapturePage} from "./visual-capture-policy.mjs";
// Shared homologation is never a fixture/cleanup target, even behind a loopback proxy.
if (process.env.LOCAL_HOMOLOGATION === "true") throw new Error("Use visual:local:readonly para homologação compartilhada; visual:capture exige PostgreSQL descartável.");
import {captureCardMachines,capturedOrders,capturedProducts} from "./capture-card-machines.mjs";
import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { resolve, dirname, join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";
import { captureCad005 } from "./capture-cad005.mjs";
import { captureSettings } from "./capture-settings.mjs";
import { captureProducts } from "./capture-products.mjs";

const root = process.cwd();
const catalogPath = resolve(root, "docs/mapeamento-visual/catalog.json");
const catalog = JSON.parse(readFileSync(catalogPath, "utf8"));
const args = process.argv.slice(2);
const valueAfter = (flag) => { const index = args.indexOf(flag); return index >= 0 ? args[index + 1] : ""; };
const moduleFilter = valueAfter("--module");
const outputArg = valueAfter("--output-dir");
const noWrite = args.includes("--no-write");
const fixtureTenant = process.env.VISUAL_TEST_TENANT || "local-a";
const baseUrl = process.env.VISUAL_BASE_URL || "http://127.0.0.1:5173";
const url = new URL(baseUrl);
if (!["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) throw new Error("Capturas só podem acessar aplicação em loopback; homologação/remoto não é permitido.");
const outputDir = outputArg ? resolve(outputArg) : "";
if (noWrite && !outputDir) throw new Error("--no-write exige --output-dir para manter os arquivos fora da biblioteca versionada.");

const moduleByChangedPath = (path) => {
  if (/src\/components\/WorkshopUsers/.test(path)) return '14-configuracoes';
  if (/src\/components\/OrderAccessControls/.test(path)) return ['14-configuracoes','06-orcamentos','07-ordens-servico'];
  if (/AcceptEmployeeInvite/.test(path)) return '01-login-acesso';
  if (/^(src\/App\.tsx|src\/styles\.css|server\/app\.ts|shared\/workshopModules\.ts|src\/components\/|src\/lib\/)/i.test(path)) return "*";
  if (/src\/pages\/(Home|Dashboard)\.tsx/i.test(path)) return "02-dashboard";
  if (/PeopleRegisters/i.test(path)) return ["03-clientes", "04-veiculos"];
  if (/Checklist/i.test(path)) return "05-checklist";
  if (/Order|Orders|Payment/i.test(path)) return ["06-orcamentos", "07-ordens-servico"];
  if (/Cash|Expenses|Profit/i.test(path)) return "08-financeiro";
  if (/Registers|RepairServicePicker/i.test(path)) return "09-cadastros-servicos";
  if (/Management/i.test(path)) return ["10-estoque", "14-configuracoes"];
  if (/Stock/i.test(path)) return "10-estoque";
  if (/Suppliers/i.test(path)) return "11-fornecedores";
  if (/PublicOrder|documents/i.test(path)) return "12-documentos";
  if (/dataTransfer|transfer/i.test(path)) return "13-transferencia-dados";
  if (/Settings|PartsPricing|workshop-profile/i.test(path)) return "14-configuracoes";
  if (/extension/i.test(path)) return "15-integracoes";
  if (/PlatformAdmin/i.test(path)) return "17-painel-admin-central";
  return null;
};

let selectedModules = moduleFilter ? new Set([moduleFilter]) : null;
if (args.includes("--affected")) {
  let changed = [];
  try { changed = execFileSync("git", ["diff", "--name-only", "origin/main...HEAD"], { encoding: "utf8" }).trim().split(/\r?\n/).filter(Boolean); } catch {}
  try { changed.push(...execFileSync("git", ["diff", "--name-only"], { encoding: "utf8" }).trim().split(/\r?\n/).filter(Boolean)); } catch {}
  const affected = new Set(changed.map(moduleByChangedPath).filter(Boolean).flat());
  selectedModules = affected.has("*") ? null : affected.size ? affected : new Set(catalog.modules.map((item) => item.id));
}
if (moduleFilter && !catalog.modules.some((module) => module.id === moduleFilter)) throw new Error(`Módulo desconhecido: ${moduleFilter}`);

const candidates = catalog.entries.filter(entry => isGenericCapture(entry) && (!selectedModules || selectedModules.has(entry.module)));
if (!selectedModules || selectedModules.has("14-configuracoes")) {
  for (const viewport of ["desktop","mobile"]) {
    for (const [id,title,description,route] of [
      ["config-conta-integracoes-"+viewport,"Conta e integrações","Responsabilidades administrativas e extensões disponíveis.","/configuracoes?aba=conta"],
      ["config-assinatura-pagamentos-"+viewport,"Assinatura e pagamentos","Plano, vencimento e pagamentos da oficina.","/configuracoes?aba=assinatura"],
    ]) {
      if (!candidates.some(entry=>entry.id===id)) {
        const entry = {id,module:"14-configuracoes",title,description,route,kind:"Configuração",viewport,image:"docs/mapeamento-visual/capturas/14-configuracoes/"+id+".png"};
        candidates.push(entry); catalog.entries.push(entry);
      }
    }
  }
}
for (const viewport of ['desktop','mobile']) for(const [key,module,title,route] of [
 ['machine-editor','14-configuracoes','Máquina e taxas por parcela','/configuracoes?aba=geral'],
 ['receipt','08-financeiro','Recebimento com máquina e repasse','/financeiro/receber'],
]) {if(selectedModules&&!selectedModules.has(module))continue;const id=`ops002-${key}-${viewport}`;if(!candidates.some(e=>e.id===id)){const entry={id,module,title,description:'Máquinas e taxas com dados fictícios em ambiente isolado.',route,kind:key==='receipt'?'Recebimento':'Configuração',viewport,image:`docs/mapeamento-visual/capturas/${module}/${id}.png`};candidates.push(entry);catalog.entries.push(entry);}}
for (const viewport of ["desktop", "mobile"]) {
  for (const [module, tab] of [["03-clientes", "clientes"], ["04-veiculos", "veiculos"]]) {
    if (selectedModules && !selectedModules.has(module)) continue;
    const id = `historico-veiculo-${tab}-${viewport}`;
    if (candidates.some((entry) => entry.id === id)) continue;
    const entry = {
      id, module, viewport,
      title: "Histórico do veículo",
      description: "Prévia das ordens, link do cliente e acesso à lista filtrada.",
      route: `/cadastros?aba=${tab}`,
      kind: "Histórico",
      image: `docs/mapeamento-visual/capturas/${module}/${id}.png`,
    };
    candidates.push(entry);
    if (!catalog.entries.some((existing) => existing.id === id)) catalog.entries.push(entry);
  }
}
for (const viewport of ["desktop", "mobile"]) {
  const module = "11-fornecedores";
  const id = `parceiros-lista-${viewport}`;
  if ((selectedModules && !selectedModules.has(module)) || candidates.some(entry => entry.id === id)) continue;
  const entry = {
    id, module, viewport, title: "Parceiros", description: "Prestadores de serviços com ação de edição.",
    route: "/parceiros", kind: "Lista", image: `docs/mapeamento-visual/capturas/${module}/${id}.png`,
  };
  candidates.push(entry);
  if (!catalog.entries.some(existing => existing.id === id)) catalog.entries.push(entry);
}
if (!candidates.length) throw new Error("Nenhuma interação com rota automatizável corresponde ao filtro.");
if (!/^[a-z0-9-]+$/.test(fixtureTenant)) throw new Error("VISUAL_TEST_TENANT inválido.");
if (!noWrite) {
  const dirty = execFileSync("git", ["status", "--porcelain", "--untracked-files=all"], { encoding: "utf8" }).trim();
  if (dirty) throw new Error("Para registrar o commit correspondente, faça primeiro o commit do código da interface; a captura gravadora exige checkout limpo.");
}
const credentialsPath = resolve(process.env.LOCAL_TEST_CREDENTIALS_FILE || "data/local-credentials.json");
if (!existsSync(credentialsPath)) throw new Error("Credenciais fictícias locais ausentes. Execute a captura somente depois de iniciar a aplicação com a base PostgreSQL de teste; os valores não são exibidos nem versionados.");
const credentials = JSON.parse(readFileSync(credentialsPath, "utf8"));
const credentialFor = (tenant) => credentials.find((item) => item.tenant === tenant);
if (!credentialFor(fixtureTenant)) throw new Error(`A oficina fictícia ${fixtureTenant} não existe no arquivo local de credenciais.`);

  const appProcess = args.includes("--start") ? spawn(process.platform === "win32" ? "npm.cmd" : "npm", ["run", "dev"], { cwd: root, stdio: "ignore", windowsHide: true, env: { ...process.env, PORT: "3001" } }) : null;
let browser;
let cad005Fixture = false;
try {
  if (appProcess) {
    let ready = false;
    for (let attempt = 0; attempt < 90; attempt++) {
      if (appProcess.exitCode !== null) throw new Error("A aplicação local encerrou antes de ficar pronta.");
      try { const response = await fetch(baseUrl); if (response.ok) { ready = true; break; } } catch {}
      await delay(1000);
    }
    if (!ready) throw new Error("A aplicação local não ficou pronta em 90 segundos.");
  }
  if (candidates.some(entry => entry.id.startsWith("cad005-"))) {
    execFileSync(process.execPath, ["--import", "tsx", "scripts/cad005-visual-fixture.ts", "setup"], { stdio: "inherit" });
    cad005Fixture = true;
  }
  browser = await chromium.launch({ headless: true });
  let est009Reference = "";
  const outputFor = (entry) => noWrite ? join(outputDir, `${entry.id}.png`) : resolve(root, entry.image);
  const save = async (page, entry) => {
    console.log("Validando captura: " + entry.id);
    const executionErrors = [];
    const collectError = error => executionErrors.push(error.message);
    page.on("pageerror", collectError);
    if (entry.id === "os008-awaiting-approval-desktop") {
      const api = (path) => new URL(path, baseUrl).toString();
      const created = await page.request.post(api("/api/orders"), { data: {
        status: "quote", customer_id: null, vehicle_id: null,
        guest_name: "Cliente Fictício OS-008", guest_plate: "", guest_vehicle: "Veículo fictício",
        entered_on: new Date().toISOString().slice(0, 10), due_on: "", km: 0,
        problem: "Aguardando autorização do cliente", notes: "", discount: 0, items: [],
      } });
      expect(created.status()).toBe(201);
      const { id } = await created.json();
      const transition = await page.request.post(api(`/api/orders/${id}/status`), { data: { status: "awaiting_approval" } });
      expect(transition.status()).toBe(200);
    }
    const contactCapture = /^(clientes|veiculos)-lista-a(?:-desktop)?$/.test(entry.id);
    const contactRoute = async (route) => {
      const response = await route.fetch();
      const workspace = await response.json();
      const customer = workspace.customers.find(item => item.id === `${fixtureTenant}-customer`);
      if (customer) customer.phone = "(00) 90000-0000";
      await route.fulfill({ response, json: workspace });
    };
    if (contactCapture) await page.route("**/api/workspace", contactRoute);
    const editFixture = {
      "/profissionais": { key: "professionals", name: "Profissional fictício", role: "Mecânico" },
      "/fornecedores": { key: "suppliers", name: "Distribuidora fictícia", phone: "(00) 90000-0000", seller: "Vendedor fictício", segment: "Peças", product_count: 0 },
      "/parceiros": { name: "Parceiro fictício", phone: "+55 (00) 90000-0000", segment: "Retífica" },
      "/servicos": { name: "Alinhamento fictício", price: 6500, reference: "SRV-TESTE" },
    }[entry.route];
    const editUrl = entry.route === "/servicos" ? "**/api/workshop-services?*" :
      entry.route === "/parceiros" ? "**/api/partners" : "**/api/workspace";
    const editRoute = async route => {
      const { key, ...fields } = editFixture;
      const row = { id: "visual-edit", active: 1, ...fields };
      const rows = editFixture.phone ? [
        row,
        { id: "visual-email", active: 1, name: "Contato por e-mail", email: "contato@example.test", product_count: 0 },
        { id: "visual-short", active: 1, name: "Sem DDD", phone: "90000-0000", product_count: 0 },
      ] : [row];
      if (!key) return route.fulfill({ json: entry.route === "/servicos" ? { items: rows } : rows });
      const response = await route.fetch();
      await route.fulfill({ response, json: { ...await response.json(), [key]: rows } });
    };
    if (editFixture) await page.route(editUrl, editRoute);
    const status = await page.goto(new URL(entry.route, baseUrl).toString(), { waitUntil: "domcontentloaded", timeout: 30000 });
    if (!status?.ok()) throw new Error(`A tela ${entry.id} respondeu HTTP ${status?.status() || "sem resposta"}.`);
    await assertCapturePage(page, entry, expect);
    if (entry.id === "os008-awaiting-approval-desktop")
      await expect(page.locator(".order-list-table .badge.awaiting_approval").first()).toHaveText(/Aguardando aprovação/);
    if (entry.id.startsWith("est009-os-private-")) {
      await page.getByRole("button", { name: "Serviços", exact: true }).click();
      await page.getByRole("button", { name: "Serviços Próprios" }).click();
      const search = page.getByRole("combobox", { name: "Pesquisar serviços próprios" });
      await expect(page.getByRole("listbox", { name: "Serviços próprios" })).toHaveCount(0);
      if (entry.id.endsWith("desktop")) {
        await page.getByRole("button", { name: "Cadastrar serviço sem sair" }).click();
        await page.getByRole("button", { name: "Cancelar" }).click();
        await expect(page.locator(".order-item")).toHaveCount(0);
        await page.getByRole("button", { name: "Cadastrar serviço sem sair" }).click();
        est009Reference = await page.getByRole("textbox", { name: "Referência" }).inputValue();
        await page.getByRole("textbox", { name: "Descrição", exact: true }).fill("Alinhamento Fictício");
        await page.getByRole("spinbutton", { name: "Preço de venda (R$)" }).fill("100");
        await page.getByRole("button", { name: "Salvar cadastro" }).click();
        await expect(page.locator(".order-item").filter({ hasText: "Alinhamento Fictício" })).toHaveCount(1);
        await search.fill("alinhamento");
        await page.getByRole("option", { name: /Alinhamento Fictício/ }).waitFor();
        await search.press("Escape");
        await expect(page.getByRole("listbox", { name: "Serviços próprios" })).toHaveCount(0);
        await search.fill("alinhament");
        await page.getByRole("option", { name: /Alinhamento Fictício/ }).waitFor();
        await search.press("ArrowDown");
        await search.press("Enter");
        await search.press("Enter");
        await expect(page.locator(".order-item").filter({ hasText: "Alinhamento Fictício" })).toHaveCount(2);
        const first = page.locator(".order-item").filter({ hasText: "Alinhamento Fictício" }).first();
        await first.getByRole("spinbutton", { name: "Quantidade" }).fill("2");
        await first.getByRole("button", { name: "Editar valores de Alinhamento Fictício" }).click();
        const values = page.getByRole("dialog", { name: "Editar valores de Alinhamento Fictício" });
        await values.getByRole("spinbutton", { name: "Custo de terceiros (R$)" }).fill("45");
        await values.getByRole("spinbutton", { name: "Preço de venda (R$)" }).fill("150");
        await values.getByRole("button", { name: "Aplicar valores" }).click();
        await expect(first.getByText(/Custo neste atendimento:.*45,00/)).toBeVisible();
        await expect(first.getByText("R$ 300,00")).toBeVisible();
        await page.getByRole("heading", { name: "Serviços da Oficina" }).click();
      } else {
        if (!est009Reference) throw new Error("Referência fictícia EST-009 ausente.");
        await search.fill(est009Reference.toLowerCase());
        await page.getByRole("option", { name: /Alinhamento Fictício/ }).waitFor();
        await page.getByRole("button", { name: "Adicionar", exact: true }).click();
        await expect(page.locator(".order-item").filter({ hasText: "Alinhamento Fictício" })).toHaveCount(1);
        await page.getByRole("heading", { name: "Serviços da Oficina" }).click();
      }
    }
    if (entry.id === "servicos-oficina-desktop") {
      await page.getByRole("button", { name: "Novo serviço" }).click();
      const cost = page.getByRole("spinbutton", { name: "Custo do serviço/terceiros (R$)" });
      const price = page.getByRole("spinbutton", { name: "Preço de venda (R$)" });
      await cost.fill("100");
      await cost.press("Enter");
      await expect(price).toHaveValue("130");
      await price.fill("145");
      await expect(price).toHaveValue("145");
      await page.getByRole("button", { name: "Cancelar" }).click();
    }
    if (entry.route.includes("aba=tempos")) {
      await page.getByRole("tab", { name: "Catálogo de Tempos" }).waitFor({ state: "visible", timeout: 15000 });
      await page.getByText("Verificando acesso ao Catálogo de Tempos…").waitFor({ state: "hidden", timeout: 15000 });
      const brand = page.getByRole("combobox", { name: "Marca" });
      if (await brand.isVisible()) {
        await brand.fill("Marca Fictícia");
        await page.getByRole("option", { name: "Marca Fictícia" }).click();
        await page.getByRole("combobox", { name: "Modelo" }).fill("Modelo Fictício");
        await page.getByRole("option", { name: /Modelo Fictício/ }).click();
        await page.getByText("Inspeção Fictícia").waitFor({ state: "visible", timeout: 15000 });
        await page.getByRole("heading", { name: "Tempos técnicos" }).click();
      }
    }
    if (entry.id === "ops002-receipt-desktop") {
      await expect(page.locator('a[href="/resultados"]')).toHaveCount(0);
      await expect(page.getByRole('link', { name: 'Financeiro', exact: true })).toBeVisible();
    }
    await captureCardMachines(page, entry);
    await captureSettings(page, entry);
    await captureCad005(page, entry);
    if (contactCapture) {
      const whatsapp = page.getByRole("link", { name: /^Abrir WhatsApp de / }).first();
      await expect(whatsapp).toHaveAttribute("href", "https://wa.me/5500900000000");
      await expect(whatsapp).toHaveAttribute("target", "_blank");
      await expect(whatsapp).toBeVisible();
    }
    if (entry.id === "clientes-lista-a" || entry.id === "clientes-lista-a-desktop") {
      const editorButton = page.getByRole("region", { name: "Tabela de clientes" })
        .getByRole("button", { name: /^Editar / }).first();
      await expect(editorButton).toHaveText("Editar");
      await expect(editorButton).toBeVisible();
      await editorButton.click();
      const customerEditor = page.getByRole("dialog", { name: "Editar cliente", exact: true });
      await expect(customerEditor).toBeVisible();
      await customerEditor.getByRole("button", { name: "Cancelar", exact: true }).click();
      await expect(customerEditor).toHaveCount(0);
      const button = page.getByRole("button", { name: /^Visualizar veículos de / }).filter({ hasText: /^[1-9]/ }).first();
      await expect(button).toBeVisible();
      await button.click();
      const list = page.getByRole("dialog", { name: /^Veículos de / });
      await expect(list).toBeVisible();
      await list.getByRole("button", { name: "Editar veículo", exact: true }).first().click();
      const editor = page.getByRole("dialog", { name: "Editar veículo", exact: true });
      await expect(editor).toBeVisible();
      await editor.getByRole("button", { name: "Cancelar", exact: true }).click();
      await expect(list).toBeVisible();
      await list.getByRole("button", { name: "Fechar", exact: true }).last().click();
      await expect(list).toHaveCount(0);
    }
    if (/^veiculos-lista-a(?:-desktop)?$/.test(entry.id)) {
      const region = page.getByRole("region", { name: "Tabela de veículos" });
      const firstRow = region.locator("tbody tr").first();
      const history = firstRow.getByRole("button", { name: /^Histórico de / });
      const edit = firstRow.getByRole("button", { name: /^Editar / });
      await expect(history).toHaveText("Histórico");
      await expect(edit).toHaveText("Editar");
      await expect.poll(() => region.evaluate((element) => {
        const bounds = element.getBoundingClientRect();
        const buttons = element.querySelectorAll("tbody .register-row-actions button");
        return buttons.length > 0 && element.scrollWidth <= element.clientWidth + 1 &&
          Array.from(buttons).every((button) => {
            const rect = button.getBoundingClientRect();
            return rect.left >= bounds.left && rect.right <= bounds.right;
          });
      })).toBe(true);
      await edit.click();
      const editor = page.getByRole("dialog", { name: "Editar veículo", exact: true });
      await expect(editor).toBeVisible();
      await editor.getByRole("button", { name: "Cancelar", exact: true }).click();
      await expect(editor).toHaveCount(0);
    }
    if (entry.id.startsWith("historico-veiculo-")) {
      const workspace = await page.request.get(new URL("/api/workspace", baseUrl).toString());
      expect(workspace.ok()).toBeTruthy();
      const { vehicles, customers } = await workspace.json();
      const vehicle = vehicles.find((item) => item.id === `${fixtureTenant}-vehicle`);
      expect(vehicle).toBeDefined();
      let otherVehicle = vehicles.find((item) => item.plate === "HST0A01");
      if (!otherVehicle) {
        const response = await page.request.post(new URL("/api/vehicles", baseUrl).toString(), { data: {
          customer_id: vehicle.customer_id, brand: "Marca Fictícia", model: "Veículo de controle",
          plate: "HST0A01", year: 2020, km: 0, active: 1,
        } });
        expect(response.ok()).toBeTruthy();
        const { id } = await response.json();
        otherVehicle = { id, plate: "HST0A01", customer_id: vehicle.customer_id, km: 0 };
      }
      async function createOrder(item, label) {
        const response = await page.request.post(new URL("/api/orders", baseUrl).toString(), { data: {
          status: "quote", customer_id: item.customer_id, vehicle_id: item.id,
          entered_on: "2026-01-15", due_on: "", km: Number(item.km) || 0,
          problem: label, notes: "", discount: 0, items: [],
        } });
        expect(response.status()).toBe(201);
        const { id } = await response.json();
        const history = await page.request.get(new URL(`/api/vehicles/${item.id}/history`, baseUrl).toString());
        expect(history.ok()).toBeTruthy();
        const { entries } = await history.json();
        return entries.find((entry) => entry.id === id).number;
      }
      const order = await createOrder(vehicle, "Revisão fictícia de freios");
      const otherOrder = await createOrder(otherVehicle, "Atendimento de outro veículo");
      const fromCustomer = entry.id.includes("-clientes-");
      if (fromCustomer) {
        const customer = customers.find((item) => item.id === vehicle.customer_id);
        await page.getByRole("button", { name: `Visualizar veículos de ${customer.name}`, exact: true }).click();
      }
      await page.getByRole("button", { name: `Histórico de ${vehicle.plate}`, exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Histórico do veículo" });
      await expect(dialog.getByText(`OS #${order}`, { exact: true })).toBeVisible();
      await expect(dialog.getByText(`OS #${otherOrder}`, { exact: true })).toHaveCount(0);
      const [publicTab] = await Promise.all([
        page.waitForEvent("popup"),
        dialog.getByRole("button", { name: `Ver link do cliente da OS #${order}`, exact: true }).click(),
      ]);
      await publicTab.waitForURL(/\/p\/[a-f0-9]{64}\?preview=2$/);
      await publicTab.close();
      await expect(dialog).toBeVisible();

      const [ordersTab] = await Promise.all([
        page.waitForEvent("popup"),
        dialog.getByRole("link", { name: "Ver OS do veículo" }).click(),
      ]);
      await expect(ordersTab.getByRole("button", { name: "Remover filtro de veículo" })).toBeVisible();
      await expect(ordersTab.locator(".order-list-table")).toContainText(vehicle.plate);
      await expect(ordersTab.locator(".order-list-table")).not.toContainText(otherVehicle.plate);
      await ordersTab.close();
      await expect(dialog).toBeVisible();
      if (fromCustomer) {
        await dialog.getByRole("button", { name: "Fechar", exact: true }).last().click();
        const list = page.getByRole("dialog", { name: /^Veículos de / });
        await expect(list).toBeVisible();
        await list.getByRole("button", { name: `Histórico de ${vehicle.plate}`, exact: true }).click();
        await expect(dialog).toBeVisible();
      }
    }
    if (entry.route === "/catalogo") {
      await captureProducts(page, entry);
      await page.locator(".products-register-table .register-row-actions button").first().scrollIntoViewIfNeeded();
    }
    if (editFixture) {
      const edit = page.locator("button.button.small").filter({ hasText: /^\s*Editar\s*$/ }).first();
      await expect(edit.locator("svg")).toBeVisible();
      await edit.click();
      await expect(page.getByRole("dialog")).toBeVisible();
      await page.getByRole("dialog").getByRole("button", { name: "Cancelar", exact: true }).click();
      await expect(page.getByRole("dialog")).toHaveCount(0);
      await edit.scrollIntoViewIfNeeded();
      await expect(edit).toBeInViewport({ ratio: 1 });
      if (editFixture.phone) {
        const contacts = page.locator("td.supplier-contact");
        await expect(contacts.getByRole("link")).toHaveCount(1);
        await expect(contacts.getByText("contato@example.test")).toBeVisible();
        await expect(contacts.getByText("90000-0000", { exact: true })).toBeVisible();
        if (editFixture.seller) await expect(contacts.getByText(editFixture.seller)).toBeVisible();
        const link = contacts.getByRole("link", { name: "Abrir WhatsApp de " + editFixture.name });
        await expect(link).toHaveAttribute("href", "https://wa.me/5500900000000");
        await expect(link).toHaveAttribute("target", "_blank");
        await link.scrollIntoViewIfNeeded();
        await expect(link).toBeInViewport({ ratio: 1 });
      }
    }
    let stockRoute;
    if (entry.module === "10-estoque" && entry.image) {
      const workspaceUrl = new URL("/api/workspace", page.url()).toString();
      const workspaceResponse = await page.request.get(workspaceUrl);
      expect(workspaceResponse.ok()).toBeTruthy();
      const workspace = await workspaceResponse.json();
      const stockFixture = {
        id: "visual-stock-product", kind: "product", active: 1,
        name: "Filtro de óleo fictício para motores flex", sku: "FILTRO-FICTICIO-123",
        category: "Filtros", cost: 8050, price: 12590, stock: 1, minimum_stock: 2,
        cost_known: 1, stock_verified: 1,
      };
      stockRoute = async route => route.fulfill({ json: { ...workspace, catalog: [...workspace.catalog, stockFixture] } });
      await page.route("**/api/workspace", stockRoute);
      await page.reload({ waitUntil: "domcontentloaded" });
      await expect(page.getByRole("heading", { name: "Estoque", exact: true })).toBeVisible();
      await expect(page.getByRole("button", { name: "Importar nota fiscal" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Entrada em estoque" })).toBeVisible();
      await expect(page.getByRole("button", { name: "Importar do Sky" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Novo produto" })).toHaveCount(0);
      if (entry.id.includes("movimentacoes")) {
        await page.getByRole("button", { name: "Movimentações", exact: true }).click();
      }
      const stockRegion = page.getByRole("region", { name: entry.id.includes("movimentacoes") ? "Movimentações de estoque" : "Saldos de estoque" });
      await expect(stockRegion).toBeVisible();
      await expect.poll(() => stockRegion.evaluate((element) => element.getBoundingClientRect().right <= window.innerWidth)).toBe(true);
      if (!entry.id.includes("movimentacoes")) {
        await expect(stockRegion.getByText("Filtro de óleo fictício para motores flex")).toBeVisible();
        await expect(stockRegion.getByText("2 un.")).toBeVisible();
      }
    }
    await assertCapturePage(page, entry, expect, true);
    expect(executionErrors, "Erro JavaScript na captura " + entry.id).toEqual([]);
    const path = outputFor(entry);
    mkdirSync(dirname(path), { recursive: true });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.screenshot({ path, fullPage: !(entry.id.startsWith("cad005-") && /register|review/.test(entry.id)), animations: "disabled" });
    if (editFixture) await page.unroute(editUrl, editRoute);
    if (stockRoute) await page.unroute("**/api/workspace", stockRoute);
    if (contactCapture) await page.unroute("**/api/workspace", contactRoute);
    page.off("pageerror", collectError);
    return path;
  };
  let captures = 0;
  const loginShots = candidates.filter((entry) => entry.route === "/");
  if (loginShots.length) {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, deviceScaleFactor: 1 });
    const page = await context.newPage();
    for (const entry of loginShots) { await page.setViewportSize(entry.viewport === "desktop" ? { width: 1440, height: 1000 } : { width: 390, height: 844 }); await save(page, entry); captures++; }
    await context.close();
  }

  for (const tenant of [fixtureTenant]) {
    const entries = candidates.filter((entry) => entry.route !== "/" && /-b(?:-desktop)?$/.test(entry.id) === (tenant === "local-b"));
    if (!entries.length) continue;
    const credential = credentialFor(tenant);
    if (!credential) throw new Error(`Credencial fictícia de ${tenant} não encontrada.`);
    const context = await browser.newContext({ viewport: { width: 1440, height: 1000 }, deviceScaleFactor: 1 });
    const page = await context.newPage();
    await page.goto(baseUrl, { waitUntil: "domcontentloaded" });
    await page.getByLabel("E-mail", { exact: true }).fill(credential.email);
    await page.getByLabel("Senha", { exact: true }).fill(credential.password);
    const [loginResponse] = await Promise.all([page.waitForResponse((response) => response.url().endsWith("/api/login") && response.request().method() === "POST"), page.getByRole("button", { name: "Entrar na oficina" }).click()]);
    if (loginResponse.status() !== 200) throw new Error("A autenticação com a conta fictícia de teste falhou; nenhuma credencial foi exibida.");
    await expect(page.getByRole("heading", { name: "Por onde vamos começar?", exact: true })).toBeVisible({timeout:15000});
    for (const entry of entries) {
      await page.setViewportSize(entry.viewport === "desktop" ? { width: 1440, height: 1000 } : { width: 390, height: 844 });
      await save(page, entry);
      captures++;
    }
    await context.close();
  }

  if (!noWrite) {
    const commit = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    const now = new Date().toISOString().slice(0, 10);
    for (const entry of candidates) {
      entry.status = "capturada";
      entry.updatedAt = now;
      entry.commit = commit;
      entry.freshness = "atual";
      entry.reason = null;
    }
    writeFileSync(catalogPath, `${JSON.stringify(catalog, null, 2)}\n`);
    execFileSync(process.execPath, ["scripts/update-visual-library.mjs", "--write"], { stdio: "inherit" });
  }
  console.log(`Capturas reais concluídas: ${captures}. Módulo: ${moduleFilter || (args.includes("--affected") ? "arquivos alterados" : "todos com rota automatizável")}.`);
} finally {
  await browser?.close();
  if(capturedOrders.length||capturedProducts.length)execFileSync(process.execPath,["--import","tsx","scripts/ops002-visual-cleanup.ts",JSON.stringify(capturedOrders),JSON.stringify(capturedProducts)],{stdio:"inherit"});
  if (cad005Fixture) execFileSync(process.execPath, ["--import", "tsx", "scripts/cad005-visual-fixture.ts", "cleanup"], { stdio: "inherit" });
  if (appProcess) {
    appProcess.kill("SIGTERM");
    await Promise.race([new Promise((resolvePromise) => appProcess.once("exit", resolvePromise)), delay(5000)]);
    if (appProcess.exitCode === null) appProcess.kill("SIGKILL");
  }
}

