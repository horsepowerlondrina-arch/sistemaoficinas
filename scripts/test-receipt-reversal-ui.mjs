import {spawn} from 'node:child_process';
import {existsSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {resolve} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {chromium,expect} from '@playwright/test';
if(process.env.VERCEL||process.env.NODE_ENV==='production')throw Error('ISOLATED_ONLY');
const output=resolve(process.env.RUNNER_TEMP||'/tmp','receipt-reversal-ui');mkdirSync(output,{recursive:true});
const files=['reversal-fixture.html','reversal-fixture.tsx'];if(files.some(existsSync))throw Error('FIXTURE_ALREADY_EXISTS');
writeFileSync(files[0],'<div id="root"></div><script type="module" src="/reversal-fixture.tsx"></script>');
writeFileSync(files[1],`import React,{useState} from 'react';import{createRoot}from'react-dom/client';import{MemoryRouter,Routes,Route}from'react-router-dom';import{AppContext}from'./src/lib/context';import{Payment}from'./src/pages/Payment';import'./src/styles.css';
const order={id:'fixture',number:1001,status:'completed',discount:0,total:10001,items:[{id:'p',kind:'product',name:'Peça fictícia',quantity:1,price:10001,cost:5000}]};
const receipt={id:'receipt',order_id:'fixture',order_number:1001,customer_name:'Cliente fictício',amount:10001,plan_configured:1,method:'Boleto',status:'open',balance:6667,gross_total:10001,fee_total:0,net_total:10001,installment_count:3,card_fee_bps:0,interest_bps:0,due_on:'2026-12-17',card_sale_on:''};
const parts=[3334,3334,3333].map((gross,i)=>({id:'part-'+i,receivable_id:'receipt',sequence:i+1,method:'Boleto',principal:gross,gross,net:gross,fee:0,interest:0,status:i===0?'paid':'open',due_on:'2026-12-17',paid_at:i===0?'2026-12-17T12:00:00Z':null}));
function Fixture(){const[data,setData]=useState({orders:[order],receivables:[receipt],installments:parts,cash_accounts:[]});const session={role:new URLSearchParams(location.search).has('denied')?'operator':'owner',tenant:{id:'fictional',name:'Oficina fictícia'}};const refresh=async()=>{const r=await fetch('/api/workspace');setData(await r.json());};return <MemoryRouter initialEntries={['/ordens/fixture/receber']}><AppContext.Provider value={{data,session,refresh,notify:()=>{}} as any}><main style={{padding:24,maxWidth:1200,margin:'auto'}}><Routes><Route path="/ordens/:id/receber" element={<Payment/>}/></Routes></main></AppContext.Provider></MemoryRouter>;}createRoot(document.getElementById('root')!).render(<Fixture/>);`);
const server=spawn(process.execPath,['node_modules/vite/bin/vite.js','--host','127.0.0.1','--port','5190','--strictPort'],{stdio:'ignore'});let browser;
try{
 for(let i=0;i<60;i++){try{if((await fetch('http://127.0.0.1:5190')).ok)break;}catch{}await delay(250);}
 browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH}:{})});
 for(const viewport of ['desktop','mobile']){
  const page=await browser.newPage({viewport:viewport==='desktop'?{width:1440,height:1000}:{width:390,height:844}});let reversed=false,saved=false,calls=0;
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('**/api/**',async route=>{const req=route.request(),path=new URL(req.url()).pathname;
   if(path==='/api/card-machines')return route.fulfill({json:[]});
   if(path==='/api/receivables/receipt/reverse'){const input=req.postDataJSON();expect(input.reason).toBe('Forma de recebimento lançada incorretamente');expect(input.request_id).toMatch(/^[a-f0-9-]{36}$/);calls++;reversed=true;return route.fulfill({json:{ok:true}});}
   if(path==='/api/workspace')return route.fulfill({json:{orders:[{id:'fixture',number:1001,status:'completed',discount:0,total:10001,items:[{id:'p',kind:'product',name:'Peça fictícia',quantity:1,price:10001,cost:5000}]}],receivables:[{id:'receipt',order_id:'fixture',order_number:1001,customer_name:'Cliente fictício',amount:10001,plan_configured:saved?1:0,method:saved?'Pix':'',status:'open',balance:10001,gross_total:10001,fee_total:0,net_total:10001,installment_count:1,card_fee_bps:0,interest_bps:0,due_on:'2026-12-17',card_sale_on:''}],installments:saved?[{id:'new',receivable_id:'receipt',sequence:1,status:'open',method:'Pix',principal:10001,gross:10001,fee:0,net:10001,interest:0,due_on:'2026-12-17'}]:[],cash_accounts:[]}});
   if(path==='/api/receivables/receipt/preview')return route.fulfill({json:{gross:10001,net:10001,fee:0,interest:0,surcharge:0,installments:[]}});
   if(path==='/api/receivables/receipt/plan'){expect(reversed).toBe(true);expect(req.postDataJSON().method).toBe('Pix');saved=true;return route.fulfill({json:{ok:true}});}
   if(path==='/api/orders/fixture/receipt-reversals')return route.fulfill({json:{history:[{id:'reversal',created_at:'2026-12-17T15:00:00Z',user_name:'Administrador fictício',reason:'Forma de recebimento lançada incorretamente',gross:3334,net:3334,fee:0,methods:['Boleto']}]}});
   throw Error('Unexpected '+req.method()+' '+path);
  });
  await page.goto('http://127.0.0.1:5190/reversal-fixture.html');
  await expect(page.getByRole('button',{name:'Estornar recebimentos',exact:true})).toBeVisible();
  await page.screenshot({path:resolve(output,`receipt-reversal-partial-${viewport}.png`),fullPage:true});
  await page.getByRole('button',{name:'Estornar recebimentos',exact:true}).click();
  await expect(page.getByRole('button',{name:'Confirmar estorno',exact:true})).toBeDisabled();
  await page.getByLabel('Motivo do estorno').fill('Forma de recebimento lançada incorretamente');
  await page.screenshot({path:resolve(output,`receipt-reversal-confirm-${viewport}.png`),fullPage:true});
  await page.getByRole('button',{name:'Confirmar estorno',exact:true}).click();
  await expect(page.getByRole('button',{name:'Salvar condições de pagamento',exact:true})).toBeVisible();
  await page.getByRole('combobox',{name:'Forma de pagamento',exact:true}).selectOption('Pix');
  await expect(page.getByRole('button',{name:'Salvar condições de pagamento',exact:true})).toBeEnabled();
  await page.getByRole('button',{name:'Salvar condições de pagamento',exact:true}).click();
  await expect(page.getByRole('button',{name:'Alterar condições de pagamento',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Histórico de estornos',exact:true}).click();
  await expect(page.getByText('Forma de recebimento lançada incorretamente',{exact:true})).toBeVisible();
  await page.screenshot({path:resolve(output,`receipt-reversal-history-${viewport}.png`),fullPage:true});
  expect(calls).toBe(1);expect(saved).toBe(true);expect(errors).toEqual([]);
  await page.close();
 }
 const denied=await browser.newPage();await denied.route('**/api/card-machines',route=>route.fulfill({json:[]}));await denied.goto('http://127.0.0.1:5190/reversal-fixture.html?denied=1');await expect(denied.getByRole('button',{name:'Estornar recebimentos',exact:true})).toHaveCount(0);await denied.close();
 console.log('Estorno parcial, motivo obrigatório, nova forma Pix, histórico e permissão conferidos em desktop/mobile.');
}catch(e){if(browser){const p=browser.contexts()[0]?.pages()[0];if(p){await p.screenshot({path:resolve(output,'failure.png'),fullPage:true});console.error((await p.locator('body').innerText()).slice(-4500));}}throw e;}finally{await browser?.close();server.kill('SIGTERM');for(const f of files)rmSync(f,{force:true});}
