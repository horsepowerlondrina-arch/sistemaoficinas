import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { adminClient } from "../scripts/local-admin.js";
import { createLocalDatabase } from "../server/db/local.js";
import { acceptWhatsAppInbound } from "../server/services/whatsappInbound.js";

test("PostgreSQL: WhatsApp matches existing customer, isolates tenants, deduplicates concurrent retries and rolls back", async () => {
  const owner = adminClient(); await owner.connect();
  const db = await createLocalDatabase();
  const tenant = randomUUID(), other = randomUUID(), customer = randomUUID(), otherCustomer = randomUUID();
  const phoneNumberId = String(Date.now()), accountId = "100";
  const event = (id: string, number = phoneNumberId, account = accountId) => ({object:"whatsapp_business_account", entry:[{id:account,
    changes:[{field:"messages",value:{messaging_product:"whatsapp",metadata:{phone_number_id:number},
      messages:[{id,from:"5511999999999",timestamp:"1760000000",type:"text",text:{body:"Mensagem fictícia"}}]}}]}]});
  try {
    await owner.query("INSERT INTO horse_power.tenants(id,name) VALUES($1,'WhatsApp A fictícia'),($2,'WhatsApp B fictícia')", [tenant, other]);
    await owner.query("INSERT INTO horse_power.customers(id,tenant_id,name,phone) VALUES($1,$2,'Contato A fictício','(11) 99999-9999'),($3,$4,'Contato B fictício','5511999999999')", [customer,tenant,otherCustomer,other]);
    await owner.query("INSERT INTO horse_power.whatsapp_channels(tenant_id,phone_number_id,account_id) VALUES($1,$2,$3)",[tenant,phoneNumberId,accountId]);
    const accept = acceptWhatsAppInbound(db,{tenantId:tenant,phoneNumberId,accountId});
    await Promise.all([accept(event("wamid.fixture")),accept(event("wamid.fixture"))]);
    await accept(event("wamid.other-number","999"));
    await accept(event("wamid.other-account",phoneNumberId,"999"));
    await db.withRequestContext!({"app.tenant_id":tenant},async()=>{
      const rows = await db.prepare("SELECT * FROM horse_power.whatsapp_inbound_texts").all();
      assert.equal(rows.length,1); assert.equal(rows[0].tenant_id,tenant);
      const conv = await db.prepare("SELECT * FROM horse_power.whatsapp_conversations").get();
      assert.equal(conv?.customer_id,customer);
    });
    await db.withRequestContext!({"app.tenant_id":other},async()=>{
      assert.equal((await db.prepare("SELECT * FROM horse_power.whatsapp_inbound_texts").all()).length,0);
      assert.equal((await db.prepare("SELECT * FROM horse_power.whatsapp_conversations").all()).length,0);
      await assert.rejects(db.prepare("INSERT INTO horse_power.whatsapp_conversations(tenant_id,phone_number_id,contact_phone) VALUES(?,?,?)").run(tenant,phoneNumberId,"5511888888888"),/row-level security/);
    });
    const bad = event("wamid.rollback");
    bad.entry[0].changes[0].value.messages.push({...bad.entry[0].changes[0].value.messages[0],id:"wamid.invalid",text:{body:"invalid\u0000postgres-text"}});
    await assert.rejects(accept(bad));
    assert.equal((await owner.query("SELECT count(*)::int AS n FROM horse_power.whatsapp_inbound_texts WHERE tenant_id=$1",[tenant])).rows[0].n,1);
    await owner.query("DELETE FROM horse_power.whatsapp_channels WHERE tenant_id=$1",[tenant]);
    await assert.rejects(accept(event("wamid.unlinked")),/não cadastrado/);
  } finally {
    await owner.query("DELETE FROM horse_power.whatsapp_channels WHERE tenant_id=ANY($1::text[])",[[tenant,other]]);
    await owner.query("DELETE FROM horse_power.customers WHERE tenant_id=ANY($1::text[])",[[tenant,other]]);
    await owner.query("DELETE FROM horse_power.tenants WHERE id=ANY($1::text[])",[[tenant,other]]);
    await db.close(); await owner.end();
  }
});
