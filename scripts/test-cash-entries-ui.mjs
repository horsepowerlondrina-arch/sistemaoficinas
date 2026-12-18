import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";
if (process.env.VERCEL || process.env.NODE_ENV === "production")
  throw Error("ISOLATED_ONLY");
const output = resolve(process.env.RUNNER_TEMP || "/tmp", "cash-entries-ui");
mkdirSync(output, { recursive: true });
const files = ["cash-entries-fixture.html", "cash-entries-fixture.tsx"];
if (files.some(existsSync)) throw Error("FIXTURE_ALREADY_EXISTS");
writeFileSync(
  files[0],
  '<div id="root"></div><script type="module" src="/cash-entries-fixture.tsx"></script>',
);
writeFileSync(
  files[1],
  `import React from 'react';import{createRoot}from'react-dom/client';import{MemoryRouter,Routes,Route}from'react-router-dom';import{AppContext}from'./src/lib/context';import{CashControl}from'./src/pages/CashControl';import{Expenses}from'./src/pages/Expenses';import{OrderView}from'./src/pages/OrderView';import'./src/styles.css';const expense=new URLSearchParams(location.search).has('expenses');const orderView=new URLSearchParams(location.search).has('order-view');const ctx={data:{orders:[{id:'order',number:1001,status:'open',kind:'order',entered_on:'2026-12-17',due_on:'2026-12-17',total:10001,discount:0,items:[],notes:'',problem:''}],customers:[],vehicles:[],professionals:[],receivables:[],installments:[],cash:[],cash_accounts:[{id:'account',name:'Conta fictícia',active:1}]},session:{role:new URLSearchParams(location.search).has('denied')?'operator':'owner',tenant:{id:'fictional',name:'Oficina fictícia'}},notify:()=>{},refresh:async()=>{}};createRoot(document.getElementById('root')!).render(<MemoryRouter initialEntries={[orderView?'/ordens/order':expense?'/financeiro?order=order':'/financeiro/caixa']}><AppContext.Provider value={ctx as any}><main style={{padding:24,maxWidth:1200,margin:'auto'}}>{orderView?<Routes><Route path='/ordens/:id' element={<OrderView/>}/><Route path='/financeiro' element={<Expenses/>}/></Routes>:expense?<Expenses/>:<CashControl/>}</main></AppContext.Provider></MemoryRouter>);`,
);
const server = spawn(
  process.execPath,
  [
    "node_modules/vite/bin/vite.js",
    "--host",
    "127.0.0.1",
    "--port",
    "5193",
    "--strictPort",
  ],
  { stdio: "ignore" },
);
let browser;
try {
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch("http://127.0.0.1:5193")).ok) break;
    } catch {}
    await delay(250);
  }
  browser = await chromium.launch({
    headless: true,
    ...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
      : {}),
  });
  for (const viewport of ["desktop", "mobile"]) {
    const page = await browser.newPage({
      viewport:
        viewport === "desktop"
          ? { width: 1440, height: 1000 }
          : { width: 390, height: 844 },
    });
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    const day = new Intl.DateTimeFormat("sv-SE", {
      timeZone: "America/Sao_Paulo",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    const rows = [
      {
        id: "energy",
        description: "Energia fictícia",
        supplier: "Fornecedor fictício",
        category: "Água, energia, telefone e internet",
        amount: 3333,
        due_on: day,
        status: "open",
        notes: "",
        order_id: null,
      },
    ];
    const movements = [];
    let balance = 10000;
    const requests = [];
    await page.route("**/api/**", async (route) => {
      const req = route.request(),
        path = new URL(req.url()).pathname;
      if (path === "/api/documents/order/order") return route.fulfill({json:{legacy:false,revisions:[]}});
      if (path === "/api/cash-control")
        return route.fulfill({
          json: {
            accounts: [
              {
                id: "account",
                name: "Conta fictícia",
                kind: "bank",
                opening_on: "2020-01-01",
                opening_balance: 10000,
                active: 1,
                balance,
              },
            ],
            movements,
            legacy_count: 0,
          },
        });
      if (path === "/api/expenses")
        return route.fulfill({
          json: { templates: [], payables: rows, manual_entries: [] },
        });
      if (path === "/api/cash-movements") {
        const body = req.postDataJSON();
        requests.push(body);
        expect(body.request_id).toMatch(/^[a-f0-9-]{36}$/);
        if (body.direction === "in") {
          expect(body.category).toBe("Aporte de sócio");
          expect(body.amount).toBe(10001);
          expect(body.payable_id).toBeNull();
        } else if (body.payable_id) {
          expect(body.payable_id).toBe("energy");
          expect(rows.length).toBe(1);
          rows[0].status = "paid";
          rows[0].paid_on = day;
        } else {
          expect(body.category).toBe("Serviços de terceiros");
          expect(body.order_id).toBe("order");
          rows.push({
            id: "third",
            ...body,
            amount: 25000,
            status: "paid",
            due_on: day,
            paid_on: day,
            order_number: 1001,
          });
        }
        balance += body.direction === "in" ? body.amount : -body.amount;
        movements.push({
          id: "m" + requests.length,
          account_id: "account",
          account_name: "Conta fictícia",
          day,
          amount: body.direction === "in" ? body.amount : -body.amount,
          gross_amount: body.direction === "in" ? body.amount : 0,
          fee_amount: 0,
          description: body.description,
          method: body.method,
          origin: body.direction === "in" ? "receipt" : "expense",
          category: body.category,
          order_number: body.order_id ? 1001 : null,
        });
        return route.fulfill({ json: { ok: true } });
      }
      throw Error("Unexpected " + req.method() + " " + path);
    });
    await page.goto("http://127.0.0.1:5193/cash-entries-fixture.html");
    await expect(
      page.getByRole("button", { name: "Registrar entrada", exact: true }),
    ).toBeEnabled();
    await page.screenshot({
      path: resolve(output, `cash-entries-main-${viewport}.png`),
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Registrar entrada", exact: true })
      .click();
    await page
      .getByRole("combobox", { name: "Conta de entrada", exact: true })
      .selectOption("account");
    await page
      .getByRole("combobox", { name: "Categoria", exact: true })
      .selectOption("Aporte de sócio");
    await page.getByLabel("Valor (R$)", { exact: true }).fill("100.01");
    await page.getByLabel("Descrição", { exact: true }).fill("Aporte fictício");
    await page.screenshot({
      path: resolve(output, `cash-entries-in-${viewport}.png`),
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Confirmar entrada", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page
      .getByRole("button", { name: "Registrar saída", exact: true })
      .click();
    await page
      .getByRole("combobox", { name: "Origem da saída", exact: true })
      .selectOption("new");
    await page.getByLabel("Valor (R$)", { exact: true }).fill("33.33");
    await page
      .getByLabel("Descrição", { exact: true })
      .fill("Energia fictícia");
    await expect(
      page.getByText(
        "Já existe uma conta semelhante. Confira antes de criar outra despesa.",
      ),
    ).toBeVisible();
    await page
      .getByRole("button", { name: "Usar esta conta", exact: true })
      .click();
    await page
      .getByRole("combobox", { name: "Conta de saída", exact: true })
      .selectOption("account");
    await page.screenshot({
      path: resolve(output, `cash-entries-existing-${viewport}.png`),
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Confirmar pagamento", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await page
      .getByRole("button", { name: "Registrar saída", exact: true })
      .click();
    await page
      .getByRole("combobox", { name: "Origem da saída", exact: true })
      .selectOption("new");
    await page
      .getByRole("combobox", { name: "Conta de saída", exact: true })
      .selectOption("account");
    await page
      .getByRole("combobox", { name: "Categoria", exact: true })
      .selectOption("Serviços de terceiros");
    await page
      .getByRole("combobox", { name: "Vincular à OS", exact: true })
      .selectOption("order");
    await page.getByLabel("Valor (R$)", { exact: true }).fill("250.00");
    await page
      .getByLabel("Descrição", { exact: true })
      .fill("Terceiro fictício");
    await expect(
      page.getByRole("button", { name: "Confirmar pagamento", exact: true }),
    ).toBeInViewport();
    await page.screenshot({
      path: resolve(output, `cash-entries-third-${viewport}.png`),
      fullPage: true,
    });
    await page
      .getByRole("button", { name: "Confirmar pagamento", exact: true })
      .click();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    expect(requests.length).toBe(3);
    expect(rows.length).toBe(2);
    await page.goto(
      "http://127.0.0.1:5193/cash-entries-fixture.html?expenses=1",
    );
    await expect(
      page.getByRole("link", { name: "OS #1001", exact: true }),
    ).toBeVisible();
    await expect(
      page.getByText("Energia fictícia", { exact: true }),
    ).toHaveCount(0);
    await page.screenshot({
      path: resolve(output, `cash-entries-payables-${viewport}.png`),
      fullPage: true,
    });
    await page.goto("http://127.0.0.1:5193/cash-entries-fixture.html?order-view=1");
    await expect(page.getByRole('button',{name:'Contas de terceiros',exact:true})).toBeVisible();
    await page.screenshot({path:resolve(output,`cash-entries-order-view-${viewport}.png`),fullPage:true});
    await page.getByRole('button',{name:'Contas de terceiros',exact:true}).click();
    await expect(page.getByRole('link',{name:'OS #1001',exact:true})).toBeVisible();
    await page.goto("http://127.0.0.1:5193/cash-entries-fixture.html?denied=1");
    await expect(
      page
        .getByRole("heading", { name: "Controle de caixa", exact: true })
        .first(),
    ).toBeVisible();
    await expect(
      page.getByRole("button", { name: "Registrar entrada", exact: true }),
    ).toHaveCount(0);
    await expect(
      page.getByRole("button", { name: "Registrar saída", exact: true }),
    ).toHaveCount(0);
    expect(errors).toEqual([]);
    await page.close();
  }
  console.log(
    "Cash entries, existing payable deduplication, third-party OS link and desktop/mobile passed. Fictional API only.",
  );
} finally {
  await browser?.close();
  server.kill("SIGTERM");
  for (const file of files) rmSync(file, { force: true });
}
