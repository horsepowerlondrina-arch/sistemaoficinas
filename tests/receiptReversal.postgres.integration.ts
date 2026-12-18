import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createLocalDatabase } from "../server/db/local";
import {
  reverseReceipt,
  receiptReversalHistory,
} from "../server/services/receiptReversal";
import { configurePlan, settleInstallment } from "../server/services/payments";
import { saveOrder, transitionOrder } from "../server/services/workshop";
import { cashControl } from "../server/services/cashControl";

test("PostgreSQL 17: estorno parcial, auditoria durável, caixa, plano, reabertura e RLS", async () => {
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
          product = prefix + "-p",
          account = prefix + "-a";
        await db
          .prepare("INSERT INTO customers(id,tenant_id,name) VALUES(?,?,?)")
          .run(customer, ctx.tenantId, "Fictício estorno");
        await db
          .prepare(
            "INSERT INTO vehicles(id,tenant_id,customer_id,plate,brand,model,year) VALUES(?,?,?,?,?,?,?)",
          )
          .run(
            vehicle,
            ctx.tenantId,
            customer,
            prefix,
            "Marca",
            "Modelo",
            2026,
          );
        await db
          .prepare(
            "INSERT INTO catalog(id,tenant_id,kind,name,sku,cost,price,stock) VALUES(?,?,'product','Peça fictícia',?,100,10001,5)",
          )
          .run(product, ctx.tenantId, prefix);
        await db
          .prepare(
            "INSERT INTO cash_accounts(id,tenant_id,name,kind,opening_balance,opening_on) VALUES(?,?,'Fictício','bank',0,'2020-01-01')",
          )
          .run(account, ctx.tenantId);
        const oid = await saveOrder(db, ctx, {
          status: "open",
          entered_on: "2026-01-01",
          due_on: "2026-01-02",
          km: 0,
          customer_id: customer,
          vehicle_id: vehicle,
          notes: "",
          problem: "",
          discount: 0,
          items: [{ catalog_id: product, quantity: 1, price: 10001 }],
        });
        await transitionOrder(db, ctx, oid, "completed");
        const r = await db
          .prepare(
            "SELECT id FROM receivables WHERE tenant_id=? AND order_id=?",
          )
          .get(ctx.tenantId, oid);
        const plan = {
          method: "Boleto",
          installments: 3,
          card_fee_bps: 0,
          interest_bps: 333,
          first_due_on: "2026-01-01",
        };
        await configurePlan(db, ctx, r!.id, plan);
        const part = await db
          .prepare(
            "SELECT id FROM payment_installments WHERE tenant_id=? AND receivable_id=? ORDER BY sequence",
          )
          .get(ctx.tenantId, r!.id);
        await settleInstallment(db, ctx, part!.id, account);
        await assert.rejects(
          reverseReceipt(
            db,
            { ...ctx, tenantId: "local-b" },
            r!.id,
            "Correção fictícia entre oficinas",
            randomUUID(),
          ),
          /oficina/,
        );
        await assert.rejects(
          reverseReceipt(
            db,
            { ...ctx, role: "operator" },
            r!.id,
            "Correção fictícia sem permissão",
            randomUUID(),
          ),
          /permissão/i,
        );
        const original = await db
          .prepare(
            "SELECT * FROM cash_movements WHERE tenant_id=? AND account_id=?",
          )
          .get(ctx.tenantId, account);
        const request = randomUUID();
        await reverseReceipt(
          db,
          ctx,
          r!.id,
          "Corrigir a forma de recebimento",
          request,
        );
        await reverseReceipt(
          db,
          ctx,
          r!.id,
          "Corrigir a forma de recebimento",
          request,
        );
        assert.deepEqual(
          await db
            .prepare("SELECT * FROM cash_movements WHERE tenant_id=? AND id=?")
            .get(ctx.tenantId, original!.id),
          original,
        );
        assert.equal(
          (await cashControl(db, ctx)).accounts.find((a: any) => a.id === account)!
            .balance,
          0,
        );
        assert.equal(
          (await db
            .prepare(
              "SELECT count(*)::int n FROM cash_movements WHERE tenant_id=? AND account_id=? AND origin='adjustment'",
            )
            .get(ctx.tenantId, account))!.n,
          1,
        );
        const history = await receiptReversalHistory(db, ctx, oid);
        assert.equal(history.length, 1);
        const event = await db
          .prepare(
            "SELECT metadata FROM audit_events WHERE tenant_id=? AND entity_id=? AND action='payment.receipt_reversed'",
          )
          .get(ctx.tenantId, oid);
        const m =
          typeof event!.metadata === "string"
            ? JSON.parse(event!.metadata)
            : event!.metadata;
        assert.equal(m.installments.length, 3);
        assert.equal(m.cash_entries.length, 1);
        await configurePlan(db, ctx, r!.id, {
          ...plan,
          method: "Pix",
          installments: 1,
          interest_bps: 0,
        });
        await transitionOrder(db, ctx, oid, "open");
        assert.equal(
          (await db
            .prepare("SELECT stock FROM catalog WHERE tenant_id=? AND id=?")
            .get(ctx.tenantId, product))!.stock,
          5,
        );
        assert.equal((await receiptReversalHistory(db, ctx, oid)).length, 1);
      },
      () => false,
    );
  } finally {
    await db.close();
  }
});
