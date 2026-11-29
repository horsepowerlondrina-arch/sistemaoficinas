import test from "node:test";
import assert from "node:assert/strict";
import { performance } from "node:perf_hooks";
import { createDatabase } from "../server/db/database";
import { createApp } from "../server/app";
import { digest } from "../server/auth/session";
import { pageRows, substringPattern } from "../shared/workspacePaging";
import { workspaceRequest, workspaceViewPlan } from "../shared/workspaceViews";
import { selectReportOrders, orderResult, orderPaymentIndex } from "../src/lib/orderReports";
import type { Workspace } from "../src/lib/types";

test("AUD-14 view selection preserves report detail, identity and exact order route",()=>{
  assert.equal(workspaceRequest("/inicio"),"/workspace?view=home");
  assert.equal(workspaceRequest("/ordens"),"/workspace?view=orders");
  assert.equal(workspaceRequest("/ordens/fictional/editar"),"/workspace?view=order&order=fictional");
  assert.equal(workspaceRequest("/ordens/fictional/receber"),"/workspace?view=order&order=fictional");
  assert.equal(workspaceRequest("/checklists/novo"),"/workspace?view=agenda");
  for(const route of ["/dashboard","/financeiro/pecas","/financeiro/servicos","/financeiro/ganhos"])assert.equal(workspaceRequest(route),"/workspace?view=full",route);
  assert.equal(workspaceViewPlan("home").full,false);
  assert.equal(workspaceViewPlan("inventory").movements,false);
  assert.equal(workspaceViewPlan("full").movements,true);
  assert.equal(workspaceViewPlan("order").payments,"selected");
  assert.equal(workspaceViewPlan("orders").payments,"dates");
  const rows=Array.from({length:127},(_,i)=>i);
  assert.deepEqual(pageRows(rows,3).rows,rows.slice(100));
  assert.equal(pageRows(rows,999).page,3);
  assert.equal(substringPattern("100%_!"),"%100!%!_!!%");
});

test("AUD-14 2,000 fictitious OS, 24,000 items: scoped payloads, complete reports and real server pages",async()=>{
  const db=createDatabase(":memory:");
  let server:ReturnType<ReturnType<typeof createApp>["listen"]>|undefined;
  try{
    db.exec("INSERT INTO tenants(id,name) VALUES('fixture','Oficina Fictícia'); INSERT INTO users(id,name,email,password_hash) VALUES('fixture-user','Responsável Fictício','fixture@example.invalid','unused'); INSERT INTO memberships(user_id,tenant_id,role) VALUES('fixture-user','fixture','owner'); INSERT INTO customers(id,tenant_id,name,phone) VALUES('client','fixture','Cliente Fictício','000000000'); INSERT INTO vehicles(id,tenant_id,customer_id,plate,brand,model,year) VALUES('vehicle','fixture','client','ABC1D23','Marca Fictícia','Modelo Fictício',2025); INSERT INTO catalog(id,tenant_id,kind,name,sku,cost,price,stock) VALUES('product','fixture','product','Peça Fictícia 100%','FX',500,1000,20)");
    db.prepare("INSERT INTO sessions(token_hash,user_id,tenant_id,expires_at) VALUES(?,?,?,?)").run(digest("fixture-session"),"fixture-user","fixture",Date.now()+300000);
    const createOrder=db.prepare("INSERT INTO orders(id,tenant_id,number,kind,status,customer_id,vehicle_id,entered_on,due_on,completed_on,km,problem,notes,total) VALUES(?,'fixture',?,'order','completed','client','vehicle','2026-10-01','2026-10-01','2026-10-02',100,'Problema fictício',?,12000)");
    const createItem=db.prepare("INSERT INTO order_items(id,tenant_id,order_id,catalog_id,kind,name,quantity,price,cost,service_snapshot) VALUES(?,'fixture',?,?,?,?,1,1000,500,?)");
    const createChecklist=db.prepare("INSERT INTO checklists(id,tenant_id,order_id,customer_id,vehicle_id,customer_name,plate,vehicle_label,inspector,created_at) VALUES(?,'fixture',?,'client','vehicle',?,'ABC1D23','Modelo Fictício','Inspetor Fictício','2026-10-02')");
    const createMovement=db.prepare("INSERT INTO stock_movements(id,tenant_id,catalog_id,order_id,quantity,reason,user_id,created_at) VALUES(?,'fixture','product',?,1,'Movimento fictício','fixture-user','2026-10-02')");
    db.exec("BEGIN");
    for(let n=0;n<2000;n++){
      const id="order-"+String(n).padStart(5,"0");
      createOrder.run(id,n+1,"Observação fictícia ".repeat(15));
      for(let i=0;i<12;i++){
        const service=i===11;
        createItem.run(id+"-"+i,id,service?null:"product",service?"service":"product",service?"Serviço Fictício":"Peça Fictícia "+i,service?JSON.stringify({service_id:"fictional",model_id:"fictional",minutes:15,execution:"own",cost:500}):"");
      }
      if(n<126){createChecklist.run("check-"+String(n).padStart(4,"0"),id,n===0?"Cliente 100% fictício":"Cliente Fictício");createMovement.run("movement-"+String(n).padStart(4,"0"),id);}
    }
    db.exec("COMMIT");
    server=createApp(db).listen(0,"127.0.0.1");
    await new Promise<void>(resolve=>server!.listening?resolve():server!.once("listening",resolve));
    const base="http://127.0.0.1:"+(server.address() as {port:number}).port;
    async function request<T>(path:string){
      const start=performance.now();
      const r=await fetch(base+"/api"+path,{headers:{Cookie:"hp_session=fixture-session"}});
      assert.equal(r.status,200,await r.clone().text().then(s=>s.slice(0,300)));
      const body=await r.text();
      return {value:JSON.parse(body) as T,bytes:Buffer.byteLength(body),ms:Math.round(performance.now()-start)};
    }
    const full=await request<Workspace>("/workspace?view=full"),home=await request<Workspace>("/workspace?view=home");
    const list=await request<Workspace>("/workspace?view=orders"),detail=await request<Workspace>("/workspace?view=order&order=order-00000");
    assert.equal(full.value.orders.length,2000);
    assert.equal(full.value.orders.reduce((n,o)=>n+o.items.length,0),24000);
    assert.equal(home.value.orders.length,2000);assert.ok(home.value.orders.every(o=>o.items.length===0));
    assert.equal(home.value.movements.length,0);assert.equal(home.value.vehicles.length,0);
    assert.ok(home.bytes<full.bytes*.25,[home.bytes,full.bytes].join(" / "));
    assert.ok(list.bytes<full.bytes*.35);
    assert.ok(detail.bytes<full.bytes*.30);
    assert.equal(list.value.orders[0].items.length,1);
    assert.equal(list.value.orders[0].items[0].name,"Serviço Fictício");
    const selected=detail.value.orders.find(o=>o.id==="order-00000")!;
    assert.deepEqual(selected,full.value.orders.find(o=>o.id===selected.id));
    assert.equal(detail.value.orders.reduce((n,o)=>n+o.items.length,0),12);
    assert.equal(detail.value.customers[0].phone,"000000000");
    const filter={from:"2026-10-01",to:"2026-10-01",basis:"opening",statuses:["completed"]} as const;
    const filters={...filter,statuses:[...filter.statuses]};
    const selectedList=selectReportOrders(list.value.orders,filters,list.value,"cliente",true);
    const selectedFull=selectReportOrders(full.value.orders,filters,full.value,"cliente",true);
    assert.deepEqual(selectedList.map(o=>o.id),selectedFull.map(o=>o.id));
    assert.equal(selectedFull.length,2000);
    const index=orderPaymentIndex(full.value);
    assert.equal(selectedFull.reduce((sum,o)=>sum+orderResult(o,full.value,index).total,0),24000000);
    const legacy=await request<Workspace>("/workspace");
    const {workspace_view,...fullWithoutMarker}=full.value;
    assert.deepEqual(legacy.value,fullWithoutMarker);
    type Page={rows:{id:string;order_id?:string}[];count:number;page:number;pageSize:number};
    const first=await request<Page>("/checklists?page=1"),second=await request<Page>("/checklists?page=2"),last=await request<Page>("/checklists?page=3");
    assert.equal(first.value.count,126);assert.equal(first.value.rows.length,50);assert.equal(last.value.rows.length,26);
    assert.equal(new Set([...first.value.rows,...second.value.rows,...last.value.rows].map(r=>r.id)).size,126);
    assert.equal((await request<Page>("/checklists?page=1&q="+encodeURIComponent("100%"))).value.count,1);
    assert.equal((await request<Page>("/checklists?page=1&order=order-00000")).value.count,1);
    const movements=await request<Page>("/stock/movements?page=3&q=Fictícia");
    assert.equal(movements.value.count,126);assert.equal(movements.value.rows.length,26);
    console.log("AUD-14 fixture payload bytes (ms, indicative): "+JSON.stringify({full:{bytes:full.bytes,ms:full.ms},home:{bytes:home.bytes,ms:home.ms},orders:{bytes:list.bytes,ms:list.ms},detail:{bytes:detail.bytes,ms:detail.ms},ordersCount:2000,itemsCount:24000}));
  }finally{
    if(server)await new Promise<void>(resolve=>server!.close(()=>resolve()));
    db.close();
  }
});
