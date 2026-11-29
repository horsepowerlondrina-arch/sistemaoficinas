import test from "node:test";
import assert from "node:assert/strict";
import { once } from "node:events";
import { readFileSync } from "node:fs";
import { performance } from "node:perf_hooks";
import { createLocalDatabase } from "../server/db/local";
import { adminClient } from "../scripts/local-admin";
import { createApp } from "../server/app";
import type { Workspace } from "../src/lib/types";

test("AUD-14 PostgreSQL 17 disposable volume with complete report, selected details and bounded histories",async()=>{
  assert.equal(process.env.GITHUB_ACTIONS,"true","CI disposable database only");
  const url=new URL(process.env.LOCAL_ADMIN_DATABASE_URL||"");
  assert.ok(["127.0.0.1","localhost","[::1]"].includes(url.hostname)&&url.pathname==="/horse_power_local");
  const admin=adminClient();await admin.connect();
  const db=await createLocalDatabase();
  const prefix="aud14-volume-";
  let server:ReturnType<ReturnType<typeof createApp>["listen"]>|undefined;
  let seeded=false;
  try{
    await admin.query("BEGIN");
    await admin.query("INSERT INTO horse_power.catalog(id,tenant_id,kind,name,sku,cost,price,stock) VALUES($1,'local-a','product','AUD14 Fictício 100%_','AUD14-FX',500,1000,10)",[prefix+"product"]);
    await admin.query(`INSERT INTO horse_power.orders(id,tenant_id,number,kind,status,customer_id,vehicle_id,entered_on,due_on,completed_on,km,problem,notes,total)
      SELECT $1||lpad(n::text,5,'0'),'local-a',1000000+n,'order','completed','local-a-customer','local-a-vehicle','2026-10-01','2026-10-01','2026-10-02',100,'AUD14 Fictício',repeat('Observação fictícia ',15),12000 FROM generate_series(1,2000) n`,[prefix]);
    await admin.query(`INSERT INTO horse_power.order_items(id,tenant_id,order_id,catalog_id,kind,name,quantity,price,cost)
      SELECT $1||lpad(n::text,5,'0')||'-'||i,'local-a',$1||lpad(n::text,5,'0'),$2,'product','Peça Fictícia',1,1000,500
      FROM generate_series(1,2000) n CROSS JOIN generate_series(1,12) i`,[prefix,prefix+"product"]);
    await admin.query(`INSERT INTO horse_power.checklists(id,tenant_id,order_id,customer_name,plate,vehicle_label,inspector,created_at)
      SELECT $1||'check-'||lpad(n::text,5,'0'),'local-a',$1||lpad(n::text,5,'0'),'AUD14 Fictício 100%_','ABC1D23','Modelo Fictício','Responsável Fictício','2026-10-02'
      FROM generate_series(1,126) n`,[prefix]);
    await admin.query(`INSERT INTO horse_power.stock_movements(id,tenant_id,catalog_id,order_id,quantity,reason,user_id,created_at)
      SELECT $1||'movement-'||lpad(n::text,5,'0'),'local-a',$2,$1||lpad(n::text,5,'0'),1,'AUD14 Fictício','local-owner-a','2026-10-02'
      FROM generate_series(1,126) n`,[prefix,prefix+"product"]);
    await admin.query("COMMIT");seeded=true;
    server=createApp(db).listen(0,"127.0.0.1");await once(server,"listening");
    const base="http://127.0.0.1:"+(server.address() as {port:number}).port;
    const credentials=JSON.parse(readFileSync(process.env.LOCAL_TEST_CREDENTIALS_FILE||"data/local-credentials.json","utf8"));
    const c=credentials.find((x:any)=>x.tenant==="local-a");
    const login=await fetch(base+"/api/login",{method:"POST",headers:{"Content-Type":"application/json",Origin:"http://127.0.0.1:5173"},body:JSON.stringify({email:c.email,password:c.password})});
    assert.equal(login.status,200);
    const cookie=login.headers.get("set-cookie")!.split(";")[0];
    async function get<T>(path:string){const start=performance.now();const r=await fetch(base+"/api"+path,{headers:{Cookie:cookie,Origin:"http://127.0.0.1:5173"}});assert.equal(r.status,200,await r.clone().text().then(s=>s.slice(0,250)));const text=await r.text();return {value:JSON.parse(text) as T,bytes:Buffer.byteLength(text),ms:Math.round(performance.now()-start)};}
    const full=await get<Workspace>("/workspace?view=full"),home=await get<Workspace>("/workspace?view=home"),list=await get<Workspace>("/workspace?view=orders");
    const id=prefix+"00001",detail=await get<Workspace>("/workspace?view=order&order="+id);
    assert.equal(full.value.orders.filter(o=>o.id.startsWith(prefix)).length,2000);
    assert.equal(full.value.orders.filter(o=>o.id.startsWith(prefix)).reduce((s,o)=>s+o.items.length,0),24000);
    assert.ok(home.bytes<full.bytes*.25);
    assert.ok(list.bytes<full.bytes*.35);
    assert.ok(detail.bytes<full.bytes*.30);
    assert.deepEqual(detail.value.orders.find(o=>o.id===id),full.value.orders.find(o=>o.id===id));
    assert.equal(detail.value.orders.filter(o=>o.id.startsWith(prefix)).reduce((n,o)=>n+o.items.length,0),12);
    type Page={rows:{id:string}[];count:number;page:number;pageSize:number};
    const a=await get<Page>("/checklists?page=1&q="+encodeURIComponent("AUD14 Fictício 100%_"));
    const b=await get<Page>("/checklists?page=2&q="+encodeURIComponent("AUD14 Fictício 100%_"));
    const cpage=await get<Page>("/checklists?page=3&q="+encodeURIComponent("AUD14 Fictício 100%_"));
    assert.equal(a.value.count,126);assert.equal(a.value.rows.length,50);assert.equal(cpage.value.rows.length,26);
    assert.equal(new Set([...a.value.rows,...b.value.rows,...cpage.value.rows].map(x=>x.id)).size,126);
    const movement=await get<Page>("/stock/movements?page=3&q="+encodeURIComponent("AUD14 Fictício 100%_"));
    assert.equal(movement.value.count,126);assert.equal(movement.value.rows.length,26);
    console.log("AUD-14 PostgreSQL 17 fixture bytes and ms: "+JSON.stringify({full:{bytes:full.bytes,ms:full.ms},home:{bytes:home.bytes,ms:home.ms},orders:{bytes:list.bytes,ms:list.ms},detail:{bytes:detail.bytes,ms:detail.ms}}));
  }finally{
    if(server)await new Promise<void>(resolve=>server!.close(()=>resolve()));
    await db.close();
    if(seeded){
      await admin.query("BEGIN");
      for(const table of ["stock_movements","checklists","order_items","orders","catalog"])await admin.query("DELETE FROM horse_power."+table+" WHERE tenant_id='local-a' AND id LIKE $1",[prefix+"%"]);
      await admin.query("COMMIT");
    }else await admin.query("ROLLBACK").catch(()=>{});
    await admin.end();
  }
});
