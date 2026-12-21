import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { once } from "node:events";
import { createLocalDatabase } from "../server/db/local";
import { createApp } from "../server/app";
import { digest } from "../server/auth/session";
if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const expectedCatalogModels = process.env.CATALOG_EXPECT_FULL === "1" ? 7534 : 1;
test("PostgreSQL local: autenticação, oficinas, transações e RLS do catálogo", async t => {
  const db = await createLocalDatabase();
  t.after(()=>db.close());
  await t.test("Fornecedor e parceiro mantêm segmentos separados por oficina", async () => {
    const { saveSupplier, listSuppliers, listPartners } = await import("../server/services/suppliers");
    const a = { tenantId: "local-a", userId: "local-owner-a", role: "owner" };
    const b = { tenantId: "local-b", userId: "local-owner-b", role: "owner" };
    const stop = new Error("rollback contatos fictícios");
    await assert.rejects(db.transaction(async () => {
      await db.prepare("SELECT set_config('app.user_id',?,true),set_config('app.tenant_id',?,true)").get(a.userId,a.tenantId);
      const supplier = await saveSupplier(db, a, { name: "Fornecedor fictício", segment: "Peças Motor" });
      const partner = await saveSupplier(db, a, { name: "Parceiro fictício", segment: "Retífica" }, undefined, "partners");
      await saveSupplier(db, a, { name: "Fornecedor fictício atualizado" }, supplier);
      assert.equal((await listSuppliers(db, a)).find(row => row.id === supplier)?.segment, "Peças Motor");
      assert.equal((await listPartners(db, a)).find(row => row.id === partner)?.segment, "Retífica");
      assert.equal((await listSuppliers(db, a)).some(row => row.id === partner), false);
      assert.equal((await listPartners(db, b)).some(row => row.id === partner), false);
      await assert.rejects(saveSupplier(db, b, { name: "Alteração indevida" }, partner, "partners"), /não encontrado/);
      throw stop;
    }), error => error === stop);
  });
  await t.test("OS-008: restrição PostgreSQL aceita aguardando aprovação sem vínculos nem cobrança", async () => {
    const { adminClient } = await import("../scripts/local-admin");
    const admin = adminClient(); await admin.connect();
    try {
      await admin.query("BEGIN");
      await admin.query(`INSERT INTO horse_power.orders(id,tenant_id,number,kind,status,entered_on,due_on,km)
        VALUES('os008-fixture','local-a',9999999,'quote','quote','2026-12-03','',0)`);
      await admin.query("UPDATE horse_power.orders SET status='awaiting_approval' WHERE id='os008-fixture'");
      const row = await admin.query("SELECT status,kind,customer_id,vehicle_id FROM horse_power.orders WHERE id='os008-fixture'");
      assert.deepEqual(row.rows[0], {status:"awaiting_approval",kind:"quote",customer_id:null,vehicle_id:null});
    } finally { await admin.query("ROLLBACK"); await admin.end(); }
  });
  await t.test("controle coletivo aposentado não concede catálogo em futuras ativações", async () => {
    const { adminClient } = await import("../scripts/local-admin");
    const admin = adminClient(); await admin.connect();
    try {
      const state = await admin.query(`SELECT
        NOT EXISTS (
          SELECT 1 FROM pg_trigger
          WHERE tgrelid='platform_admin.workshops'::regclass
            AND tgname='catalog_test_access_after_activation'
            AND NOT tgisinternal
        ) AS no_bulk_activation_trigger,
        to_regprocedure('platform_admin.set_catalog_test_access(text,text,boolean,timestamptz,text)') IS NULL AS no_bulk_setter,
        to_regprocedure('platform_admin.apply_catalog_test_access(text,text)') IS NULL AS no_bulk_applier,
        to_regprocedure('platform_admin.manage_catalog_access(text,text,boolean,timestamptz,text)') IS NOT NULL AS individual_control_available,
        to_regclass('service_catalog.tenant_access') IS NOT NULL AS workshop_access_preserved`);
      assert.deepEqual(state.rows[0], {
        no_bulk_activation_trigger: true,
        no_bulk_setter: true,
        no_bulk_applier: true,
        individual_control_available: true,
        workshop_access_preserved: true,
      });
    } finally { await admin.end(); }
  });
  await t.test("CAD-005: campos FIPE e vínculo manual permanecem no veículo da oficina", async () => {
    const { adminClient } = await import("../scripts/local-admin");
    const admin = adminClient(); await admin.connect();
    try {
      const columns = await admin.query("SELECT column_name FROM information_schema.columns WHERE table_schema='horse_power' AND table_name='vehicles' AND column_name IN ('model_year','fuel','service_link_mode')");
      assert.deepEqual(columns.rows.map((row: any) => row.column_name).sort(), ["fuel", "model_year", "service_link_mode"]);
      await admin.query("BEGIN");
      await admin.query("INSERT INTO horse_power.vehicles(id,tenant_id,customer_id,plate,brand,model,year,fipe_model,model_year,fuel,service_link_mode) VALUES('cad005-fixture','local-a',(SELECT id FROM horse_power.customers WHERE tenant_id='local-a' LIMIT 1),'CAD0A05','Marca Fictícia','Modelo antigo',2020,'Modelo FIPE fictício',2021,'Flex','none')");
      const row = await admin.query("SELECT fipe_model,model_year,fuel,service_link_mode FROM horse_power.vehicles WHERE id='cad005-fixture'");
      assert.deepEqual(row.rows[0], { fipe_model: "Modelo FIPE fictício", model_year: 2021, fuel: "Flex", service_link_mode: "none" });
      await admin.query("ROLLBACK");
    } catch (error) { await admin.query("ROLLBACK").catch(() => {}); throw error; }
    finally { await admin.end(); }
  });
  const credentialsPath=process.env.LOCAL_TEST_CREDENTIALS_FILE || "data/local-credentials.json";
  const credentials=JSON.parse(readFileSync(credentialsPath,"utf8"));
  const catalogRead = <T>(tenant: string, callback: () => Promise<T>) =>
    db.withRequestContext!({"app.tenant_id": tenant, "app.user_id": tenant === "local-a" ? "local-owner-a" : "local-owner-b"}, callback, () => false);
  await t.test("migração de serviços próprios preserva isolamento e impede nomes duplicados normalizados", async () => {
    const { adminClient } = await import("../scripts/local-admin");
    const admin = adminClient(); await admin.connect();
    try {
      const columns = await admin.query(`SELECT column_name FROM information_schema.columns
        WHERE table_schema='horse_power' AND table_name='workshop_services'
          AND column_name IN ('description','cost_known','service_type','name_key')`);
      assert.deepEqual(columns.rows.map((row: any) => row.column_name).sort(), ["cost_known","description","name_key","service_type"]);
      await admin.query("BEGIN");
      const first = "00000000-0000-4000-8000-000000000101";
      const second = "00000000-0000-4000-8000-000000000102";
      const third = "00000000-0000-4000-8000-000000000103";
      const insert = "INSERT INTO horse_power.workshop_services(id,tenant_id,name,name_key,description,service_type,execution,minutes,price,cost,cost_known,pricing_mode,reference) VALUES($1,$2,$3,$4,'','private','internal',0,1000,0,0,'price',$5)";
      await admin.query(insert, [first,"local-a","Revisão elétrica","revisao eletrica","SRV-PG-101"]);
      await admin.query(insert, [second,"local-b","Revisao eletrica","revisao eletrica","SRV-PG-101"]);
      await assert.rejects(admin.query(insert, [third,"local-a","REVISÃO ELÉTRICA","revisao eletrica","SRV-PG-103"]), { code: "23505" });
      await admin.query("ROLLBACK");
    } catch (error) {
      await admin.query("ROLLBACK").catch(() => {});
      throw error;
    } finally { await admin.end(); }
  });
  await t.test("migração PostgreSQL de categorias e referências mantém unicidade e vínculo por oficina", async () => {
    const { adminClient } = await import("../scripts/local-admin");
    const admin = adminClient(); await admin.connect();
    try {
      const columns = await admin.query(`SELECT column_name FROM information_schema.columns
        WHERE table_schema='horse_power' AND table_name='workshop_services' AND column_name IN ('reference','category_id')`);
      assert.deepEqual(columns.rows.map((row: any) => row.column_name).sort(), ["category_id","reference"]);
      await admin.query("BEGIN");
      const categoryA = "00000000-0000-4000-8000-000000000201", categoryB = "00000000-0000-4000-8000-000000000202";
      const serviceA = "00000000-0000-4000-8000-000000000203", serviceB = "00000000-0000-4000-8000-000000000204";
      await admin.query("INSERT INTO horse_power.workshop_service_categories(id,tenant_id,name,name_key) VALUES($1,'local-a','Elétrica','eletrica'),($2,'local-b','Elétrica','eletrica')", [categoryA,categoryB]);
      const insert = "INSERT INTO horse_power.workshop_services(id,tenant_id,name,execution,minutes,price,cost,pricing_mode,service_type,name_key,reference,category_id) VALUES($1,$2,$3,'internal',0,1000,0,'price','private',$3,$4,$5)";
      await admin.query(insert, [serviceA,"local-a","Serviço fictício A","SRV-EST005-1",categoryA]);
      await admin.query(insert, [serviceB,"local-b","Serviço fictício B","SRV-EST005-1",categoryB]);
      const expectConstraint = async (query: () => Promise<unknown>, code: string) => {
        await admin.query("SAVEPOINT est005_constraint_check");
        await assert.rejects(query(), { code });
        await admin.query("ROLLBACK TO SAVEPOINT est005_constraint_check");
        await admin.query("RELEASE SAVEPOINT est005_constraint_check");
      };
      await expectConstraint(() => admin.query(insert, ["00000000-0000-4000-8000-000000000205","local-a","Outro serviço","srv-est005-1",categoryA]), "23505");
      await expectConstraint(() => admin.query(insert, ["00000000-0000-4000-8000-000000000206","local-a","Serviço cruzado","SRV-EST005-2",categoryB]), "23503");
      await expectConstraint(() => admin.query("INSERT INTO horse_power.workshop_service_categories(id,tenant_id,name,name_key) VALUES('00000000-0000-4000-8000-000000000207','local-a','ELETRICA','eletrica')"), "23505");
      await admin.query("ROLLBACK");
    } catch (error) { await admin.query("ROLLBACK").catch(() => {}); throw error; }
    finally { await admin.end(); }
  });
  await t.test("migração PostgreSQL registra metadados de auditoria de veículos",async()=>{
    const {adminClient}=await import("../scripts/local-admin");
    const admin=adminClient(); await admin.connect();
    try {
      const column=await admin.query("SELECT column_default,is_nullable FROM information_schema.columns WHERE table_schema='horse_power' AND table_name='audit_events' AND column_name='metadata'");
      assert.equal(column.rowCount,1);
      assert.equal(column.rows[0].column_default,"'{}'::text");
      assert.equal(column.rows[0].is_nullable,"NO");
    } finally { await admin.end(); }
  });
  await t.test("porte direto não reaplica exceção histórica nem cria classificação paralela",async()=>{
    const {adminClient}=await import("../scripts/local-admin"); const admin=adminClient(); await admin.connect();
    try {
      await admin.query("BEGIN");
      const before=Number((await admin.query("SELECT count(*) n FROM service_catalog.model_labor_categories")).rows[0].n);
      const cls=(await admin.query("SELECT id FROM service_catalog.classifications WHERE name='Médio'")).rows[0].id;
      const brand="00000000-0000-4000-8000-000000000009",family="00000000-0000-4000-8000-000000000010",base="00000000-0000-4000-8000-000000000011";
      const importedId=process.env.CATALOG_EXPECT_FULL === "1" ? "00000000-0000-4000-8000-000000000015" : "ab7b2905-17d3-4664-8743-62ef07085599";
      await admin.query("INSERT INTO service_catalog.brands(id,name) VALUES($1,'Marca Fictícia Importada')",[brand]);
      await admin.query("INSERT INTO service_catalog.families(id,brand_id) VALUES($1,$2)",[family,brand]);
      await admin.query("INSERT INTO service_catalog.bases(id,family_id,service_count) VALUES($1,$2,0)",[base,family]);
      await admin.query("INSERT INTO service_catalog.models(id,brand_id,family_id,classification_id,name,fipe_code,complete,service_count,base_id,excluded_service_ids) VALUES($1,$2,$3,$4,'Modelo Fictício Importado','999999-9',1,0,$5,'[]')",[importedId,brand,family,cls,base]);
      const model=(await admin.query("SELECT c.name FROM service_catalog.models m JOIN service_catalog.classifications c ON c.id=m.classification_id WHERE m.id=$1",[importedId])).rows[0];
      assert.equal(model.name,"Médio");
      assert.equal(Number((await admin.query("SELECT count(*) n FROM service_catalog.model_labor_categories")).rows[0].n),before);
      assert.equal((await admin.query("SELECT 1 FROM pg_trigger WHERE tgrelid='service_catalog.models'::regclass AND tgname='assign_model_labor_category_after_catalog_import'")).rowCount,0);
    } finally { await admin.query("ROLLBACK"); await admin.end(); }
  });
  await t.test("catálogo sem contexto não é visível; autorização da oficina é obrigatória",async()=>{
    assert.equal((await db.prepare("SELECT * FROM service_catalog.models").all()).length,0);
    assert.equal(await catalogRead("local-a",async()=>(await db.prepare("SELECT count(*) n FROM service_catalog.models").get() as any).n),expectedCatalogModels);
    assert.equal(await catalogRead("local-b",async()=>(await db.prepare("SELECT * FROM service_catalog.models").all()).length),0);
    assert.equal((await db.prepare("SELECT * FROM service_catalog.models").all()).length,0);
    await assert.rejects(catalogRead("local-a",async()=>{throw new Error("rollback contexto");}));
    assert.equal((await db.prepare("SELECT * FROM service_catalog.models").all()).length,0);
    const parallel=await Promise.all(["local-a","local-b","local-a","local-b"].map(tenant=>catalogRead(tenant,async()=>(await db.prepare("SELECT count(*) n FROM service_catalog.models").get() as any).n)));
    assert.deepEqual(parallel,[expectedCatalogModels,0,expectedCatalogModels,0]);
  });
  await t.test("runtime não pode alterar catálogo nem se autoliberar",async()=>{
    for (const sql of [
      "INSERT INTO service_catalog.brands(id,name) VALUES('00000000-0000-4000-8000-999999999999','Teste')",
      "UPDATE service_catalog.services SET name='Teste'",
      "DELETE FROM service_catalog.models",
      "UPDATE service_catalog.tenant_access SET enabled=true",
      "CREATE TABLE service_catalog.forbidden(id int)"
    ]) await assert.rejects(db.exec(sql),{code:"42501"});
  });
  await t.test("erros de negócio revertem a transação",async()=>{
    await assert.rejects(db.transaction(async()=>{
      await db.prepare("INSERT INTO customers(id,tenant_id,name) VALUES(?,?,?)").run("local-rollback","local-a","Fictício");
      throw new Error("rollback");
    }));
    assert.equal(await db.prepare("SELECT id FROM customers WHERE id=?").get("local-rollback"),undefined);
  });
  await t.test("liberação vencida e release inativa impedem leitura mesmo com tenant",async()=>{
    const { adminClient } = await import("../scripts/local-admin");
    const admin=adminClient();await admin.connect();
    try {
    for(const mutation of [
        "UPDATE service_catalog.tenant_access SET valid_until=now()-interval '1 day' WHERE tenant_id='local-a'",
      "UPDATE service_catalog.releases SET status='retired' WHERE status='active'"
      ]){
        await admin.query("BEGIN");
        try {
          await admin.query(mutation);
          await admin.query("SET LOCAL ROLE hp_local_app");
          await admin.query("SELECT set_config('app.tenant_id','local-a',true)");
          assert.equal((await admin.query("SELECT * FROM service_catalog.models LIMIT 1")).rows.length,0);
        } finally {await admin.query("ROLLBACK");}
      }
    } finally {await admin.end();}
  });
  await t.test("OS PostgreSQL resolve catálogo e preserva snapshot de serviço",async()=>{
    const { saveOrder, listOrders }=await import("../server/services/workshop");
    const { searchModels, searchRepairServices }=await import("../server/services/repairCatalog");
    const ctx={tenantId:"local-a",userId:"local-owner-a",role:"owner"};
    let model: string, serviceId: string, serviceQuery: string;
    if(process.env.CATALOG_EXPECT_FULL === "1"){
      const example=await catalogRead("local-a",async()=>db.prepare(`SELECT m.id,m.name,m.brand_id,b.name brand,s.service_id,s.service_name FROM service_catalog.models m
        JOIN service_catalog.brands b ON b.id=m.brand_id JOIN service_catalog.model_services s ON s.model_id=m.id
        WHERE s.minutes>0 ORDER BY m.id,s.service_id LIMIT 1`).get() as any);
      const models=await catalogRead("local-a",()=>searchModels(db,ctx,{brand_id:example.brand_id,q:example.name}));
      const selected=models.items.find(item=>item.id===example.id);
      assert.ok(selected);
      model=selected.id;serviceId=example.service_id;serviceQuery=example.service_name;
    } else {
      const example=await catalogRead("local-a",async()=>db.prepare("SELECT brand_id FROM service_catalog.models WHERE name=? ORDER BY id LIMIT 1").get("Modelo Fictício") as any);
      const models=await catalogRead("local-a",()=>searchModels(db,ctx,{brand_id:example.brand_id,q:"ficticio"}));
      assert.equal(models.items.length,1);
      assert.equal(models.items[0].commercial_category_id,"compacto");
      model=models.items[0].id;serviceId="";serviceQuery="inspecao";
    }
    const services=await catalogRead("local-a",()=>searchRepairServices(db,ctx,model,{q:serviceQuery}));
    const service=serviceId ? services.items.find(item=>item.service_id===serviceId) : services.items[0];
    assert.ok(service);
    const existingOrderIds = (await listOrders(db, "local-a")).map((row) => row.id).sort();
    const stop=new Error("rollback fixture OS");
    await assert.rejects(db.transaction(async()=>{
       await db.prepare("SELECT set_config('app.user_id',?,true)").get(ctx.userId);
       await db.withTenantRead("local-a",async()=>db.prepare("INSERT INTO labor_commercial_rates(tenant_id,category_id,hourly_rate) VALUES('local-a','compacto',12000) ON CONFLICT(tenant_id,category_id) DO UPDATE SET hourly_rate=excluded.hourly_rate").run());
      const id=await saveOrder(db,ctx,{status:"quote",customer_id:"local-a-customer",vehicle_id:"local-a-vehicle",service_model_id:model,entered_on:"2026-10-20",due_on:"2026-10-20",km:0,discount:0,notes:"",problem:"",
        items:[{repair_service_id:service.service_id,repair_model_id:model,price:6000,quantity:1}]});
      const saved=(await listOrders(db,"local-a")).find(row=>row.id===id)!;
      assert.ok(saved);assert.equal(saved.total,6000);
      assert.ok(saved.items[0].service_details.minutes>0);
      assert.equal(saved.items[0].service_details.hourly_rate,12000);
      assert.equal((await listOrders(db,"local-b")).length,0);
      throw stop;
    }),e=>e===stop);
    assert.deepEqual((await listOrders(db, "local-a")).map((row) => row.id).sort(), existingOrderIds);
  });
  await t.test("OS finalizada reabre com reversão atômica e bloqueia recebimento confirmado", async () => {
    const { saveOrder, transitionOrder, listOrders } = await import("../server/services/workshop");
    const ctx = { tenantId: "local-a", userId: "local-owner-a", role: "owner" };
    const stop = new Error("rollback reopen fixture");
    await assert.rejects(db.transaction(async () => {
      await db.prepare("SELECT set_config('app.user_id',?,true)").get(ctx.userId);
      await db.withTenantRead("local-a", async () => {
        await db.prepare("INSERT INTO catalog(id,tenant_id,kind,name,sku,cost,price,stock,minimum_stock) VALUES('reopen-product','local-a','product','Peça fictícia','REOPEN',500,1000,3,0)").run();
      });
      const record = await saveOrder(db, ctx, {
        status: "open", customer_id: "local-a-customer", vehicle_id: "local-a-vehicle",
        entered_on: "2026-10-30", due_on: "2026-11-03", km: 0, discount: 0,
        notes: "", problem: "", items: [{ catalog_id: "reopen-product", quantity: 1, price: 1000 }],
      });
      await transitionOrder(db, ctx, record, "completed");
      assert.equal((await db.withTenantRead("local-a", () => db.prepare("SELECT stock FROM catalog WHERE id='reopen-product'").get()))!.stock, 2);
      await transitionOrder(db, ctx, record, "open");
      assert.equal((await listOrders(db, "local-a")).find(row => row.id === record)!.status, "open");
      assert.equal((await db.withTenantRead("local-a", () => db.prepare("SELECT stock FROM catalog WHERE id='reopen-product'").get()))!.stock, 3);
      assert.equal((await db.withTenantRead("local-a", () => db.prepare("SELECT count(*) n FROM receivables WHERE order_id=?").get(record)))!.n, 0);
      await transitionOrder(db, ctx, record, "completed");
      await db.withTenantRead("local-a", () => db.prepare("UPDATE receivables SET status='paid' WHERE order_id=?").run(record));
      await assert.rejects(transitionOrder(db, ctx, record, "open"), /recebimento confirmado/);
      assert.equal((await listOrders(db, "local-a")).find(row => row.id === record)!.status, "completed");
      assert.equal((await db.withTenantRead("local-a", () => db.prepare("SELECT stock FROM catalog WHERE id='reopen-product'").get()))!.stock, 2);
      assert.equal((await db.withTenantRead("local-a", () => db.prepare("SELECT status FROM receivables WHERE order_id=?").get(record)))!.status, "paid");
      throw stop;
    }), error => error === stop);
  });
  await t.test("CAD-005: troca atômica, confirmação, histórico, bloqueios e isolamento no PostgreSQL", async () => {
    const { saveOrder, listOrders } = await import("../server/services/workshop");
    const ctx = { tenantId: "local-a", userId: "local-owner-a", role: "owner" };
    const stop = new Error("rollback CAD005");
    await assert.rejects(db.transaction(async () => {
      await db.withTenantRead("local-a", async () => {
        await db.prepare("INSERT INTO vehicles(id,tenant_id,customer_id,plate,brand,model,year,fipe_model,model_year,fuel) VALUES('cad005-second','local-a','local-a-customer','CAD0A05','Fictícia','Legado',2020,'Modelo FIPE Fictício',2021,'Flex')").run();
        await db.prepare("INSERT INTO catalog(id,tenant_id,kind,name,sku,cost,price,stock,minimum_stock) VALUES('cad005-product','local-a','product','Peça fictícia','CAD005',500,1000,0,0)").run();
      });
      const base = { status: "quote", customer_id: "local-a-customer", vehicle_id: "local-a-vehicle", entered_on: "2026-10-30", due_on: "2026-10-30", km: 10, discount: 0, notes: "Observação preservada", problem: "Relato preservado", items: [{ catalog_id: "cad005-product", quantity: 2, price: 1000 }] };
      const order = await saveOrder(db, ctx, base);
      const next = { ...base, vehicle_id: "cad005-second", items: [] };
      await assert.rejects(saveOrder(db, ctx, next, order), /Confirme a troca/);
      let saved = (await listOrders(db, ctx.tenantId)).find(o => o.id === order)!;
      assert.equal(saved.vehicle_id, base.vehicle_id); assert.equal(saved.items.length, 1);
      await assert.rejects(saveOrder(db, ctx, { ...next, vehicle_id: "local-b-vehicle", confirm_vehicle_change: true }, order));
      await saveOrder(db, ctx, { ...next, confirm_vehicle_change: true }, order);
      saved = (await listOrders(db, ctx.tenantId)).find(o => o.id === order)!;
      assert.equal(saved.vehicle_id, next.vehicle_id); assert.equal(saved.items.length, 0); assert.equal(saved.total, 0); assert.equal(saved.notes, base.notes);
      const history = await db.prepare("SELECT metadata FROM audit_events WHERE tenant_id=? AND entity_id=? AND action LIKE 'order.vehicle_changed:%'").get(ctx.tenantId, order);
      assert.equal(JSON.parse(history!.metadata).previous_items[0].price, 1000);
      assert.equal((await listOrders(db, "local-b")).some(o => o.id === order), false);
      await db.prepare("INSERT INTO receivables(id,tenant_id,order_id,customer_id,description,amount,due_on) VALUES('cad005-r','local-a',?,'local-a-customer','Fictícia',1000,'2026-10-30')").run(order);
      await assert.rejects(saveOrder(db, ctx, { ...base, items: [], confirm_vehicle_change: true }, order), /movimentações ou cobrança/);
      throw stop;
    }), e => e === stop);
  });
  await t.test("RLS limita tarifas e serviços particulares ao tenant do contexto",async()=>{
    const {listWorkshopServices}=await import("../server/services/repairCatalog");
    const serviceContext={tenantId:"local-a",userId:"local-owner-a",role:"owner"};
    const stop=new Error("rollback fixture RLS");
    await assert.rejects(db.transaction(async()=>{
    await db.withTenantRead("local-a",async()=>{
       await db.prepare("INSERT INTO labor_commercial_rates(tenant_id,category_id,hourly_rate) VALUES('local-a','compacto',12000) ON CONFLICT(tenant_id,category_id) DO UPDATE SET hourly_rate=excluded.hourly_rate").run();
      await db.prepare("INSERT INTO workshop_services(id,tenant_id,name,execution,commercial_category_id,reference) VALUES('00000000-0000-4000-8000-000000000091','local-a','Serviço Fictício Compacto','internal','compacto','SRV-COMPACTO'),('00000000-0000-4000-8000-000000000092','local-a','Serviço Fictício Premium','internal','premium','SRV-PREMIUM')").run();
    });
    assert.equal((await listWorkshopServices(db,serviceContext,{service_type:"legacy"})).items.length,2);
    assert.equal((await listWorkshopServices(db,serviceContext,{service_type:"legacy",category_id:"compacto"})).items.length,1);
    assert.equal((await listWorkshopServices(db,serviceContext,{service_type:"legacy",category_id:"premium"})).items.length,1);
    assert.equal((await listWorkshopServices(db,{...serviceContext,tenantId:"local-b",userId:"local-owner-b"},{})).items.length,0);
    const a=await db.withTenantRead("local-a",async()=>db.prepare("SELECT tenant_id,category_id,hourly_rate FROM labor_commercial_rates WHERE tenant_id='local-a'").all());
    const crossRate=await db.withTenantRead("local-a",async()=>db.prepare("SELECT tenant_id FROM labor_commercial_rates WHERE tenant_id='local-b'").all());
    const crossService=await db.withTenantRead("local-a",async()=>db.prepare("SELECT tenant_id FROM workshop_services WHERE tenant_id='local-b'").all());
    assert.deepEqual(a.map((row:any)=>[row.tenant_id,row.category_id,row.hourly_rate]),[["local-a","compacto",12000]]);
    assert.deepEqual(crossRate,[]);
    assert.deepEqual(crossService,[]);
    const {adminClient}=await import("../scripts/local-admin");const admin=adminClient();await admin.connect();
    try{
      await admin.query("BEGIN");
      await admin.query("INSERT INTO horse_power.workshop_services(id,tenant_id,name,execution,reference) VALUES('00000000-0000-4000-8000-000000000099','local-b','Serviço Fictício B','internal','SRV-OTHER-B')");
      await admin.query("SET LOCAL ROLE hp_local_app");
      await admin.query("SELECT set_config('app.tenant_id','local-a',true)");
      assert.deepEqual((await admin.query("SELECT tenant_id FROM horse_power.labor_commercial_rates WHERE tenant_id='local-b'")).rows,[]);
      assert.deepEqual((await admin.query("SELECT tenant_id FROM horse_power.workshop_services WHERE tenant_id='local-b'")).rows,[]);
      await assert.rejects(admin.query("INSERT INTO horse_power.labor_commercial_rates(tenant_id,category_id,hourly_rate) VALUES('local-b','medio',9999)"),{code:"42501"});
    } finally {await admin.query("ROLLBACK");await admin.end();}
    throw stop;
    }),e=>e===stop);
  });
  await t.test("OS-006: PDF atual, revogação, renovação e isolamento de links públicos",async()=>{
    const { saveWorkshopProfile,getWorkshopProfile }=await import("../server/services/workshopProfile");
    const { createShare,openOrderShare,readShare }=await import("../server/services/sharing");
    const { invalidateOrderShares,saveOrder }=await import("../server/services/workshop");
    const { issueDocument,readDocument,documentHistory }=await import("../server/services/documents");
    const { workshopLogo }=await import("./fixtures/workshopLogo");
    const original=await db.prepare("SELECT id,name,document_logo FROM tenants ORDER BY id").all();
    const stop=new Error("rollback OS-006 fictícia");
    await assert.rejects(db.transaction(async()=>{
      const profiles=[
        {tenant:"local-a",user:"local-owner-a",name:"Oficina Visual A",logo:workshopLogo(20,110,130)},
        {tenant:"local-b",user:"local-owner-b",name:"Oficina Visual B",logo:workshopLogo(100,60,160)}
      ];
      const input=(notes="")=>({
        status:"quote",guest_name:"Cliente Fictício",guest_plate:"ABC1D23",
        guest_vehicle:"Honda Civic",entered_on:"2026-10-21",due_on:"2026-10-21",
        km:0,problem:"Relato inicial",notes,discount:0,items:[]
      });
      const orders:string[]=[];
      for(const profile of profiles){
        const ctx={tenantId:profile.tenant,userId:profile.user,role:"owner"};
        await saveWorkshopProfile(db,ctx,{tenant_id:profile.tenant,name:profile.name,document_logo:profile.logo});
        const order=await saveOrder(db,ctx,input());
        orders.push(order);

        const first=await createShare(db,ctx,order);
        const firstToken=first.path.slice(3);
        assert.equal(first.expires_days,30);
        assert.ok(Date.parse(first.expires_at)>Date.now());
        assert.equal(first.reused,false);
        const firstDocument=await readShare(db,firstToken);
        assert.equal(firstDocument!.shop.name,profile.name);
        assert.equal(firstDocument!.shop.document_logo,profile.logo);
        const originalRevision=Number(first.document.revision);
        assert.equal(originalRevision,0);
        assert.equal((await documentHistory(db,ctx,"order",order)).revisions.length,0);

        const sameData=await saveOrder(db,ctx,input(),order);
        assert.equal(sameData,order);
        assert.equal((await openOrderShare(db,ctx,order)).path,first.path);
        assert.equal((await readShare(db,firstToken) as {updated_at?:string}).updated_at,undefined);

        await saveWorkshopProfile(db,ctx,{name:profile.name+" Atualizada"});
        assert.equal((await readShare(db,firstToken))!.shop.name,profile.name+" Atualizada");
        assert.equal((await getWorkshopProfile(db,ctx)).document_logo,profile.logo);

        await saveOrder(db,ctx,{...input("Descrição atualizada"),km:42100},order);
        const live=await readShare(db,firstToken);
        assert.ok(live && "km" in live);
        assert.equal(live.km,42100);
        assert.ok(live.updated_at && Number.isFinite(Date.parse(live.updated_at)));
        assert.equal((await openOrderShare(db,ctx,order)).path,first.path);
        assert.equal((await documentHistory(db,ctx,"order",order)).revisions.length,0);
        const currentPdf=await issueDocument(db,ctx,"order",order,true);
        assert.equal(currentPdf.order.notes,"Descrição atualizada");
        assert.equal(currentPdf.revision,0);

        await saveOrder(db,ctx,{...input("Descrição atualizada"),guest_name:"Outro cliente fictício"},order);
        assert.equal(await readShare(db,firstToken),null);
        const renewed=await openOrderShare(db,ctx,order);
        const renewedToken=renewed.path.slice(3);
        assert.notEqual(renewedToken,firstToken);
        assert.equal((await readShare(db,renewedToken))!.shop.name,profile.name+" Atualizada");
        const remaining=Date.parse(renewed.expires_at)-Date.now();
        assert.ok(remaining>29*24*60*60*1000 && remaining<=30*24*60*60*1000);
        assert.equal(renewed.expires_days,30);

        if(profile.tenant==="local-a"){
          const other={tenantId:"local-b",userId:"local-owner-b",role:"owner"};
          await assert.rejects(createShare(db,other,order),/não encontrado nesta oficina/);
          await assert.rejects(readDocument(db,other,"order",order,Number(currentPdf.revision)),/não encontrado nesta oficina/);
          await assert.rejects(saveOrder(db,other,input("Alteração de outra oficina"),order),/não encontrado/);
          assert.equal((await issueDocument(db,ctx,"order",order,true)).order.notes,"Descrição atualizada");
        }

        // Manual revocation invalidates the latest link and preserves all audit rows.
        assert.equal(await invalidateOrderShares(db,ctx,order),1);
        assert.equal(await readShare(db,renewedToken),null);
        const retained=await db.withTenantRead(profile.tenant,async()=>db.prepare(
          "SELECT token_hash,revoked,expires_at FROM public_shares WHERE tenant_id=? AND order_id=? ORDER BY expires_at",
        ).all(profile.tenant,order));
        assert.equal(retained.length,2);
        assert.ok(retained.every((row:any)=>Number(row.revoked)===1));
        const history=await documentHistory(db,ctx,"order",order);
        assert.equal(history.revisions.length,0);
      }
      assert.notEqual(orders[0],orders[1]);
      throw stop;
    }),error=>error===stop);
    assert.deepEqual(await db.prepare("SELECT id,name,document_logo FROM tenants ORDER BY id").all(),original);
    await assert.rejects(db.prepare("UPDATE document_revisions SET payload=payload WHERE false").run(),{code:"42501"});
    await assert.rejects(db.prepare("DELETE FROM document_revisions WHERE false").run(),{code:"42501"});
  });
  const server=createApp(db).listen(0,"127.0.0.1"); await once(server,"listening");
  t.after(()=>new Promise<void>(resolve=>server.close(()=>resolve())));
  const address=server.address(); assert.ok(address&&typeof address!=="string");
  const base="http://127.0.0.1:"+address.port;
  const request=(path:string,cookie="",body?:unknown)=>fetch(base+path,{method:body===undefined?"GET":"POST",headers:{"Content-Type":"application/json",Origin:"http://127.0.0.1:5173",...(cookie?{Cookie:cookie}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  await t.test("login operacional no PG17: reserva persistente, limite concorrente e janela", async () => {
    const { adminClient } = await import("../scripts/local-admin");
    const [first, other] = credentials;
    const key = digest("127.0.0.1:" + first.email.toLowerCase());
    const otherKey = digest("127.0.0.1:" + other.email.toLowerCase());
    const admin = adminClient(); await admin.connect();
    const attempt = async () => (await admin.query(
      "SELECT count,until_at FROM horse_power.login_attempts WHERE key=$1", [key],
    )).rows[0];
    const login = (email: string, password: string) => request("/api/login", "", { email, password });
    const fixtureWrongPassword = "Senha-Ficticia-Invalida-PG17";
    try {
      await admin.query("DELETE FROM horse_power.login_attempts WHERE key=ANY($1::text[])", [[key, otherKey]]);
      const denied = await login(first.email.toUpperCase(), fixtureWrongPassword);
      assert.equal(denied.status, 401);
      assert.equal(denied.headers.get("set-cookie"), null);
      const initial = await attempt();
      assert.equal(initial.count, 1, "a resposta de recusa não reverte a reserva");
      assert.ok(Number(initial.until_at) > Date.now(), "a janela começa ao reservar a primeira tentativa");

      // Seed the boundary in the disposable database; ordinary fixture requests
      // test admission under concurrency without any repeated password search.
      await admin.query("UPDATE horse_power.login_attempts SET count=9 WHERE key=$1", [key]);
      const concurrent = await Promise.all([
        login(first.email, fixtureWrongPassword), login(first.email.toUpperCase(), fixtureWrongPassword),
      ]);
      assert.deepEqual(concurrent.map(response => response.status).sort(), [401,429]);
      assert.ok(concurrent.every(response => response.headers.get("set-cookie") === null));
      assert.deepEqual(await attempt(), { count: 11, until_at: initial.until_at }, "não estender a janela");

      const locked = await login(first.email, first.password);
      assert.equal(locked.status, 429);
      assert.equal(locked.headers.get("set-cookie"), null);
      assert.deepEqual(await attempt(), { count: 11, until_at: initial.until_at });
      const independent = await login(other.email, other.password);
      assert.equal(independent.status, 200, "a janela não bloqueia outra identidade");
      assert.ok(independent.headers.has("set-cookie"));

      await admin.query("UPDATE horse_power.login_attempts SET until_at=0 WHERE key=$1", [key]);
      assert.equal((await login(first.email, fixtureWrongPassword)).status, 401);
      const restarted = await attempt();
      assert.equal(restarted.count, 1);
      assert.ok(Number(restarted.until_at) > Number(initial.until_at), "reinicia só após expirar");
      const success = await login(first.email, first.password);
      assert.equal(success.status, 200);
      const cookie = success.headers.get("set-cookie")?.split(";")[0];
      assert.ok(cookie);
      const session = await request("/api/session", cookie);
      assert.equal(session.status, 200);
      assert.equal((await session.json()).tenant.id, first.tenant);
      assert.equal(await attempt(), undefined, "a autenticação bem-sucedida limpa sua reserva");
    } finally {
      await admin.query("DELETE FROM horse_power.login_attempts WHERE key=ANY($1::text[])", [[key, otherKey]]).catch(() => {});
      await admin.end();
    }
  });
  await t.test("login, sessão e dados operacionais não cruzam oficinas",async(t)=>{
    const anonymousWorkspace = await request("/api/workspace");
    assert.equal(anonymousWorkspace.status,401,await anonymousWorkspace.text());
    assert.equal((await request("/api/login","",{email:credentials[0].email,password:"wrong-password"})).status,401);
    const sessions:string[]=[];
    for(const credential of credentials){
      const login=await request("/api/login","",{email:credential.email,password:credential.password});
      assert.equal(login.status,200);
      const cookie=login.headers.get("set-cookie")!.split(";")[0];sessions.push(cookie);
      const session=await request("/api/session",cookie);
      assert.equal(session.status,200,"a sessão deve estar disponível imediatamente após o login");
      const full = await session.json();
      assert.equal(full.tenant.id, credential.tenant);
      assert.ok(full.tenants.every((office:any) => !("document_logo" in office)));
      const check = await fetch(base + "/api/session", { headers: { Cookie: cookie, "X-Session-Check": "access" } });
      assert.equal(check.status, 200);
      const minimal = await check.json();
      assert.deepEqual(minimal, {
        tenant: { id: full.tenant.id }, user: { id: full.user.id }, role: full.role,
        ...(full.access !== undefined ? { access: full.access } : {}), modules: full.modules,
      });
      const workspace=await request("/api/workspace",cookie);assert.equal(workspace.status,200);
      const data=await workspace.json();
      assert.ok(data.customers.every((c:any)=>c.tenant_id===credential.tenant));
    }
    const localAIndex=credentials.findIndex((credential:any)=>credential.tenant==="local-a");
    assert.ok(localAIndex>=0);
    const localACookie=sessions[localAIndex];
    await t.test("ADM-002.2: API e workspace respeitam liberação de placas por oficina",async()=>{
      const {adminClient}=await import("../scripts/local-admin");
      const admin=adminClient();await admin.connect();
      const originalTokens=process.env.FIPEPLACA_TOKENS_JSON,originalAllow=process.env.FIPEPLACA_ALLOWED_TENANT_IDS;
      const originalLegacy=process.env.PLACA_FIPE_TOKENS_JSON;
      const prior=await admin.query("SELECT module_overrides FROM platform_admin.workshop_entitlements WHERE tenant_id='local-a'");
      try{
        process.env.FIPEPLACA_TOKENS_JSON=JSON.stringify({"local-a":"fixture-only"});
        delete process.env.FIPEPLACA_ALLOWED_TENANT_IDS;delete process.env.PLACA_FIPE_TOKENS_JSON;
        const change=async(enabled:boolean)=>admin.query("INSERT INTO platform_admin.workshop_entitlements(tenant_id,module_overrides,reason) VALUES('local-a',$1::jsonb,'Teste fictício de autorização') ON CONFLICT(tenant_id) DO UPDATE SET module_overrides=EXCLUDED.module_overrides",[JSON.stringify({...prior.rows[0]?.module_overrides,external_plate_lookup:enabled})]);
        await admin.query("INSERT INTO horse_power.vehicle_lookup_cache(tenant_id,plate,result_json,expires_at) VALUES('local-a','ADM2B22',$1,$2) ON CONFLICT(tenant_id,plate) DO UPDATE SET result_json=EXCLUDED.result_json,expires_at=EXCLUDED.expires_at",[JSON.stringify({source:"external",vehicle:{plate:"ADM2B22",brand:"Marca Fictícia"},message:"Prévia fictícia"}),Date.now()+60000]);
        await change(false);
        const blocked=await request("/api/vehicles/lookup",localACookie,{plate:"ADM2B22",tenant_id:"local-b"});
        assert.equal(blocked.status,200);
        const denied=await blocked.json();assert.equal(denied.code,"plate_lookup_forbidden");assert.equal(denied.vehicle,null);
        assert.equal((await (await request("/api/workspace",localACookie)).json()).plate_lookup_enabled,false);
        await change(true);
        const allowed=await request("/api/vehicles/lookup",localACookie,{plate:"ADM2B22"});
        assert.equal(allowed.status,200);assert.equal((await allowed.json()).source,"external");
        assert.equal((await (await request("/api/workspace",localACookie)).json()).plate_lookup_enabled,true);
        const otherIndex=credentials.findIndex((credential:{tenant:string})=>credential.tenant==="local-b");
        assert.ok(otherIndex>=0);
        const other=await request("/api/vehicles/lookup",sessions[otherIndex],{plate:"ADM2B22",tenant_id:"local-a"});
        assert.equal((await other.json()).vehicle,null,"cache e autorização não cruzam oficina");
      }finally{
        if(prior.rowCount)await admin.query("UPDATE platform_admin.workshop_entitlements SET module_overrides=$1::jsonb WHERE tenant_id='local-a'",[JSON.stringify(prior.rows[0].module_overrides)]);
        else await admin.query("DELETE FROM platform_admin.workshop_entitlements WHERE tenant_id='local-a'");
        await admin.query("DELETE FROM horse_power.vehicle_lookup_cache WHERE tenant_id='local-a' AND plate='ADM2B22'");
        for(const [key,value] of [["FIPEPLACA_TOKENS_JSON",originalTokens],["FIPEPLACA_ALLOWED_TENANT_IDS",originalAllow],["PLACA_FIPE_TOKENS_JSON",originalLegacy]] as const){
          if(value===undefined)delete process.env[key];else process.env[key]=value;
        }
        await admin.end();
      }
    });
    const sample=await catalogRead("local-a",async()=>db.prepare(`SELECT m.id,m.name,b.name brand,m.fipe_code FROM service_catalog.models m JOIN service_catalog.brands b ON b.id=m.brand_id
      WHERE m.complete=1 AND NOT EXISTS(SELECT 1 FROM service_catalog.models x WHERE x.brand_id=m.brand_id AND x.name=m.name AND x.id<>m.id)
      AND (COALESCE(m.fipe_code,'')='' OR (SELECT count(*) FROM service_catalog.models x WHERE x.brand_id=m.brand_id AND x.fipe_code=m.fipe_code)=1)
      ORDER BY m.id LIMIT 1`).get() as any);
    assert.ok(sample,"a fictional catalog model with a unique safe match should exist");
    const identified=await request("/api/repair-services/identify-model",localACookie,{brand:sample.brand,model:sample.name,fipe_code:sample.fipe_code||"",service_model_id:null});
    assert.equal(identified.status,200);
    const identifiedBody=await identified.json() as any;
    assert.equal(identifiedBody.status,"matched");
    assert.equal(identifiedBody.model.id,sample.id);
    const createdVehicle=await request("/api/customers-with-vehicle",localACookie,{
      customer:{name:"Cliente CAT013 Nulo",phone:"",email:"",document:"",birthday:"",address:"",notes:"",active:1},
      vehicle:{plate:"QAZ1C23",brand:sample.brand,model:sample.name,year:2020,color:"",km:0,chassis:"",fipe_code:sample.fipe_code||"",fipe_model:"",fipe_year_id:""}
    });
    const createdVehicleText=await createdVehicle.text();
    assert.equal(createdVehicle.status,201,createdVehicleText);
    const createdBody=JSON.parse(createdVehicleText) as any;
    const persistedLink=await db.withTenantRead("local-a",async()=>db.prepare("SELECT service_model_id FROM vehicles WHERE tenant_id=? AND id=?").get("local-a",createdBody.vehicle_id) as any);
    assert.equal(persistedLink.service_model_id,sample.id);
    const unlinkedResponse=await request("/api/customers-with-vehicle",localACookie,{
      customer:{name:"Cliente CAD005 sem vínculo"},
      vehicle:{plate:"QAZ1C24",brand:sample.brand,model:sample.name,year:2020,km:0,service_model_id:null}
    });
    const unlinkedText=await unlinkedResponse.text();
    assert.equal(unlinkedResponse.status,201,unlinkedText);
    const unlinked=JSON.parse(unlinkedText);
    const unlinkedVehicle=await db.withTenantRead("local-a",async()=>db.prepare("SELECT service_model_id,service_link_mode FROM vehicles WHERE tenant_id=? AND id=?").get("local-a",unlinked.vehicle_id) as any);
    assert.equal(unlinkedVehicle.service_model_id,"");
    assert.equal(unlinkedVehicle.service_link_mode,"none");

    const priorLookupTokens = process.env.FIPEPLACA_TOKENS_JSON;
    const priorLookupAllowlist = process.env.FIPEPLACA_ALLOWED_TENANT_IDS;
    try {
      process.env.FIPEPLACA_TOKENS_JSON = JSON.stringify({ "local-a": "synthetic-ci-token" });
      process.env.FIPEPLACA_ALLOWED_TENANT_IDS = "local-a";
      const platePreview = {
        source: "external",
        vehicle: { plate: "QAZ1C23", brand: "Marca Atualizada", model: "Modelo Atualizado", year: 2021, color: "Preto", fipe_code: "", fipe_model: "", fipe_year_id: "" },
        fipe_candidates: [{ codigoFipe: "004004-5", modelo: "Modelo FIPE Atualizado", anoModelo: 2021, anoId: "2021-1", combustivel: "Gasolina", confianca: "alta", matchAno: true, matchCombustivel: true }],
        fipe_status: "found",
        message: "Consulta sintética de teste.",
      };
      await db.prepare(
        "INSERT INTO vehicle_lookup_cache(tenant_id,plate,result_json,expires_at) VALUES(?,?,?,?) ON CONFLICT(tenant_id,plate) DO UPDATE SET result_json=excluded.result_json,expires_at=excluded.expires_at"
      ).run("local-a","QAZ1C23",JSON.stringify(platePreview),Date.now()+600000);
      const refreshed = await request(`/api/vehicles/${createdBody.vehicle_id}/lookup-refresh`,localACookie,{});
      assert.equal(refreshed.status,200);
      const previewBody = await refreshed.json() as any;
      assert.match(previewBody.confirmation_token,/^[a-f0-9]{64}$/);
      const updatePayload = {
        fields:["brand","fipe_code","fipe_year_id"],
        confirmation_token:previewBody.confirmation_token,
        fipe_candidate_index:0,
      };
      const forged = await request(`/api/vehicles/${createdBody.vehicle_id}/apply-lookup`,localACookie,{
        ...updatePayload,
        values:{brand:"Valor adulterado",fipe_code:"999999-9",fipe_year_id:"2020-1"},
      });
      assert.notEqual(forged.status,200);
      const localBCookie=sessions[credentials.findIndex((credential:any)=>credential.tenant==="local-b")];
      const crossTenant = await request(`/api/vehicles/${createdBody.vehicle_id}/apply-lookup`,localBCookie,updatePayload);
      assert.equal(crossTenant.status,404);
      const applied = await request(`/api/vehicles/${createdBody.vehicle_id}/apply-lookup`,localACookie,updatePayload);
      assert.equal(applied.status,200,await applied.text());
      const appliedVehicle = await db.withTenantRead("local-a",async()=>db.prepare(
        "SELECT brand,fipe_code,fipe_year_id,service_model_id FROM vehicles WHERE tenant_id=? AND id=?"
      ).get("local-a",createdBody.vehicle_id) as any);
      assert.equal(appliedVehicle.brand,"Marca Atualizada");
      assert.equal(appliedVehicle.fipe_code,"004004-5");
      assert.equal(appliedVehicle.fipe_year_id,"2021-1");
      assert.equal(appliedVehicle.service_model_id,sample.id);
      const auditRow = await db.withTenantRead("local-a",async()=>db.prepare(
        "SELECT metadata FROM audit_events WHERE tenant_id=? AND entity_id=? AND action='vehicles.external_lookup_updated' ORDER BY created_at DESC LIMIT 1"
      ).get("local-a",createdBody.vehicle_id) as any);
      const auditMetadata=JSON.parse(auditRow.metadata);
      assert.equal(auditMetadata.source,"external");
      assert.deepEqual(auditMetadata.after,{brand:"Marca Atualizada",fipe_code:"004004-5",fipe_year_id:"2021-1"});

      const secondPreviewResponse=await request(`/api/vehicles/${createdBody.vehicle_id}/lookup-refresh`,localACookie,{});
      const secondPreview=await secondPreviewResponse.json() as any;
      await db.prepare(
        "UPDATE vehicles SET color='Branco' WHERE tenant_id=? AND id=?"
      ).run("local-a",createdBody.vehicle_id);
      const staleApply=await request(`/api/vehicles/${createdBody.vehicle_id}/apply-lookup`,localACookie,{
        fields:["color"],confirmation_token:secondPreview.confirmation_token,
      });
      assert.equal(staleApply.status,409);
      assert.equal(await db.withTenantRead("local-a",async()=>db.prepare(
        "SELECT color FROM vehicles WHERE tenant_id=? AND id=?"
      ).get("local-a",createdBody.vehicle_id) as any).then((row:any)=>row.color),"Branco");

      const missingMetadataDb = {
        ...db,
        prepare(sql: string) {
          const statement = db.prepare(sql);
          if (/INSERT INTO audit_events.*metadata/i.test(sql)) {
            return {
              get: (...values: any[]) => statement.get(...values),
              all: (...values: any[]) => statement.all(...values),
              run: async (..._values: any[]) => {
                throw Object.assign(new Error('column "metadata" of relation "audit_events" does not exist'), { code: "42703" });
              },
            };
          }
          return statement;
        },
      } as typeof db;
      const guardedServer=createApp(missingMetadataDb).listen(0,"127.0.0.1");
      await once(guardedServer,"listening");
      try {
        const guardedAddress=guardedServer.address();
        assert.ok(guardedAddress&&typeof guardedAddress!=="string");
        const guardedRequest=(path:string,body:unknown)=>fetch("http://127.0.0.1:"+guardedAddress.port+path,{
          method:"POST",
          headers:{"Content-Type":"application/json",Origin:"http://127.0.0.1:5173",Cookie:localACookie},
          body:JSON.stringify(body),
        });
        const beforeMissingMetadata = await db.withTenantRead("local-a",async()=>db.prepare(
          "SELECT color FROM vehicles WHERE tenant_id=? AND id=?"
        ).get("local-a",createdBody.vehicle_id) as any);
        const previewWithoutMetadataResponse = await guardedRequest(`/api/vehicles/${createdBody.vehicle_id}/lookup-refresh`,{});
        assert.equal(previewWithoutMetadataResponse.status,200);
        const previewWithoutMetadata = await previewWithoutMetadataResponse.json() as any;
        const blockedWithoutMetadata = await guardedRequest(`/api/vehicles/${createdBody.vehicle_id}/apply-lookup`,{
          fields:["color"],confirmation_token:previewWithoutMetadata.confirmation_token,
        });
        assert.equal(blockedWithoutMetadata.status,503,await blockedWithoutMetadata.text());
        const afterMissingMetadata = await db.withTenantRead("local-a",async()=>db.prepare(
          "SELECT color FROM vehicles WHERE tenant_id=? AND id=?"
        ).get("local-a",createdBody.vehicle_id) as any);
        assert.equal(afterMissingMetadata.color,beforeMissingMetadata.color);
      } finally {
        await new Promise<void>(resolve=>guardedServer.close(()=>resolve()));
      }

      const serviceExample=await catalogRead("local-a",async()=>db.prepare(
        "SELECT service_id FROM service_catalog.model_services WHERE model_id=? AND minutes>0 ORDER BY service_id LIMIT 1"
      ).get(sample.id) as any);
      if(serviceExample){
        const {saveOrder}=await import("../server/services/workshop");
        await assert.rejects(catalogRead("local-a",()=>saveOrder(db,{tenantId:"local-a",userId:"local-owner-a",role:"owner"},{
          status:"quote",customer_id:createdBody.id,vehicle_id:createdBody.vehicle_id,service_model_id:sample.id,
          entered_on:"2026-10-25",due_on:"2026-10-25",km:0,discount:0,notes:"",problem:"",
          items:[{id:"cat013-stale-link",repair_service_id:serviceExample.service_id,repair_model_id:sample.id,price:1000,quantity:1}],
        })),/divergem do vínculo técnico/);
      } else {
        assert.fail("A synthetic catalog fixture needs one service to verify stale vehicle links.");
      }
    } finally {
      if(priorLookupTokens===undefined) delete process.env.FIPEPLACA_TOKENS_JSON;
      else process.env.FIPEPLACA_TOKENS_JSON=priorLookupTokens;
      if(priorLookupAllowlist===undefined) delete process.env.FIPEPLACA_ALLOWED_TENANT_IDS;
      else process.env.FIPEPLACA_ALLOWED_TENANT_IDS=priorLookupAllowlist;
    }

    const partnersResponse = await request("/api/partners", sessions[0]);
    assert.equal(partnersResponse.status, 200, "A rota de parceiros deve passar pelo módulo de Fornecedores.");
    assert.ok(Array.isArray(await partnersResponse.json()));
    assert.equal((await request("/api/tenant",sessions[0],{tenant_id:"local-b"})).status,403);
    assert.equal((await request("/api/logout",sessions[0],{})).status,200);
    assert.equal((await request("/api/session",sessions[0])).status,401);
    await request("/api/logout",sessions[1],{});
  });
});

