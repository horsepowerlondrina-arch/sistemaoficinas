import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createLocalDatabase } from "../server/db/local";
import { registerCashMovement } from "../server/services/cashEntries";
import { cashControl, cashToday } from "../server/services/cashControl";
import { savePayable, payExpense } from "../server/services/expenses";
import { saveOrder, transitionOrder } from "../server/services/workshop";

test("PostgreSQL 17: entradas avulsas, contas únicas, terceiros antes/depois da OS, centavos e RLS", async () => {
  const db = await createLocalDatabase();
  try {
    await db.withRequestContext!(
      { "app.tenant_id": "local-a", "app.user_id": "local-owner-a" },
      async () => {
        const prefix = randomUUID(),
          ctx = {
            tenantId: "local-a",
            userId: "local-owner-a",
            role: "owner",
            modules: { finance: true },
          };
        const customer = prefix + "-c",
          vehicle = prefix + "-v",
          service = prefix + "-s",
          account = prefix + "-a";
        await db
          .prepare(
            "INSERT INTO customers(id,tenant_id,name) VALUES(?,?,'Fictício caixa')",
          )
          .run(customer, ctx.tenantId);
        await db
          .prepare(
            "INSERT INTO vehicles(id,tenant_id,customer_id,plate,brand,model,year) VALUES(?,?,?,?,'Marca','Modelo',2026)",
          )
          .run(vehicle, ctx.tenantId, customer, prefix);
        await db
          .prepare(
            "INSERT INTO catalog(id,tenant_id,kind,name,sku,cost,price) VALUES(?,?,'service','Serviço fictício',?,3333,10001)",
          )
          .run(service, ctx.tenantId, prefix);
        await db
          .prepare(
            "INSERT INTO cash_accounts(id,tenant_id,name,kind,opening_balance,opening_on) VALUES(?,?,'Fictício','bank',0,'2020-01-01')",
          )
          .run(account, ctx.tenantId);
        const oid = await saveOrder(db, ctx, {
          status: "open",
          entered_on: "2026-01-01",
          due_on: "2026-01-01",
          km: 0,
          customer_id: customer,
          vehicle_id: vehicle,
          problem: "",
          notes: "",
          discount: 0,
          items: [{ catalog_id: service, quantity: 1, price: 10001 }],
        });
        const input = {
          direction: "in",
          request_id: randomUUID(),
          account_id: account,
          day: cashToday(),
          amount: 10001,
          method: "Pix",
          category: "Aporte de sócio",
          description: "Aporte fictício",
          supplier: "",
          notes: "",
          order_id: null,
          payable_id: null,
        };
        await registerCashMovement(db, ctx, input);
        await registerCashMovement(db, ctx, input);
        await assert.rejects(
          registerCashMovement(db, { ...ctx, tenantId: "local-b" }, input),
          /oficina|acesso/,
        );
        await assert.rejects(
          registerCashMovement(db, { ...ctx, role: "operator" }, input),
          /permissão/i,
        );
        const outgoing = {
          ...input,
          direction: "out",
          request_id: randomUUID(),
          amount: 3333,
          category: "Serviços de terceiros",
          description: "Terceiro fictício",
          order_id: oid,
        };
        await registerCashMovement(db, ctx, outgoing);
        await registerCashMovement(db, ctx, outgoing);
        assert.equal(
          (await db
            .prepare("SELECT status FROM orders WHERE tenant_id=? AND id=?")
            .get(ctx.tenantId, oid))!.status,
          "open",
        );
        const pending = await savePayable(db, ctx, {
          request_id: randomUUID(),
          description: "Terceiro futuro fictício",
          supplier: "",
          category: "Serviços de terceiros",
          amount: null,
          due_on: cashToday(),
          notes: "",
          order_id: oid,
        });
        await transitionOrder(db, ctx, oid, "completed");
        assert.equal(
          (await db
            .prepare("SELECT status FROM payables WHERE tenant_id=? AND id=?")
            .get(ctx.tenantId, pending.id))!.status,
          "open",
        );
        const pay = {
          ...outgoing,
          request_id: randomUUID(),
          payable_id: pending.id,
          amount: 1001,
        };
        await registerCashMovement(db, ctx, pay);
        await payExpense(db, ctx, pending.id, cashToday(), "Pix", account);
        const movements = await db
          .prepare(
            "SELECT * FROM cash_movements WHERE tenant_id=? AND account_id=?",
          )
          .all(ctx.tenantId, account);
        assert.equal(movements.length, 3);
        assert.equal(
          movements.reduce((n, m) => n + Number(m.amount), 0),
          5667,
        );
        const control = await cashControl(db, ctx);
        assert.equal(
          control.accounts.find((a: any) => a.id === account)!.balance,
          5667,
        );
        assert.equal(
          (await db
            .prepare("SELECT total FROM orders WHERE tenant_id=? AND id=?")
            .get(ctx.tenantId, oid))!.total,
          10001,
        );
        assert.equal(
          (await db
            .prepare(
              "SELECT count(*)::int n FROM payables WHERE tenant_id=? AND order_id=?",
            )
            .get(ctx.tenantId, oid))!.n,
          2,
        );
        assert.equal(
          (await db
            .prepare(
              "SELECT count(*)::int n FROM cash_entries WHERE tenant_id=? AND receivable_id IN (SELECT id FROM receivables WHERE tenant_id=? AND order_id=?)",
            )
            .get(ctx.tenantId, ctx.tenantId, oid))!.n,
          0,
        );
        await assert.rejects(
          savePayable(db, ctx, {
            request_id: randomUUID(),
            description: "Vínculo inválido",
            supplier: "",
            category: "Serviços de terceiros",
            amount: 1,
            due_on: cashToday(),
            notes: "",
            order_id: "missing-other-workshop",
          }),
          /oficina|acesso/,
        );
      },
      () => false,
    );
  } finally {
    await db.close();
  }
});

test("PostgreSQL 17: automatic partner payable follows approval, item removal and tenant scope", async () => {
  const { saveWorkshopService } = await import("../server/services/repairCatalog");
  const { listOrders } = await import("../server/services/workshop");
  const db = await createLocalDatabase();
  try {
    await db.withRequestContext!({ "app.tenant_id": "local-a", "app.user_id": "local-owner-a" }, async () => {
      const ctx = { tenantId: "local-a", userId: "local-owner-a", role: "owner", modules: { finance: true } };
      const partner = randomUUID(), customer = randomUUID(), vehicle = randomUUID();
      await db.prepare("INSERT INTO partners(id,tenant_id,name) VALUES(?,?,'Parceiro fictício')").run(partner, ctx.tenantId);
      await db.prepare("INSERT INTO customers(id,tenant_id,name) VALUES(?,?,'Cliente fictício')").run(customer, ctx.tenantId);
      await db.prepare("INSERT INTO vehicles(id,tenant_id,customer_id,plate,brand,model,year) VALUES(?,?,?,?,'Marca','Modelo',2026)").run(vehicle, ctx.tenantId, customer, randomUUID());
      const service = await saveWorkshopService(db, ctx, { service_type: "private", name: "Retífica fictícia " + randomUUID(), price: 9000, cost: 5000, partner_id: partner });
      const input = { status: "quote", entered_on: "2026-12-01", due_on: "2026-12-21", km: 0, customer_id: customer, vehicle_id: vehicle, problem: "", notes: "", discount: 0 };
      const order = await saveOrder(db, ctx, { ...input, items: [{ workshop_service_id: service, quantity: 2, price: 9000, manual_price: 9000 }] });
      const payables = () => db.prepare("SELECT * FROM payables WHERE tenant_id=? AND order_id=?").all(ctx.tenantId, order);
      assert.equal((await payables()).length, 0);
      await transitionOrder(db, ctx, order, "awaiting_approval");
      assert.equal((await payables()).length, 0);
      await transitionOrder(db, ctx, order, "open", "2026-12-21");
      const initial = (await payables())[0];
      assert.equal(initial.partner_id, partner);
      assert.equal(initial.amount, 10000);
      const saved = (await listOrders(db, ctx.tenantId)).find(row => row.id === order)!.items[0];
      await saveOrder(db, ctx, { ...input, items: [{ ...saved, quantity: 3 }] }, order);
      const updated = (await payables())[0];
      assert.equal(updated.id, initial.id);
      assert.equal(updated.amount, 15000);
      await saveOrder(db, ctx, { ...input, items: [] }, order);
      assert.equal((await payables())[0].status, "cancelled");
      await db.withTenantRead!("local-b", async () => {
        const other = { ...ctx, tenantId: "local-b", userId: "local-owner-b" };
        assert.equal((await db.prepare("SELECT * FROM partners WHERE id=?").all(partner)).length, 0);
        assert.equal((await db.prepare("SELECT * FROM payables WHERE tenant_id=? AND id=?").all(other.tenantId, initial.id)).length, 0);
        await assert.rejects(savePayable(db, other, { ...initial, amount: 1 }, String(initial.id)), /Registro não encontrado nesta oficina/);
        await assert.rejects(saveWorkshopService(db, other, { service_type: "private", name: "Serviço fictício", price: 9000, cost: 5000, partner_id: partner }), /parceiro ativo/);
      });
    }, () => false);
  } finally { await db.close(); }
});
