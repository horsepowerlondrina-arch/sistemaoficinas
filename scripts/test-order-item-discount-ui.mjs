import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";
if (process.env.VERCEL || process.env.NODE_ENV === "production") throw Error("ISOLATED_ONLY");
const output = resolve(process.env.RUNNER_TEMP || "/tmp", "order-item-discount-ui");
mkdirSync(output, { recursive: true });
const files = ["order-discount-fixture.html", "order-discount-fixture.tsx"];
if (files.some(existsSync)) throw Error("FIXTURE_ALREADY_EXISTS");
writeFileSync(files[0], '<div id="root"></div><script type="module" src="/order-discount-fixture.tsx"></script>');
writeFileSync(files[1], `
import React from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter, Routes, Route } from "react-router-dom";
import { AppContext } from "./src/lib/context";
import { OrderEditor } from "./src/pages/OrderEditor";
import { OrderPrint } from "./src/components/OrderPrint";
import "./src/styles.css";
import "./src/document.css";
const tenant = {id:"fictional",name:"Oficina Fictícia"};
const order = {id:"fixture",number:1001,status:"quote",kind:"quote",discount:0,total:79000,guest_name:"Cliente Fictício",guest_plate:"TST0A01",guest_vehicle:"Honda Civic",customer_name:"Cliente Fictício",plate:"TST0A01",brand:"Honda",model:"Civic",entered_on:"2026-12-19",due_on:"",km:85420,items:[
{id:"p1",kind:"product",catalog_id:"p1",name:"Filtro de óleo",quantity:1,price:8000,cost:4000},
{id:"p2",kind:"product",catalog_id:"p2",name:"Óleo do motor",quantity:1,price:24000,cost:12000},
{id:"s1",kind:"service",catalog_id:"s1",name:"Alinhamento",quantity:1,price:12000,cost:6000,partner_id:"partner",partner_name:"Alinhamento Fictício",service_details:{service_type:"private",cost_known:true}},
{id:"s2",kind:"service",catalog_id:"s2",name:"Revisão",quantity:1,price:35000,cost:0}]};
const ctx = {data:{orders:[order],customers:[],vehicles:[],catalog:order.items,professionals:[],modules:{},payment_settings:null},session:{role:"owner",tenant,user:{id:"fixture"}},refresh:async()=>{},notify:()=>{}};
const print = location.search.includes("print");
const printable = {...order,discount:25000,total:30000,items:order.items.map(item=>({...item,discounted:["p1","s1"].includes(item.id)?1:0,not_approved:item.id==="p2"?1:0}))};
createRoot(document.getElementById("root")!).render(print ? <OrderPrint publicView order={printable} tenant={tenant}/> : <MemoryRouter initialEntries={["/ordens/fixture/editar"]}><AppContext.Provider value={ctx as any}><main style={{padding:24,maxWidth:1200,margin:"auto"}}><Routes><Route path="/ordens/:id/editar" element={<OrderEditor/>}/></Routes></main></AppContext.Provider></MemoryRouter>);
`);
const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", "5196", "--strictPort"], {stdio:"ignore"});
let browser;
try {
  const url = "http://127.0.0.1:5196/" + files[0];
  let ready = false;
  for (let i=0; i<60; i++) {
    try { if ((await fetch(url)).ok) { ready = true; break; } } catch {}
    await delay(250);
  }
  if (!ready) throw Error("FIXTURE_UNAVAILABLE");
  browser = await chromium.launch({executablePath: process.env.BUDGET_CHROMIUM});
  for (const [name,width,height] of [["desktop",1366,768],["mobile",390,844]]) {
    const page = await browser.newPage({viewport:{width,height}});
    await page.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort());
    await page.route("**/api/**", route => route.fulfill({json: route.request().url().includes("repair-services/config") ? {enabled:false,catalog_status:"not_contracted",categories:[],service_markup_bps:0} : {items:[],has_more:false}}));
    await page.goto(url);
    await page.getByRole("button",{name:/Produtos/}).first().click();
    const filter = page.locator(".order-item").filter({hasText:"Filtro de óleo"});
    await filter.getByRole("button",{name:"Desconto",exact:true}).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.screenshot({path:resolve(output,"confirm-"+name+".png"),animations:"disabled"});
    await page.getByRole("button",{name:"Confirmar desconto"}).click();
    await expect(filter.locator("s").first()).toHaveText("Filtro de óleo");
    await expect(page.locator(".summary-total")).toContainText("710,00");
    await page.screenshot({path:resolve(output,"products-"+name+".png"),fullPage:true,animations:"disabled"});
    await page.getByRole("button",{name:/Serviços/}).first().click();
    const service = page.locator(".order-item").filter({hasText:"Alinhamento"});
    await expect(service.getByText(/Parceiro: Alinhamento Fictício/)).toBeVisible();
    await service.getByRole("button",{name:"Desconto",exact:true}).click();
    await page.getByRole("button",{name:"Confirmar desconto"}).click();
    await expect(page.locator(".summary-total")).toContainText("590,00");
    await page.screenshot({path:resolve(output,"services-"+name+".png"),fullPage:true,animations:"disabled"});
    await service.getByRole("button",{name:"Reverter desconto",exact:true}).click();
    await page.getByRole("dialog").getByRole("button",{name:"Reverter desconto"}).click();
    await expect(page.locator(".summary-total")).toContainText("710,00");
    await service.getByRole("button",{name:"Não aprovado",exact:true}).click();
    await page.getByRole("dialog").getByRole("button",{name:"Confirmar",exact:true}).click();
    await expect(page.getByText("Itens não aprovados pelo cliente")).toBeVisible();
    await expect(page.locator(".summary-total")).toContainText("590,00");
    await page.getByRole("button",{name:/Produtos/}).first().click();
    await page.locator(".order-item").filter({hasText:"Óleo do motor"}).getByRole("button",{name:"Não aprovado",exact:true}).click();
    await page.getByRole("dialog").getByRole("button",{name:"Confirmar",exact:true}).click();
    await expect(page.locator(".summary-total")).toContainText("350,00");
    await expect(page.getByText(/Total não aprovado/)).toContainText("360,00");
    await page.screenshot({path:resolve(output,"rejected-"+name+".png"),fullPage:true,animations:"disabled"});
    await page.locator(".work-order-line").filter({hasText:"Alinhamento"}).getByRole("button",{name:"Reverter",exact:true}).click();
    await page.getByRole("dialog").getByRole("button",{name:"Reverter",exact:true}).click();
    await expect(service).toBeVisible();
    await expect(page.locator(".summary-total")).toContainText("470,00");
    await page.close();
  }
  const page = await browser.newPage({viewport:{width:1366,height:900}});
  await page.goto(url+"?print");
  await expect(page.locator(".hp-print-order s").filter({hasText:"Filtro de óleo"})).toBeVisible();
  await expect(page.locator(".hp-print-grand-total")).toContainText("300,00");
  await expect(page.locator(".hp-print-order")).not.toContainText("Parceiro:");
  await expect(page.locator(".hp-print-notes")).toContainText("Óleo do motor");
  await expect(page.locator(".hp-print-notes")).not.toContainText(/Total não aprovado|240,00/);
  await expect(page.locator(".hp-print-table").filter({hasText:"Óleo do motor"})).toHaveCount(0);
  await page.screenshot({path:resolve(output,"document.png"),fullPage:true,animations:"disabled"});
  await page.emulateMedia({media:"print"});
  await page.pdf({path:resolve(output,"document.pdf"),preferCSSPageSize:true,printBackground:false});
  console.log("Desconto integral, reversão e documento verificados com componentes reais.");
} finally {
  await browser?.close();
  server.kill("SIGTERM");
  for (const file of files) rmSync(file,{force:true});
}
