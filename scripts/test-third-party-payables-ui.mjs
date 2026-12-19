import { spawn } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";

if (process.env.VERCEL || process.env.NODE_ENV === "production") throw Error("ISOLATED_ONLY");
const output = resolve(process.env.RUNNER_TEMP || "/tmp", "third-party-payables-ui");
mkdirSync(output, { recursive: true });
const files = ["third-party-fixture.html", "third-party-fixture.tsx"];
if (files.some(existsSync)) throw Error("FIXTURE_EXISTS");
writeFileSync(files[0], '<div id="root"></div><script type="module" src="/third-party-fixture.tsx"></script>');
writeFileSync(files[1], `
import React from "react";
import { createRoot } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { WorkshopServices } from "./src/components/RepairServicePicker";
import { Expenses } from "./src/pages/Expenses";
import { AppContext } from "./src/lib/context";
import "./src/styles.css";
const ctx={data:{orders:[],cash:[]},session:{role:"owner",tenant:{name:"Oficina Fictícia"}},notify:()=>{}};
createRoot(document.getElementById("root")!).render(<MemoryRouter><AppContext.Provider value={ctx as any}><main style={{padding:24,maxWidth:1200,margin:"auto"}}>{location.search.includes("payables")?<Expenses/>:<WorkshopServices/>}</main></AppContext.Provider></MemoryRouter>);
`);
const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js","--host","127.0.0.1","--port","5198","--strictPort"], {stdio:"ignore"});
let browser;
try {
  const url = "http://127.0.0.1:5198/" + files[0];
  let ready = false;
  for(let i=0;i<60;i++){try{if((await fetch(url)).ok){ready=true;break;}}catch{} await delay(250);}
  if(!ready) throw Error("FIXTURE_UNAVAILABLE");
  browser = await chromium.launch({executablePath:process.env.BUDGET_CHROMIUM});
  for(const [viewport,width,height] of [["desktop",1366,900],["mobile",390,844]]) {
    const page = await browser.newPage({viewport:{width,height}});
    const partner = {id:"partner",name:"Retífica Fictícia",active:1};
    let service = null;
    const payable = {id:"payable",description:"Retífica do cabeçote",supplier:partner.name,category:"Serviços de terceiros",amount:50000,due_on:"",status:"open",order_id:"order",order_number:1001,order_item_id:"item",notes:""};
    payable.due_on = await page.evaluate(() => new Date().toISOString().slice(0,10));
    await page.route("**/api/**", async route => {
      const request = route.request(), path = new URL(request.url()).pathname;
      if(path==="/api/partners") return route.fulfill({json:[partner,{id:"inactive",name:"Parceiro inativo",active:0}]});
      if(path==="/api/workshop-service-categories") return route.fulfill({json:{items:[]}});
      if(path==="/api/workshop-services" && request.method()==="POST"){
        const data=request.postDataJSON();
        expect(data.partner_id).toBe(partner.id);
        expect(data.cost).toBe(50000);
        service={...data,id:"service",active:1,partner_name:partner.name};
        return route.fulfill({json:{id:service.id}});
      }
      if(path==="/api/workshop-services") return route.fulfill({json:{items:service?[service]:[],has_more:false}});
      if(path==="/api/expenses") return route.fulfill({json:{templates:[],payables:[payable]}});
      throw Error("Unexpected API "+request.method()+" "+path);
    });
    await page.goto(url);
    await page.getByRole("button",{name:"Novo serviço"}).click();
    const dialog=page.getByRole("dialog");
    await dialog.getByLabel("Descrição",{exact:true}).fill("Retífica do cabeçote");
    await dialog.getByRole("combobox",{name:/Parceiro/}).selectOption(partner.id);
    await dialog.getByLabel("Custo do serviço/terceiros (R$)",{exact:true}).fill("500");
    await dialog.getByLabel("Preço de venda (R$)",{exact:true}).fill("700");
    await expect(dialog.getByText(/Ao aprovar a OS/)).toBeVisible();
    await page.screenshot({path:resolve(output, "service-form-"+viewport+".png"),fullPage:true,animations:"disabled"});
    await dialog.getByRole("button",{name:"Salvar cadastro"}).click();
    await expect(page.getByText(/Parceiro: Retífica Fictícia/)).toBeVisible();
    await page.screenshot({path:resolve(output, "services-"+viewport+".png"),fullPage:true,animations:"disabled"});
    await page.goto(url+"?payables");
    await expect(page.getByText("Retífica Fictícia · Serviço da OS",{exact:true})).toBeVisible();
    await expect(page.getByRole("button",{name:"Cancelar",exact:true})).toHaveCount(0);
    await page.screenshot({path:resolve(output, "payables-"+viewport+".png"),fullPage:true,animations:"disabled"});
    await page.getByRole("button",{name:"Editar",exact:true}).click();
    await expect(dialog.getByLabel("Valor (R$)")).not.toBeEditable();
    await expect(dialog.getByLabel("Vencimento")).toBeEditable();
    await page.close();
  }
  console.log("Parceiro, cadastro e conta automática vinculada verificados no desktop e celular.");
} finally {
  await browser?.close(); server.kill("SIGTERM"); for(const file of files) rmSync(file,{force:true});
}
