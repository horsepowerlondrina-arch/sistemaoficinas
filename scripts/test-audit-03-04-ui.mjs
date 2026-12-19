import { spawn } from "node:child_process";
import { existsSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";
if (process.env.VERCEL || process.env.NODE_ENV === "production" || process.env.LOCAL_HOMOLOGATION === "true")
  throw Error("ISOLATED_ONLY");
const files = ["audit-ui-fixture.html", "audit-ui-fixture.tsx"];
if (files.some(existsSync)) throw Error("FIXTURE_ALREADY_EXISTS");
const output = resolve(process.env.RUNNER_TEMP || "/tmp", "audit-03-04-ui");
mkdirSync(output, { recursive: true });
writeFileSync(files[0], '<!doctype html><html lang="pt-BR"><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div><script type="module" src="/audit-ui-fixture.tsx"></script></html>');
writeFileSync(files[1], `
import React from 'react'; import {createRoot} from 'react-dom/client';
import {MemoryRouter,Routes,Route} from 'react-router-dom';
import {AppContext} from './src/lib/context';
import {Agenda} from './src/pages/Agenda';
import {PeopleRegisters} from './src/pages/PeopleRegisters';
import './src/styles.css';
const hours=Array.from({length:7},(_,day)=>({day,closed:[0,2,6].includes(day),open:'09:00',close:'17:00',break_start:'12:00',break_end:'13:00'}));
const name='Cliente Fictício com Nome Extenso '.repeat(3).trim();
const data={orders:[],catalog:[],professionals:[{id:'m1',name:'Mecânico Fictício',active:1,productive:1}],customers:[{id:'c1',name,phone:'+55 (00) 90000-0000 / (00) 0000-0000',email:'contato-ficticio-com-endereco-extenso@example.invalid',active:1,document:'',address:''}],vehicles:[{id:'v1',customer_id:'c1',customer_name:name,plate:'ABC1D23',brand:'Marca Fictícia',model:'Modelo Fictício de descrição extensa '.repeat(3),year:2025,km:12345,color:'Branco',active:1}],movements:[],receivables:[],cash:[],installments:[],suppliers:[],product_categories:[]};
const mode=new URLSearchParams(window.location.search).get('mode');
if(mode==='nostaff')data.professionals=[];
if(mode==='nocontact'){ data.customers[0].phone=''; }
if(mode==='invalidcontact'){ data.customers[0].phone='123'; }
const ctx={data,session:{user:{name:'Responsável Fictício'},role:'owner',tenant:{id:'fictional',name:'Oficina Fictícia',business_hours:hours},modules:{agenda:true},...(mode==='readonly'?{access:{profile:'mechanic',orderScope:'all',permissions:{'checklists.view':true}}}: mode==='restrictedcontact'?{access:{profile:'mechanic',orderScope:'all',permissions:{'customers.view':true,'personal.contact':false}}}: {})},notify:()=>{},refresh:async()=>{}};
const screen=new URLSearchParams(window.location.search).get('screen');
createRoot(document.getElementById('root')!).render(<MemoryRouter initialEntries={[screen==='agenda'?'/agenda':'/cadastros?aba=clientes']}><AppContext.Provider value={ctx as any}><div className="app-shell"><div className="app-main" style={{marginLeft:0}}><main className="page-content"><Routes><Route path="/agenda" element={<Agenda/>}/><Route path="/cadastros" element={<PeopleRegisters/>}/></Routes></main></div></div></AppContext.Provider></MemoryRouter>);
`);
const server=spawn(process.execPath,["node_modules/vite/bin/vite.js","--host","127.0.0.1","--port","5191","--strictPort"],{stdio:"ignore"});
let browser;
try {
  let ready=false;
  for(let i=0;i<60;i++){try{if((await fetch("http://127.0.0.1:5191")).ok){ready=true;break}}catch{} await delay(250);}
  if(!ready) throw Error("TEST_SERVER_UNAVAILABLE");
  browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
  const page=await browser.newPage({viewport:{width:1440,height:1000}});
  const errors=[];page.on("pageerror",error=>errors.push(error.message));
  await page.clock.setFixedTime(new Date("2026-11-23T15:00:00Z"));
  const entry=(id,date,start,end,plate,planned_services)=>({id,starts_at:date+"T"+start,ends_at:date+"T"+end,plate,customer_name:"Cliente Fictício",phone:"",planned_services,status:"scheduled",professional_id:"m1",checklist_id:null});
  let appointments=[
    entry("early","2026-11-23","08:00","10:00","ABC1D23","Reserva antes da abertura"),
    entry("break","2026-11-23","12:15","13:30","ABC1D24","Reserva no intervalo alterado"),
    entry("normal","2026-11-23","14:00","15:00","ABC1D25","Reserva dentro do expediente"),
    entry("closed","2026-11-24","10:00","11:00","ABC1D26","Reserva de dia fechado"),
  ];
  let slowMonday=false, releaseMonday;
  const bookingRequests=[];
  await page.route("**/api/**",async route=>{
    const url=new URL(route.request().url());
    if(url.pathname==="/api/agenda"&&route.request().method()==="GET"){
      if(slowMonday&&url.searchParams.get("date")==="2026-11-23")await new Promise(resolve=>{releaseMonday=resolve;});
      return route.fulfill({json:appointments.filter(a=>a.starts_at.startsWith(url.searchParams.get("date")))});
    }
    if(url.pathname==="/api/agenda"&&route.request().method()==="POST"){
      const booking=route.request().postDataJSON();
      bookingRequests.push(booking);
      const id="name-booking-"+bookingRequests.length;
      appointments.push({...booking,id,status:"scheduled",checklist_id:null});
      return route.fulfill({json:{id}});
    }
    if(url.pathname==="/api/agenda/closed/cancel"&&route.request().method()==="POST"){appointments=appointments.filter(a=>a.id!=="closed");return route.fulfill({json:{ok:true}})}
    if (/^\/api\/(customers\/c1|vehicles\/v1)\/history$/.test(url.pathname)) {
      const older = url.searchParams.has("before");
      return route.fulfill({json:{
        entries:[{id:older?"older":"recent",number:older?1001:1002,brand:"Marca Fictícia",model:"Modelo Fictício",total:10000}],
        next:older?null:1002,
      }});
    }
    if(url.pathname==="/api/vehicles/model-options")return route.fulfill({json:{options:[]}});
    return route.fulfill({json:[]});
  });
  await page.goto("http://127.0.0.1:5191/audit-ui-fixture.html?screen=agenda");
  const outside=page.getByRole("region",{name:"Agendamentos fora do expediente atual"});
  await expect(outside.getByText("Reserva antes da abertura")).toBeVisible();
  await expect(outside.getByText("Reserva no intervalo alterado")).toBeVisible();
  await expect(page.locator(".agenda-grid").getByText("Reserva dentro do expediente")).toBeVisible();
  await expect(page.getByText("Reserva antes da abertura",{exact:true})).toHaveCount(1);
  await expect(page.getByRole("button",{name:"Agendar Mecânico Fictício às 09:00"})).toHaveCount(0);
  const free=page.getByRole("button",{name:"Agendar Mecânico Fictício às 10:00"});
  await expect(free).toBeVisible();
  await page.screenshot({path:resolve(output,"agenda-expediente-alterado-desktop.png"),fullPage:true});
  await free.click();
  await expect(page.getByLabel("Horário inicial")).toHaveValue("10:00");
  await page.screenshot({path:resolve(output,"agenda-novo-desktop.png"),fullPage:true});
  await page.getByLabel("Nome do cliente").fill("Cliente Avulso Fictício");
  await page.getByRole("button",{name:"Salvar agendamento"}).click();
  await expect(page.getByText("Cliente Avulso Fictício",{exact:true})).toBeVisible();
  expect(bookingRequests[0]).toMatchObject({plate:"",phone:"",planned_services:"",customer_name:"Cliente Avulso Fictício"});
  expect(bookingRequests[0].customer_id).toBeUndefined();
  await page.getByRole("button",{name:"Agendar Mecânico Fictício às 10:30"}).click();
  await page.getByLabel("Nome do cliente").fill("Cliente Fictício com Nome");
  await page.getByRole("group",{name:"Clientes cadastrados"}).getByRole("button").click();
  await expect(page.getByText("Cliente cadastrado selecionado")).toBeVisible();
  await page.getByRole("button",{name:"Salvar agendamento"}).click();
  await expect.poll(()=>bookingRequests.length).toBe(2);
  expect(bookingRequests[1]).toMatchObject({plate:"",customer_id:"c1"});
  await page.getByRole("button",{name:/terça-feira.*fechado/i}).click();
  await expect(outside.getByText("Reserva de dia fechado")).toBeVisible();
  await expect(page.getByRole("button",{name:"Novo agendamento"})).toBeDisabled();
  await expect(page.locator(".agenda-slot")).toHaveCount(0);
  await page.screenshot({path:resolve(output,"agenda-dia-fechado-desktop.png"),fullPage:true});
  await page.setViewportSize({width:390,height:844});
  await page.screenshot({path:resolve(output,"agenda-dia-fechado-mobile.png"),fullPage:true});
  page.once("dialog",dialog=>dialog.accept());
  await outside.getByRole("button",{name:"Cancelar"}).click();
  await expect(page.getByText("Reserva de dia fechado")).toHaveCount(0);
  await expect(page.getByText("Nenhum agendamento neste dia")).toBeVisible();
  await expect(page.getByRole("button",{name:"Novo agendamento"})).toBeDisabled();

  // Past week and no active staff must not open an unusable booking form.
  await page.getByRole("button",{name:"Semana anterior"}).click();
  await expect(page.getByRole("button",{name:"Novo agendamento"})).toBeDisabled();
  await page.getByRole("button",{name:"Próxima semana"}).click();
  await page.getByRole("button",{name:/terça-feira.*fechado/i}).click();
  slowMonday=true;
  await page.getByRole("button",{name:/segunda-feira/i}).click();
  await expect.poll(()=>Boolean(releaseMonday)).toBe(true);
  await page.getByRole("button",{name:/terça-feira.*fechado/i}).click();
  await expect(page.getByText("Nenhum agendamento neste dia")).toBeVisible();
  const lateResponse = page.waitForResponse(r=>r.url().includes("/api/agenda?date=2026-11-23"));
  releaseMonday();slowMonday=false;
  await lateResponse;
  await page.waitForTimeout(100);
  await expect(page.getByText("Reserva dentro do expediente")).toHaveCount(0);
  await expect(page.getByText("Nenhum agendamento neste dia")).toBeVisible();
  await page.goto("http://127.0.0.1:5191/audit-ui-fixture.html?screen=agenda&mode=nostaff");
  await expect(page.getByRole("button",{name:"Novo agendamento"})).toBeDisabled();
  await page.goto("http://127.0.0.1:5191/audit-ui-fixture.html?screen=agenda&mode=readonly");
  await expect(page.getByText("Reserva dentro do expediente")).toBeVisible();
  await expect(page.getByRole("button",{name:"Novo agendamento"})).toBeDisabled();
  await expect(page.getByRole("button",{name:"Cancelar"})).toHaveCount(0);
  await expect(page.locator(".agenda-slot")).toHaveCount(0);
  await page.goto("http://127.0.0.1:5191/audit-ui-fixture.html?screen=people");
  for(const [label,tab] of [["clientes","Clientes"],["veículos","Veículos"]]){
    await page.getByRole("tab",{name:tab,exact:true}).click();
    const region=page.getByRole("region",{name:"Tabela de "+label});
    await expect(region).toBeVisible();
    for(const width of [320,390,768,1440]){
      await page.setViewportSize({width,height:844});
      await expect.poll(()=>region.evaluate(el=>el.getBoundingClientRect().right<=innerWidth+1)).toBe(true);
      await expect.poll(()=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
      if(label==="veículos"){
        await expect.poll(()=>region.evaluate(el=>el.scrollWidth<=el.clientWidth+1)).toBe(true);
        await expect(region.getByRole("button",{name:/^Histórico de /}).first()).toBeInViewport();
      }else if(width<=390){
        await expect.poll(()=>region.evaluate(el=>el.scrollWidth>el.clientWidth)).toBe(true);
      }
      const whatsapp=region.getByRole("link",{name:/^Abrir WhatsApp de /}).first();
      await expect(whatsapp).toHaveAttribute("href","https://wa.me/5500900000000");
      await expect(whatsapp).toHaveAttribute("target","_blank");
      await expect(region.getByText("+55 (00) 90000-0000 / (00) 0000-0000",{exact:true})).toBeVisible();
      await whatsapp.scrollIntoViewIfNeeded();
      await expect(whatsapp).toBeInViewport();
      const edit=region.getByRole("button",{name:/^Editar /}).first();
      await edit.scrollIntoViewIfNeeded();
      await expect(edit).toBeInViewport();
      await expect.poll(()=>page.evaluate(()=>window.scrollX)).toBe(0);
      await region.evaluate(el=>el.scrollLeft=0);
      await page.screenshot({path:resolve(output,label==="clientes"?"clientes-"+width+".png":"veiculos-"+width+".png"),fullPage:true});
    }
    await page.setViewportSize({width:390,height:844});
    await region.getByRole("button",{name:/^Editar /}).first().click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await expect(page.getByRole("button",{name:/^#1002/})).toBeVisible();
    await page.getByRole("button",{name:"Carregar mais atendimentos"}).click();
    await expect(page.getByRole("button",{name:/^#1001/})).toBeVisible();
    await expect(page.getByRole("button",{name:/^#1002/})).toBeVisible();
    await expect(page.getByRole("button",{name:"Carregar mais atendimentos"})).toHaveCount(0);
    await page.getByRole("button",{name:"Fechar",exact:true}).click();
  }
  for(const mode of ["nocontact","invalidcontact","restrictedcontact"]){
    await page.goto(`http://127.0.0.1:5191/audit-ui-fixture.html?screen=people&mode=${mode}`);
    for(const tab of ["Clientes","Veículos"]){
      await page.getByRole("tab",{name:tab,exact:true}).click();
      await expect(page.getByRole("link",{name:/^Abrir WhatsApp de /})).toHaveCount(0);
      if(mode==="restrictedcontact")await expect(page.getByText("+55 (00) 90000-0000 / (00) 0000-0000",{exact:true})).toHaveCount(0);
    }
  }
  expect(errors).toEqual([]);
  console.log("AUD-03/04: reservas preservadas, bloqueio do dia fechado, cancelamento, horários livres e tabelas responsivas conferidos com fixtures fictícias.");
} finally {
  await browser?.close();server.kill("SIGTERM");for(const file of files)rmSync(file,{force:true});
}
