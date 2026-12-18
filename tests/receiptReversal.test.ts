import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createDatabase } from "../server/db/database";
import { saveOrder, transitionOrder } from "../server/services/workshop";
import {
  configurePlan,
  settleInstallment,
  settleCredit,
} from "../server/services/payments";
import {
  reverseReceipt,
  receiptReversalHistory,
} from "../server/services/receiptReversal";
import { cashToday, cashControl } from "../server/services/cashControl";
import { createApp } from "../server/app";
import { digest } from "../server/auth/session";
import { permissionForRequest } from "../server/auth/userAuthorization";
const ctx = {
  userId: "u",
  tenantId: "a",
  role: "owner",
  modules: { finance: true },
};
function fixture() {
  const db = createDatabase(":memory:");
  db.exec(
    "INSERT INTO tenants(id,name) VALUES('a','A'),('b','B'); INSERT INTO users VALUES('u','Fictício','owner@example.test','disabled');INSERT INTO memberships VALUES('u','a','owner');INSERT INTO customers(id,tenant_id,name) VALUES('c','a','Fictício');INSERT INTO vehicles(id,tenant_id,customer_id,plate,brand,model,year) VALUES('v','a','c','ABC1D23','Marca','Modelo',2020);INSERT INTO catalog(id,tenant_id,kind,name,sku,cost,price,stock) VALUES('p','a','product','Peça fictícia','P',5000,10001,5);INSERT INTO cash_accounts(id,tenant_id,name,kind,opening_balance,opening_on) VALUES('account','a','Fictício','bank',0,'2020-01-01');INSERT INTO card_machines(id,tenant_id,name,name_key,operator,is_default,max_installments) VALUES('card','a','Fictício','fictício','Fictício',1,12);INSERT INTO card_machine_rates VALUES('a','card','Cartão de crédito',3,350)",
  );
  return db;
}
async function order(db: ReturnType<typeof fixture>) {
  const oid = await saveOrder(db, ctx, {
    status: "open",
    entered_on: "2026-01-01",
    due_on: "2026-01-02",
    km: 0,
    customer_id: "c",
    vehicle_id: "v",
    problem: "",
    notes: "",
    discount: 0,
    items: [{ catalog_id: "p", quantity: 1, price: 10001 }],
  });
  await transitionOrder(db, ctx, oid, "completed");
  return {
    oid,
    rid: String(
      db.prepare("SELECT id FROM receivables WHERE order_id=?").get(oid)!.id,
    ),
  };
}
const plan = {
  method: "Boleto",
  installments: 3,
  card_fee_bps: 0,
  interest_bps: 333,
  first_due_on: "2026-01-01",
};
test("estorno parcial preserva snapshot, compensa caixa e libera plano/reabertura sem duplicar", async () => {
  const db = fixture();
  try {
    const { oid, rid } = await order(db);
    await configurePlan(db, ctx, rid, plan);
    const part = db
      .prepare(
        "SELECT * FROM payment_installments WHERE receivable_id=? ORDER BY sequence",
      )
      .get(rid)!;
    await settleInstallment(db, ctx, String(part.id), "account");
    await assert.rejects(configurePlan(db, ctx, rid, plan), /recebimento/);
    await assert.rejects(
      transitionOrder(db, ctx, oid, "open"),
      /Estorne os recebimentos/,
    );
    const original = db.prepare("SELECT * FROM cash_movements").get()!;
    const req = randomUUID();
    await reverseReceipt(db, ctx, rid, "Forma informada incorretamente", req);
    await reverseReceipt(db, ctx, rid, "Forma informada incorretamente", req);
    assert.deepEqual(
      db.prepare("SELECT * FROM cash_movements WHERE id=?").get(original.id),
      original,
    );
    assert.equal(
      db.prepare("SELECT sum(amount) n FROM cash_movements").get()!.n,
      0,
    );
    assert.equal(
      db.prepare("SELECT count(*) n FROM cash_movements").get()!.n,
      2,
    );
    assert.equal(db.prepare("SELECT count(*) n FROM cash_entries").get()!.n, 0);
    assert.equal(
      db.prepare("SELECT count(*) n FROM payment_installments").get()!.n,
      0,
    );
    const record = db
        .prepare(
          "SELECT * FROM audit_events WHERE action='payment.receipt_reversed'",
        )
        .get()!,
      snapshot = JSON.parse(String(record.metadata));
    assert.equal(snapshot.installments.length, 3);
    assert.equal(snapshot.cash_entries[0].installment_id, part.id);
    assert.equal(snapshot.gross, part.gross);
    assert.equal(snapshot.reason, "Forma informada incorretamente");
    assert.equal(
      (await receiptReversalHistory(db, ctx, oid))[0].gross,
      part.gross,
    );
    await configurePlan(db, ctx, rid, {
      ...plan,
      method: "Pix",
      installments: 1,
      interest_bps: 0,
    });
    await transitionOrder(db, ctx, oid, "open");
    assert.equal(db.prepare("SELECT stock FROM catalog").get()!.stock, 5);
    await transitionOrder(db, ctx, oid, "completed");
    assert.equal((await receiptReversalHistory(db, ctx, oid)).length, 1);
  } finally {
    db.close();
  }
});
test("misto/cartão agregado: estorna taxas e liquidação futura sem saída antecipada", async () => {
  const db = fixture();
  try {
    const { oid, rid } = await order(db);
    await configurePlan(db, ctx, rid, {
      payments: [
        {
          ...plan,
          method: "Pix",
          amount: 4001,
          installments: 1,
          interest_bps: 0,
        },
        {
          ...plan,
          method: "Cartão de crédito",
          machine_id: "card",
          amount: 6000,
          installments: 3,
          card_fee_bps: 350,
          interest_bps: 1000,
          sale_on: cashToday(),
          pass_card_fee: true,
        },
      ],
    });
    const pix = db
      .prepare(
        "SELECT id FROM payment_installments WHERE receivable_id=? AND method='Pix'",
      )
      .get(rid)!;
    await settleInstallment(db, ctx, String(pix.id), "account");
    await settleCredit(db, ctx, rid, "account");
    const before = await cashControl(db, ctx);
    assert.equal(before.accounts[0].balance, 4001);
    assert.ok(before.accounts[0].pending_receipts > 0);
    const paid = db.prepare("SELECT * FROM cash_entries").all();
    await reverseReceipt(
      db,
      ctx,
      rid,
      "Recebimento misto lançado incorretamente",
      randomUUID(),
    );
    const after = await cashControl(db, ctx);
    assert.equal(after.accounts[0].balance, 0);
    assert.equal(after.accounts[0].pending_receipts, 0);
    assert.equal(
      db.prepare("SELECT sum(fee_amount) n FROM cash_movements").get()!.n,
      0,
    );
    const snap = JSON.parse(String(
      db
        .prepare(
          "SELECT metadata FROM audit_events WHERE action='payment.receipt_reversed'",
        )
        .get()!.metadata),
    );
    assert.equal(snap.cash_entries.length, 2);
    assert.equal(snap.installments.length, 4);
    assert.equal(
      snap.gross,
      paid.reduce((s, p) => s + Number(p.gross_amount), 0),
    );
    assert.equal(
      snap.fee,
      paid.reduce((s, p) => s + Number(p.fee_amount), 0),
    );
    assert.equal((await receiptReversalHistory(db, ctx, oid)).length, 1);
  } finally {
    db.close();
  }
});
test("permissões, oficina, motivo e auditoria indisponível impedem estorno e preservam tudo", async () => {
  const db = fixture();
  try {
    const { oid, rid } = await order(db);
    await configurePlan(db, ctx, rid, plan);
    const part = db
      .prepare("SELECT id FROM payment_installments ORDER BY sequence")
      .get()!;
    await settleInstallment(db, ctx, String(part.id), "account");
    const snapshot = () =>
      JSON.stringify([
        db.prepare("SELECT * FROM cash_entries").all(),
        db.prepare("SELECT * FROM payment_installments").all(),
        db.prepare("SELECT * FROM cash_movements").all(),
      ]);
    const before = snapshot();
    await assert.rejects(
      reverseReceipt(
        db,
        { ...ctx, role: "operator" },
        rid,
        "Correção fictícia",
        randomUUID(),
      ),
      /permissão/i,
    );
    await assert.rejects(
      reverseReceipt(
        db,
        { ...ctx, tenantId: "b" },
        rid,
        "Correção fictícia",
        randomUUID(),
      ),
      /oficina/,
    );
    await assert.rejects(
      reverseReceipt(
        db,
        { ...ctx, modules: { finance: false } },
        rid,
        "Correção fictícia",
        randomUUID(),
      ),
      /indisponível/,
    );
    await assert.rejects(
      reverseReceipt(db, ctx, rid, "curto", randomUUID()),
      /motivo/,
    );
    await assert.rejects(
      receiptReversalHistory(db, { ...ctx, tenantId: "b" }, oid),
      /oficina/,
    );
    db.exec("ALTER TABLE audit_events DROP COLUMN metadata");
    await assert.rejects(
      reverseReceipt(
        db,
        ctx,
        rid,
        "Correção fictícia de pagamento",
        randomUUID(),
      ),
      /auditoria detalhada/,
    );
    assert.equal(snapshot(), before);
  } finally {
    db.close();
  }
});
test("HTTP protege estorno e histórico e não aceita plano pago sem estorno", async (t) => {
  const db = fixture();
  const { oid, rid } = await order(db);
  await configurePlan(db, ctx, rid, plan);
  await settleInstallment(
    db,
    ctx,
    String(db.prepare("SELECT id FROM payment_installments ORDER BY sequence").get()!
      .id),
    "account",
  );
  db.prepare("INSERT INTO sessions VALUES(?,?,?,?)").run(
    digest("owner"),
    "u",
    "a",
    Date.now() + 3600000,
  );
  const server = createApp(db).listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.once("listening", r));
  t.after(() => {
    server.close();
    db.close();
  });
  const call = (path: string, body?: unknown, token = "owner") =>
    fetch(`http://127.0.0.1:${(server.address() as any).port}/api${path}`, {
      method: body ? "POST" : "GET",
      headers: {
        Cookie: "hp_session=" + token,
        "Content-Type": "application/json",
      },
      body: body ? JSON.stringify(body) : undefined,
    });
  assert.equal(
    (
      await call(
        `/receivables/${rid}/reverse`,
        { reason: "Correção de recebimento", request_id: randomUUID() },
        "none",
      )
    ).status,
    401,
  );
  const req = {
    reason: "Correção de recebimento fictício",
    request_id: randomUUID(),
  };
  assert.equal((await call(`/receivables/${rid}/reverse`, req)).status, 200);
  assert.equal((await call(`/receivables/${rid}/reverse`, req)).status, 200);
  assert.equal(
    (await (await call(`/orders/${oid}/receipt-reversals`)).json()).history
      .length,
    1,
  );
  assert.equal(
    permissionForRequest(`/receivables/${rid}/reverse`, "POST"),
    "finance.reverse",
  );
  assert.equal(
    permissionForRequest(`/orders/${oid}/receipt-reversals`, "GET"),
    "finance.reverse",
  );
});

test("requisições concorrentes estornam uma única vez e inconsistência de centavos bloqueia", async () => {
  const db = fixture();
  try {
    const { rid } = await order(db);
    await configurePlan(db, ctx, rid, plan);
    await settleInstallment(
      db,
      ctx,
      String(db.prepare("SELECT id FROM payment_installments ORDER BY sequence").get()!
        .id),
      "account",
    );
    db.exec("UPDATE cash_entries SET amount=amount-1");
    await assert.rejects(
      reverseReceipt(
        db,
        ctx,
        rid,
        "Correção fictícia de recebimento",
        randomUUID(),
      ),
      /inconsistentes/,
    );
    assert.equal(
      db.prepare("SELECT count(*) n FROM cash_movements").get()!.n,
      1,
    );
    db.exec("UPDATE cash_entries SET amount=amount+1");
    const results = await Promise.allSettled([
      reverseReceipt(
        db,
        ctx,
        rid,
        "Correção fictícia de recebimento",
        randomUUID(),
      ),
      reverseReceipt(
        db,
        ctx,
        rid,
        "Correção fictícia de recebimento",
        randomUUID(),
      ),
    ]);
    assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
    assert.equal(
      db.prepare("SELECT count(*) n FROM cash_movements").get()!.n,
      2,
    );
  } finally {
    db.close();
  }
});
