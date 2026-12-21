import { spawn } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";
if (process.env.VERCEL || process.env.NODE_ENV === "production" || process.env.LOCAL_HOMOLOGATION === "true") throw Error("ISOLATED_ONLY");
const files=["audit-followup-fixture.html","audit-followup-fixture.tsx"];
if(files.some(existsSync))throw Error("FIXTURE_ALREADY_EXISTS");
const output=resolve(process.env.RUNNER_TEMP||"/tmp","audit-followup-ui");
mkdirSync(output,{recursive:true});
writeFileSync(files[0],'<div id="root"></div><script type="module" src="/audit-followup-fixture.tsx"></script>');
writeFileSync(files[1],`import React from 'react';import {createRoot} from 'react-dom/client';import {MemoryRouter} from 'react-router-dom';import {App} from './src/App';import './src/styles.css';const path=new URLSearchParams(location.search).get('path')||'/checklists/fictional';createRoot(document.getElementById('root')!).render(<MemoryRouter initialEntries={[path]}><App/></MemoryRouter>);`);
const server=spawn(process.execPath,["node_modules/vite/bin/vite.js","--host","127.0.0.1","--port","5193","--strictPort"],{stdio:"ignore"});
let browser;
try{
  let ready=false;for(let i=0;i<60;i++){try{if((await fetch("http://127.0.0.1:5193/audit-followup-fixture.html")).ok){ready=true;break;}}catch{}await delay(250);}
  if(!ready)throw Error("FIXTURE_SERVER_UNAVAILABLE");
  browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
  const page=await browser.newPage({viewport:{width:390,height:844},locale:"pt-BR"});
  const errors=[];page.on("pageerror",e=>errors.push(e.message));
  const tenant={id:"fictional",name:"Oficina Fictícia"};
  let session={user:{id:"user",name:"Responsável Fictício",email:"ficticio@example.invalid"},tenant,tenants:[tenant],role:"owner",modules:{finance:true},commercial_billing_available:false};
  const workspace={customers:[],vehicles:[],catalog:[],professionals:[],orders:[],receivables:[],cash:[],movements:[],installments:[],payment_settings:null,modules:session.modules};
  let state="ok",checks=0;
  const record={id:"fictional",status:"draft",customer_name:"Cliente Fictício",vehicle_label:"Veículo Fictício",plate:"ABC1D23",inspector:"Responsável Fictício",km:0,fuel_level:50,complaint:"",conditions:{},accessories_notes:"",panel_lights:{},panel_notes:"",functioning_notes:"",objects_left:"",damages:[],photos:[],damage_notes:"",customer_confirmed:false,signature_data:"",signature_absent_reason:""};
  await page.route("**/api/**",async route=>{
    const path=new URL(route.request().url()).pathname;
    if(path==="/api/session"){
      checks++;
      if(state==="temporary")return route.fulfill({status:503,json:{error:"Falha temporária fictícia"}});
      if(state==="revoked")return route.fulfill({status:401,json:{error:"Entre na sua conta para continuar."}});
      if (route.request().headers()["x-session-check"] === "access") {
        return route.fulfill({json:{user:{id:session.user.id},tenant:{id:session.tenant.id},
          role:session.role,modules:session.modules,access:session.access}});
      }
      return route.fulfill({json:session});
    }
    if(path==="/api/workspace")return route.fulfill({json:workspace});
    if(path==="/api/checklists/fictional")return route.fulfill({json:record});
    if(path==="/api/documents/checklist/fictional")return route.fulfill({json:{legacy:false,revisions:[]}});
    if(path==="/api/checklists")return route.fulfill({json:[record]});
    if(path==="/api/expenses")return route.fulfill({json:{templates:[],payables:[]}});
    return route.fulfill({json:[]});
  });
  const go=path=>page.goto("http://127.0.0.1:5193/audit-followup-fixture.html?path="+encodeURIComponent(path));
  await page.clock.install({time:new Date("2026-11-23T15:00:00Z")});
  await go("/checklists/fictional");
  const complaint=page.getByLabel("Reclamação do cliente");
  await expect(complaint).toBeEditable();
  await complaint.fill("Rascunho fictício ainda não salvo");
  await expect.poll(()=>checks).toBeGreaterThan(0);
  state="temporary";
  await page.clock.fastForward(15000);
  const notice=page.locator(".session-connection-notice");
  await expect(notice).toBeVisible();
  await expect(complaint).toHaveValue("Rascunho fictício ainda não salvo");
  await page.screenshot({path:resolve(output,"session-temporary-mobile.png"),fullPage:true});
  state="ok";
  await page.clock.fastForward(15000);
  await expect(notice).toHaveCount(0);
  await expect(complaint).toHaveValue("Rascunho fictício ainda não salvo");
  state="revoked";
  await page.clock.fastForward(15000);
  await expect(page.getByRole("heading",{name:"Entre na sua oficina"})).toBeVisible();
  state="ok";
  session={...session,access:{profile:"mechanic",orderScope:"all",permissions:{"checklists.view":true}}};
  await go("/checklists/fictional");
  await expect(page.getByText("Seu perfil permite apenas consultar este checklist.")).toBeVisible();
  await expect(complaint).toBeDisabled();
  await expect(page.getByRole("button",{name:"Salvar rascunho"})).toHaveCount(0);
  await expect(page.getByRole("button",{name:"Finalizar checklist"})).toHaveCount(0);
  await expect(page.locator('input[type="file"]')).toHaveCount(0);
  await page.screenshot({path:resolve(output,"checklist-readonly-mobile.png"),fullPage:true});
  await go("/checklists");
  await expect(page.getByRole("heading",{name:"Checklists",exact:true})).toBeVisible();
  await expect(page.getByRole("button",{name:"Novo checklist"})).toHaveCount(0);
  session={...session,access:{profile:"advisor",orderScope:"assigned",permissions:{"finance.view":true}}};
  await page.setViewportSize({width:1440,height:1000});
  await go("/financeiro");
  await expect(page.getByRole("heading",{name:"Contas a pagar",exact:true})).toBeVisible();
  const tabs=page.locator(".finance-nav");
  await expect(tabs.getByRole("link",{name:"Contas a pagar"})).toBeVisible();
  await expect(tabs.getByRole("link",{name:"Contas a receber"})).toBeVisible();
  await expect(tabs.getByRole("link",{name:"Caixa",exact:true})).toHaveCount(0);
  await expect(tabs.getByRole("link",{name:"Lucro das peças"})).toHaveCount(0);
  await expect(tabs.getByRole("link",{name:"Lucro dos serviços"})).toHaveCount(0);
  await expect(tabs.getByRole("link",{name:"Ganhos por período"})).toHaveCount(0);
  await page.screenshot({path:resolve(output,"finance-permissions-desktop.png"),fullPage:true});
  session={...session,access:undefined,commercial_billing_available:false};
  await go("/configuracoes?aba=conta");
  await expect(page.getByRole("heading",{name:"Minha conta",exact:true})).toBeVisible();
  await expect(page.getByRole("button",{name:"Assinatura e pagamentos"})).toHaveCount(0);
  await page.screenshot({path:resolve(output,"settings-billing-disabled-desktop.png"),fullPage:true});
  session={...session,commercial_billing_available:true};
  await go("/configuracoes?aba=conta");
  await expect(page.getByRole("button",{name:"Assinatura e pagamentos"})).toBeVisible();
  expect(errors).toEqual([]);
  console.log("AUD-07/10/11/19: recuperação de sessão e rascunho, consulta de checklist, abas financeiras e estados comerciais comprovados.");
}finally{await browser?.close();server.kill("SIGTERM");for(const f of files)rmSync(f,{force:true});}
