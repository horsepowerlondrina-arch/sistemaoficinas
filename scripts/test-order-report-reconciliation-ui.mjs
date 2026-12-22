import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";

if (process.env.VERCEL || process.env.NODE_ENV === "production") throw Error("ISOLATED_ONLY");
const output = resolve(process.env.RUNNER_TEMP || "/tmp", "order-report-reconciliation-ui");
mkdirSync(output, { recursive: true });
const files = ["order-report-reconciliation-fixture.html", "order-report-reconciliation-fixture.tsx"];
if (files.some(existsSync)) throw Error("FIXTURE_ALREADY_EXISTS");
writeFileSync(files[0], '<div id="root"></div><script type="module" src="/order-report-reconciliation-fixture.tsx"></script>');
writeFileSync(files[1], `
import React from "react";
import { createRoot } from "react-dom/client";
import { OrderResultReport } from "./src/components/OrderResultReport";
import { GainsReport } from "./src/pages/GainsReport";
import { PartsProfit } from "./src/pages/PartsProfit";
import { ServicesProfit } from "./src/pages/ServicesProfit";
import { AppContext } from "./src/lib/context";
import { BrowserRouter, MemoryRouter, Routes, Route, Link } from "react-router-dom";
import { Orders } from "./src/pages/Orders";
import { orderResult, selectReportOrders, finalizedReportOrders } from "./src/lib/orderReports";
import "./src/styles.css";
const params = new URLSearchParams(location.search);
const filters = {from:"2024-12-01",to:"2024-12-31",basis:params.has("payment")?"payment":"completion",statuses:[]};
const orders = ["Sem pagamento","Pagamento parcial","Quitada","Cartão confirmado a liquidar","Taxa repassada"].map((customer_name,index)=>({
 id:"o"+index,number:1001+index,customer_name,plate:"TST0A01",status:"completed",
 display_status:index<2?"awaiting_payment":"completed",entered_on:"2024-12-01",completed_on:"2024-12-05T15:00:00Z",
 total:50000,discount:10000,items:[
 {id:"p"+index,kind:"product",name:"Peça cortesia",price:10000,quantity:1,cost:4000,discounted:1},
 {id:"s"+index,kind:"service",name:"Serviço cobrado",price:50000,quantity:1,cost:15000,discounted:0}]
}));
orders[4].items[0].name="Filtro de óleo";
orders[0].items.push({id:"gift-service",kind:"service",name:"Serviço de cortesia",price:10000,quantity:1,cost:0,discounted:1});
orders[0].discount+=10000;
const data = {receivables:[],installments:[],cash:[]};
for (let index=0;index<orders.length;index++){
 const id="r"+index, method=index>2?"Cartão de crédito":"Pix";
 const gross=index===4?51546:50000, fee=index===3?1500:index===4?1546:0, paid=index===1?20000:gross;
 const date=index===3?"2099-12-21":"2024-12-10";
 data.receivables.push({id,order_id:orders[index].id,amount:50000,gross_total:gross,status:index<2?"open":"paid",plan_configured:index===0?0:1,method,card_sale_on:index>2?"2024-12-10":"",interest_bps:0});
 if(!index)continue;
 const part={id:"i"+index,receivable_id:id,status:"paid",paid_at:date,principal:index===1?20000:50000,gross:paid,net:paid-fee,fee,method,interest_bps:0,pass_card_fee:index===4?1:0};
 data.installments.push(part);
 data.cash.push({id:"c"+index,receivable_id:id,installment_id:part.id,method,gross_amount:paid,amount:part.net,fee_amount:fee,created_at:date});
 if(index===1)data.installments.push({id:"i1b",receivable_id:id,status:"open",principal:30000,gross:30000,fee:0,net:30000,method:"Pix"});
}
const results = finalizedReportOrders(selectReportOrders(orders as any,filters as any,data)).map(o=>orderResult(o,data));
const ctx={data:{...data,orders},session:{role:"owner",tenant:{name:"Oficina Fictícia"}},notify:()=>{}};
const filterOrders = orders.slice(0,4).map((o,index)=>({...o,customer_name:["Cliente com peça recusada","Cliente com serviço recusado","Cliente autorizou tudo","Cliente fora do período"][index],entered_on:index===3?"2024-11-30":"2024-12-01",items:[{id:"filter"+index,kind:index===1?"service":"product",name:index===1?"Alinhamento":"Pastilha de freio",quantity:1,price:10000,not_approved:index===2?0:1}]}));
const filterCtx = {...ctx,data:{...data,orders:filterOrders,customers:[],vehicles:[]},session:{role:"owner",user:{id:"fixture"},tenant:{id:"fixture",name:"Oficina Fictícia"}}};
createRoot(document.getElementById("root")!).render(params.has("filter") ? <MemoryRouter initialEntries={["/ordens?status=all"]}><AppContext.Provider value={filterCtx as any}><main style={{padding:24,maxWidth:1200,margin:"auto"}}><Routes><Route path="/ordens" element={<Orders/>}/><Route path="/ordens/:id" element={<Link to="/ordens">Voltar à lista</Link>}/></Routes></main></AppContext.Provider></MemoryRouter> : (params.has("gains")||params.has("parts")||params.has("services")) ? <BrowserRouter><AppContext.Provider value={ctx as any}><main style={{padding:24,maxWidth:1200,margin:"auto"}}>{params.has("parts")?<PartsProfit/>:params.has("services")?<ServicesProfit/>:<GainsReport/>}</main></AppContext.Provider></BrowserRouter> : <OrderResultReport results={results} filters={filters as any} search="" company="Oficina Fictícia" initialHourlyRate={10000} onClose={()=>{}} onExcel={()=>{}} exporting={false}/>);
`);
const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", "5197", "--strictPort"], { stdio: "ignore" });
let browser;
try {
  const url = "http://127.0.0.1:5197/" + files[0];
  let ready = false;
  for(let i=0;i<60;i++) {
    try { if((await fetch(url)).ok){ready=true;break;} } catch {}
    await delay(250);
  }
  if(!ready)throw Error("FIXTURE_UNAVAILABLE");
  browser=await chromium.launch({executablePath:process.env.BUDGET_CHROMIUM});
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  await page.route("**/*",route=>new URL(route.request().url()).hostname==="127.0.0.1"?route.continue():route.abort());
  await page.goto(url);
  const dialog=page.getByRole("dialog");
  await expect(dialog.getByText("Cartão confirmado, aguardando liquidação.",{exact:true})).toBeVisible();
  await expect(dialog.locator(".os-result-order").filter({hasText:"Pagamento parcial"})).toContainText("300,00");
  await expect(dialog.locator(".os-result-order").filter({hasText:"OS 1005 · Taxa repassada"})).toContainText("310,00");
  await expect(dialog.locator(".os-category-summary")).toContainText("1.535,00");
  await page.screenshot({path:resolve(output,"detailed-desktop.png"),fullPage:true,animations:"disabled"});
  await page.emulateMedia({media:"print"});
  await page.pdf({path:resolve(output,"detailed.pdf"),preferCSSPageSize:true,printBackground:false});
  await page.emulateMedia({media:"screen"});
  await dialog.getByText("Compacto",{exact:true}).click();
  await page.screenshot({path:resolve(output,"compact-desktop.png"),fullPage:true,animations:"disabled"});
  await page.emulateMedia({media:"print"});
  await page.pdf({path:resolve(output,"compact.pdf"),preferCSSPageSize:true,printBackground:false});
  await page.emulateMedia({media:"screen"});
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:resolve(output,"compact-mobile.png"),fullPage:true,animations:"disabled"});
  await page.setViewportSize({width:1440,height:1000});
  await page.goto(url+"?payment");
  await expect(dialog.getByRole("heading",{name:/Recebimentos das OS/})).toBeVisible();
  await expect(dialog.locator(".os-category-summary")).toContainText("1.200,00");
  await expect(dialog.locator(".os-result-order")).toHaveCount(3);
  await expect(dialog.locator(".os-category-summary").getByText("Faturamento das OS",{exact:true})).toHaveCount(0);
  await dialog.getByText("Compacto",{exact:true}).click();
  await page.screenshot({path:resolve(output,"payment-desktop.png"),fullPage:true,animations:"disabled"});
  await page.emulateMedia({media:"print"});
  await page.pdf({path:resolve(output,"payment.pdf"),preferCSSPageSize:true,printBackground:false});
  await page.emulateMedia({media:"screen"});
  await page.goto(url+"?gains");
  await page.getByLabel("De",{exact:true}).fill("2024-12-01");
  await page.getByLabel("Até",{exact:true}).fill("2024-12-31");
  await page.getByRole("button",{name:"Aplicar filtros"}).click();
  await expect(page.getByText("Lucro estimado de toda a OS",{exact:false})).toContainText("1.535,00");
  await expect(page.getByText("Saldo cliente atual",{exact:false})).toContainText("800,00");
  await page.screenshot({path:resolve(output,"gains-desktop.png"),fullPage:true,animations:"disabled"});
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:resolve(output,"gains-mobile.png"),fullPage:true,animations:"disabled"});
  for(const [kind,description] of [["parts","Peça cortesia"],["services","Serviço de cortesia"]]){
    await page.goto(url+"?"+kind);
    await page.getByLabel("Finalizadas de",{exact:true}).fill("2024-12-01");
    await page.getByLabel("Até",{exact:true}).fill("2024-12-31");
    await expect(page.getByRole("row").filter({hasText:description}).first()).toContainText("Desconto integral");
    await page.setViewportSize({width:1440,height:1000});
    const download = page.waitForEvent("download");
    await page.getByRole("button",{name:"Baixar Excel",exact:true}).click();
    const workbook = await download;
    await workbook.saveAs(resolve(output,kind+".xlsx"));
    await page.getByRole("button",{name:"Relatório / PDF"}).click();
    await expect(dialog.getByText("Oficina Fictícia",{exact:false})).toContainText("01/12/2024");
    await expect(dialog.getByText(description,{exact:false}).first()).toBeVisible();
    await expect(dialog.locator(".report-summary")).toContainText(kind==="parts"?"200,00":"1.750,00");
    await page.emulateMedia({media:"print"});
    await page.pdf({path:resolve(output,kind+".pdf"),preferCSSPageSize:true,printBackground:false});
    await page.emulateMedia({media:"screen"});
    await page.goto(url+"?"+kind);
    await page.getByLabel("Finalizadas de",{exact:true}).fill("2024-12-01");
    await page.getByLabel("Até",{exact:true}).fill("2024-12-31");
    const search = page.getByRole("searchbox", {name:kind==="parts"?"Nome da peça":"Nome do serviço"});
    const term = kind==="parts"?"PECA CORTESIA":"SERVICO DE CORTESIA";
    const excluded = kind==="parts"?"Filtro de óleo":"Serviço cobrado";
    await search.fill(term);
    await expect(page.locator("tbody tr")).toHaveCount(kind==="parts"?4:1);
    await expect(page.locator("tbody")).not.toContainText(excluded);
    await page.screenshot({path:resolve(output,kind+"-desktop.png"),fullPage:true,animations:"disabled"});
    await page.setViewportSize({width:390,height:844});
    await page.screenshot({path:resolve(output,kind+"-mobile.png"),fullPage:true,animations:"disabled"});
    await page.setViewportSize({width:1440,height:1000});
    const filteredDownload = page.waitForEvent("download");
    await page.getByRole("button",{name:"Baixar Excel",exact:true}).click();
    await (await filteredDownload).saveAs(resolve(output,kind+"-filtered.xlsx"));
    await page.getByRole("button",{name:"Relatório / PDF"}).click();
    await expect(dialog.getByText("Nome do item: "+term,{exact:true})).toBeVisible();
    await expect(dialog.locator("tbody")).not.toContainText(excluded);
    await expect(dialog.locator(".report-summary")).toContainText(kind==="parts"?"160,00":"0,00");
    await page.emulateMedia({media:"print"});
    await page.pdf({path:resolve(output,kind+"-filtered.pdf"),preferCSSPageSize:true,printBackground:false});
    await page.emulateMedia({media:"screen"});
    await page.goto(url+"?"+kind);
    await page.getByLabel("Finalizadas de",{exact:true}).fill("2024-12-01");
    await page.getByLabel("Até",{exact:true}).fill("2024-12-31");
    await search.fill("item inexistente");
    await expect(page.getByText("Nenhum item encontrado no período")).toBeVisible();
    await search.fill("");
    await expect(page.locator("tbody tr")).toHaveCount(kind==="parts"?5:6);
    await page.getByLabel("Finalizadas de",{exact:true}).fill("2024-12-06");
    await page.getByLabel("Até",{exact:true}).fill("2024-12-31");
    await expect(page.getByRole("row")).toHaveCount(0);
    await page.getByRole("button",{name:"Relatório / PDF"}).click();
    await expect(dialog.getByText(/Nenhuma venda/)).toBeVisible();
    await page.setViewportSize({width:390,height:844});
  }
  await page.setViewportSize({width:1366,height:768});
  await page.goto(url+"?filter");
  await page.getByText("Filtros da consulta",{exact:false}).click();
  await page.getByLabel("De",{exact:true}).fill("2024-12-01");
  await page.getByLabel("Até",{exact:true}).fill("2024-12-31");
  await page.getByLabel("Somente OS com itens não aprovados").check();
  await page.getByRole("button",{name:"Aplicar filtros"}).click();
  await expect(page.locator(".panel-foot")).toContainText("2 ordens de serviço");
  await expect(page.locator(".orders-list-page")).not.toContainText("Cliente autorizou tudo");
  await expect(page.locator(".orders-list-page")).not.toContainText("Cliente fora do período");
  await page.screenshot({path:resolve(output,"not-approved-list.png"),fullPage:true,animations:"disabled"});
  await page.getByLabel("Exibir como").selectOption("kanban");
  await expect(page.locator(".panel-foot")).toContainText("2 ordens de serviço");
  await page.screenshot({path:resolve(output,"not-approved-kanban.png"),fullPage:true,animations:"disabled"});
  await page.locator(".order-kanban-card").filter({hasText:"Cliente com peça recusada"}).first().click();
  await page.getByRole("link",{name:"Voltar à lista"}).click();
  await expect(page.locator(".panel-foot")).toContainText("2 ordens de serviço");
  await page.getByText("Filtros da consulta",{exact:false}).click();
  await expect(page.getByLabel("Somente OS com itens não aprovados")).toBeChecked();
  await page.getByLabel("Exibir como").selectOption("list");
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:resolve(output,"not-approved-mobile.png"),fullPage:true,animations:"disabled"});
  await page.getByRole("button",{name:"Limpar filtros"}).click();
  await expect(page.getByLabel("Somente OS com itens não aprovados")).not.toBeChecked();
  await expect(page.locator(".panel-foot")).toContainText("4 ordens de serviço");
  console.log("Relatório de OS, ganhos, pagamentos e filtro de itens não aprovados verificados.");
} finally {
  await browser?.close();
  server.kill("SIGTERM");
  for(const file of files)rmSync(file,{force:true});
}
