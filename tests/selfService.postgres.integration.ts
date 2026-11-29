import test from "node:test";
import assert from "node:assert/strict";
import { createHash, randomUUID, randomBytes } from "node:crypto";
import express from "express";
import { once } from "node:events";
import pg from "pg";
import { adminClient } from "../scripts/local-admin.js";
import { platformAdminDatabaseUrl } from "../server/localConfig.js";
import { createPlatformAdminApp } from "../server/platformAdminApp.js";
import { createApp } from "../server/app.js";
import { selfServiceRoutes } from "../server/selfServiceRoutes.js";
import { stripeBillingService, type StripeRequest } from "../server/services/stripeBilling.js";
import { createLocalDatabase } from "../server/db/local.js";
import { createUserInvite, acceptEmployeeInvite, userCapacity } from "../server/services/workshopUsers.js";
import { readUserAccess } from "../server/services/userAccess.js";
import { defaultWorkshopModules } from "../shared/workshopModules.js";
import type { Context } from "../server/auth/session.js";
import { digest } from "../server/auth/session.js";
import { operationalJourney } from './helpers/operationalJourney.js';
import { financialJourney, type FinancialCall } from './helpers/financialJourney.js';
import { workshopLegalVersions, workshopLegalDocuments } from "../shared/workshopLegal.js";
import { nextBankingDay } from '../shared/bankingDays.js';

test("three plans: registration, email activation, settled payment, seats and isolated user access on PostgreSQL17", async () => {
  const root = adminClient(); await root.connect();
  const pool = new pg.Pool({ connectionString: platformAdminDatabaseUrl(process.env.PLATFORM_ADMIN_DATABASE_URL), ssl: false });
  const db = await createLocalDatabase();
  const actor = randomUUID();
  await root.query("INSERT INTO platform_admin.administrators(id,email,display_name,role,permissions,password_hash,totp_secret_ciphertext,active,enrolled) VALUES($1,$2,'Synthetic price fixture','principal','[]','fixture','fixture',true,true)", [actor, actor+'@example.test']);
  const suffix = randomBytes(6).toString("hex"), plans = ["basic", "professional", "premium"] as const;
  const emails = plans.map(p => `${p}-${suffix}@testes.osdrive.com.br`), tokens = new Map<string, string>();
  const previousPlans = (await root.query("SELECT * FROM platform_admin.plan_defaults")).rows;
  for (const [plan, max] of [["basic",2],["professional",5],["premium",10]]) await root.query("UPDATE platform_admin.plan_defaults SET configured=true,max_users=$2 WHERE plan_code=$1", [plan,max]);
  const previous = { enabled: process.env.SELF_SERVICE_TEST_ENABLED, emails: process.env.SELF_SERVICE_TEST_EMAILS };
  process.env.SELF_SERVICE_TEST_ENABLED = "true"; process.env.SELF_SERVICE_TEST_EMAILS = emails.join(",");
  const app = express(); app.use(express.json());
  app.use(selfServiceRoutes(pool, async i => { tokens.set(i.email, i.token); return { tokenHash: digest(i.token) }; }));
  app.use(createPlatformAdminApp(pool, "a".repeat(64)));
  app.use(createApp(db));
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening");
  const address = server.address(); assert.ok(address && typeof address !== "string");
  const post = (path: string, body: unknown, cookie = "") => fetch(`http://127.0.0.1:${address.port}` + path, { method: "POST", headers: { Origin: "http://127.0.0.1:5173", "Content-Type": "application/json", ...(cookie ? { Cookie: cookie } : {}) }, body: JSON.stringify(body) });
  const legal = { ...workshopLegalVersions, terms_accepted: true, privacy_acknowledged: true };
  const resources = new Map<string, any>();
  const transport: StripeRequest = async (path, input) => {
    if (path === "/checkout/sessions" && input) {
      const id = "cs_test_" + String(input.client_reference_id).replaceAll("-", "");
      const r = { id, livemode: false, url: "https://checkout.stripe.com/c/" + id, customer: "cus_" + id, client_reference_id: input.client_reference_id, status: "open", payment_status: "unpaid", amount_total: (input.line_items as any)[0].price_data.unit_amount, currency: "brl" };
      resources.set(path + "/" + id, r); return r;
    }
    assert.ok(resources.has(path), "unexpected mock provider resource"); return resources.get(path);
  };
  const billing = stripeBillingService(pool, transport, "http://127.0.0.1:5173", [], emails);
  const offices: string[] = [];
  let previousOperationalOrder: string | undefined;
  try {
    const commercialTenant = randomUUID();
    const commercialEmail = suffix + "@example.test";
    const activationHash = digest(randomUUID());
    const commercial = stripeBillingService(pool, async () => {
      throw new Error("O teste de elegibilidade não deve acionar o provedor");
    }, "https://osdrive.com.br", [], [], true);
    await pool.query(
      "SELECT platform_admin.create_workshop_commercial($1,$2,$3,$4,'','','basic',$5,$6,now()+interval '48 hours')",
      [commercialTenant, "Oficina comercial fictícia", "Master fictício", commercialEmail, randomUUID(), activationHash],
    );
    await assert.rejects(commercial.summary(commercialTenant), /não está autorizada/);
    const activated = await pool.query(
      "SELECT activated FROM platform_admin.complete_workshop_activation($1,$2,$3,'',0,$4)",
      [activationHash, randomUUID(), "a".repeat(32)+":"+"b".repeat(128), randomUUID()],
    );
    assert.equal(activated.rows[0].activated, true);
    assert.equal((await commercial.summary(commercialTenant)).test_mode, false);
    await assert.rejects(billing.summary(commercialTenant), /não está autorizada/);
    for (let i = 0; i < plans.length; i++) {
      const plan = plans[i], email = emails[i];
      const signup = { workshop: { name: `Oficina Fictícia ${plan}`, responsible_name: "Master Fictício", responsible_email: email }, plan_code: plan };
      assert.equal((await post("/admin-api/workshop-registration", signup)).status, 400);
      assert.equal((await post("/admin-api/workshop-registration", { ...signup, legal: { ...legal, terms_version: "old" } })).status, 409);
      assert.equal((await root.query("SELECT 1 FROM platform_admin.workshops WHERE responsible_email=$1", [email])).rowCount, 0);
      assert.equal(tokens.has(email), false);
      const registration = await post("/admin-api/workshop-registration", { ...signup, legal });
      assert.equal(registration.status, 202); assert.ok(tokens.has(email));
      const token = tokens.get(email)!;
      const pending = (await root.query("SELECT tenant_id,status,email_verified_at FROM platform_admin.workshops WHERE responsible_email=$1", [email])).rows[0];
      offices.push(pending.tenant_id); assert.equal(pending.status, "pending_verification"); assert.equal(pending.email_verified_at, null);
      const record = await root.query(`SELECT a.id, a.created_at, a.technical_context, a.actor_email,
          b.subject_tenant_id AS registration_tenant, b.actor_email AS requester
        FROM platform_admin.audit_events a
        JOIN platform_admin.audit_events b ON b.id=a.technical_context->>'registration_event_id'
        WHERE a.subject_tenant_id=$1 AND a.action='workshop.self_service.legal_acknowledged'
          AND b.action='workshop.self_service.registered'`, [pending.tenant_id]);
      assert.equal(record.rowCount, 1);
      const receipt = record.rows[0];
      assert.equal(receipt.registration_tenant, pending.tenant_id);
      assert.equal(receipt.requester, email);
      assert.equal(receipt.actor_email, "");
      assert.ok(receipt.created_at instanceof Date);
      for (const [key, value] of Object.entries(legal)) assert.equal(receipt.technical_context[key], value);
      const checksum = (document: unknown) => createHash("sha256").update(JSON.stringify(document)).digest("hex");
      assert.equal(receipt.technical_context.terms_sha256, checksum(workshopLegalDocuments.termos));
      assert.equal(receipt.technical_context.privacy_sha256, checksum(workshopLegalDocuments.privacidade));
      if (i === 0) {
        assert.equal((await post("/admin-api/workshop-registration", { ...signup, legal })).status, 202);
        assert.equal(tokens.get(email), token);
        assert.equal((await root.query("SELECT 1 FROM platform_admin.audit_events WHERE subject_tenant_id=$1 AND action='workshop.self_service.legal_acknowledged'", [pending.tenant_id])).rowCount, 1);
        await assert.rejects(pool.query("UPDATE platform_admin.audit_events SET result='blocked' WHERE id=$1", [receipt.id]));
      }
      await assert.rejects(billing.summary(pending.tenant_id), /não está autorizada/);
      const preview = await post("/admin-api/workshop-activation/validate", { token }); assert.equal(preview.status, 200);
      assert.equal(JSON.stringify(await preview.json()).includes(email), false);
      const activation = await post("/admin-api/workshop-activation/complete", { token, password: randomBytes(24).toString("base64url") });
      assert.equal(activation.status, 200); assert.ok(activation.headers.get("set-cookie")?.includes("HttpOnly"));
      const cookie = activation.headers.get("set-cookie")!.split(";")[0];
      assert.equal((await post("/admin-api/workshop-activation/complete", { token, password: "Fictitious-Replay-Only" })).status, 400);
      const owner = (await root.query("SELECT user_id FROM horse_power.memberships WHERE tenant_id=$1", [pending.tenant_id])).rows[0].user_id;
      assert.equal((await billing.summary(pending.tenant_id)).can_subscribe_during_trial, true);
      await assert.rejects(commercial.summary(pending.tenant_id), /não está autorizada/);
      const priceId = randomUUID(), amount = [9900, 19900, 29900][i];
      await root.query("INSERT INTO platform_admin.stripe_prices(id,plan_code,amount_cents,active,reason,created_by) VALUES($1,$2,$3,false,'Isolated test fixture',$4)", [priceId, plan, amount, actor]);
      // Existing offers stay unchanged. This private synthetic offer is enabled only while selecting it.
      const old = (await root.query("SELECT id FROM platform_admin.stripe_prices WHERE plan_code=$1 AND active", [plan])).rows;
      await root.query("UPDATE platform_admin.stripe_prices SET active=false WHERE plan_code=$1 AND active", [plan]);
      await root.query("UPDATE platform_admin.stripe_prices SET active=true WHERE id=$1", [priceId]);
      let checkout;
      try { checkout = await billing.checkout(pending.tenant_id, email, { price_id: priceId, method: "pix" }); }
      finally {
        await root.query("UPDATE platform_admin.stripe_prices SET active=false WHERE id=$1", [priceId]);
        for (const row of old) await root.query("UPDATE platform_admin.stripe_prices SET active=true WHERE id=$1", [row.id]);
      }
      assert.match(checkout.url, /^https:\/\/checkout.stripe.com\//);
      const cs = [...resources.values()].find(v => v.url === checkout.url);
      assert.equal((await billing.summary(pending.tenant_id)).payments.length, 0);
      const pi = "pi_" + cs.id.replaceAll("_", "");
      Object.assign(cs, { status: "complete", payment_status: "paid", payment_intent: pi });
      resources.set(`/payment_intents/${pi}?expand[]=latest_charge`, { id: pi, livemode: false, customer: cs.customer, status: "succeeded", amount_received: amount, currency: "brl", latest_charge: { amount_refunded: 0, disputed: false } });
      await billing.syncSession(cs.id); await billing.syncSession(cs.id);
      const paid = await billing.summary(pending.tenant_id);
      assert.equal(paid.payments.length, 1); assert.equal(paid.payments[0].status, "paid"); assert.equal(paid.account.plan_code, plan);
      assert.equal((await root.query("SELECT horse_power.local_tenant_access_state($1) s", [pending.tenant_id])).rows[0].s, "active");
      const entitlements = (await root.query("SELECT platform_admin.effective_workshop_entitlements($1) v", [pending.tenant_id])).rows[0].v;
      assert.equal(entitlements.effective_plan_code, plan); assert.equal(entitlements.trial_active, false);
      const limit = Number(entitlements.max_users); assert.ok(limit >= 2 && limit <= 10);
      const settings = { "app.tenant_id": pending.tenant_id, "app.user_id": owner };
      let invite = "";
      for (let slot = 1; slot < limit; slot++) {
        await db.withRequestContext!(settings, async () => {
          const ctx: Context = { tenantId: pending.tenant_id, userId: owner, role: "owner", modules: await db.getTenantModuleAccess?.(pending.tenant_id) || { ...defaultWorkshopModules } };
          ctx.access = await readUserAccess(db, ctx);
          await createUserInvite(db, ctx, { email: `${plan}-${suffix}-${slot}@testes.osdrive.com.br`, profile: "mechanic", order_scope: "assigned" }, "", async v => { invite = v.token; });
        });
        await acceptEmployeeInvite(db, invite, "", { name: "Mecânico Fictício", password: randomBytes(24).toString("base64url") });
        const user = (await root.query("SELECT id FROM horse_power.users WHERE email=$1", [`${plan}-${suffix}-${slot}@testes.osdrive.com.br`])).rows[0].id;
        await db.withRequestContext!({ "app.tenant_id": pending.tenant_id, "app.user_id": user }, async () => {
          const access = await readUserAccess(db, { tenantId: pending.tenant_id, userId: user, role: "operator", modules: await db.getTenantModuleAccess?.(pending.tenant_id) || { ...defaultWorkshopModules } });
          assert.equal(access.profile, "mechanic"); assert.equal(access.orderScope, "assigned");
          for (const permission of ["users.manage","orders.prices","personal.email","personal.contact","finance.view"] as const) assert.equal(access.permissions[permission], false);
        });
      }
      await db.withRequestContext!(settings, async () => {
        const ctx: Context = { tenantId: pending.tenant_id, userId: owner, role: "owner", modules: await db.getTenantModuleAccess?.(pending.tenant_id) || { ...defaultWorkshopModules } };
        const cap = await userCapacity(db, ctx); assert.equal(cap.active, limit); assert.equal(cap.available, 0);
        await assert.rejects(createUserInvite(db, ctx, { email: `excess-${suffix}@testes.osdrive.com.br`, profile: "mechanic" }, "", async () => {}));
      });
      if (offices.length > 1) {
        assert.equal((await post('/api/tenant', { tenant_id: offices[0] }, cookie)).status, 403);
        const identity: Response = await fetch(`http://127.0.0.1:${address.port}/api/session`, { headers: { Cookie: cookie } });
        assert.equal(identity.status, 200); assert.equal((await identity.json()).tenant.id, pending.tenant_id);
      }
      previousOperationalOrder = await operationalJourney(`http://127.0.0.1:${address.port}`, cookie, plan, previousOperationalOrder);
      const financialCall: FinancialCall = async (method,path,body) => {
        const r=await fetch(`http://127.0.0.1:${address.port}/api`+path,{method,headers:{Cookie:cookie,Origin:'http://127.0.0.1:5173','Content-Type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
        return {status:r.status,ok:r.ok,body:await r.json()};
      };
      const financeAPI=async(method:string,path:string,body?:any)=>{const r=await financialCall(method,path,body);assert.ok(r.ok,`${method} ${path}: ${r.status}`);return r.body;};
      const current=await financeAPI('GET','/workspace'),operational=current.orders.find((o:any)=>o.id===previousOperationalOrder);
      const financialState:any={},financialDay=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Sao_Paulo',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
      let product:string|undefined,machine:string|undefined;
      if(plan!=='basic'){
        product=(await financeAPI('POST','/catalog',{kind:'product',name:'Peça Fictícia Financeira',sku:'FIN-'+suffix,category:'',cost:1000,price:10001,stock:0,minimum_stock:0})).id;
        await financeAPI('POST',`/stock/${product}`,{quantity:20,reason:'Entrada fictícia para testes financeiros',request_id:randomUUID()});
        machine=(await financeAPI('POST','/card-machines',{name:'Máquina Fictícia Financeira',operator:'Operadora Fictícia',active:true,is_default:true,max_installments:3,rates:[{method:'Cartão de débito',installments:1,fee_bps:150},{method:'Cartão de crédito',installments:1,fee_bps:250},{method:'Cartão de crédito',installments:3,fee_bps:350}]})).id;
      }
      const financialResults=await financialJourney(financialCall,{plan,marker:'FIN-CI-'+suffix,day:financialDay,nextBankingDay:nextBankingDay(financialDay),customer:operational.customer_id,vehicle:operational.vehicle_id,product,service:operational.items.find((v:any)=>v.kind==='service').service_snapshot?JSON.parse(operational.items.find((v:any)=>v.kind==='service').service_snapshot).workshop_service_id:'',machine,account:async(key)=>{
        const opening=new Date(financialDay+'T12:00:00Z');opening.setUTCDate(opening.getUTCDate()-7);
        return (await financeAPI('POST','/cash-accounts',{name:'Fictício '+key+' '+suffix,kind:'bank',opening_balance:0,opening_on:opening.toISOString().slice(0,10),active:1,request_id:randomUUID()})).id;
      }},financialState,()=>{});
      assert.equal(financialResults.length,plan==='basic'?2:13);
    }
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve())); await db.close(); await pool.end();
    for (const p of previousPlans) await root.query("UPDATE platform_admin.plan_defaults SET configured=$2,max_users=$3 WHERE plan_code=$1",[p.plan_code,p.configured,p.max_users]);
    await root.end();
    for (const [key, value] of [["SELF_SERVICE_TEST_ENABLED", previous.enabled], ["SELF_SERVICE_TEST_EMAILS", previous.emails]]) if (value === undefined) delete process.env[key!]; else process.env[key!] = value;
  }
});
