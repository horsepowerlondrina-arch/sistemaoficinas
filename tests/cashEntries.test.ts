import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createDatabase } from "../server/db/database";
import { registerCashMovement } from "../server/services/cashEntries";
import { savePayable, payExpense } from "../server/services/expenses";
import { cashControl, cashToday } from "../server/services/cashControl";
import { transitionOrder } from "../server/services/workshop";
import { createApp } from "../server/app";
import { digest } from "../server/auth/session";
import { permissionForRequest } from "../server/auth/userAuthorization";
const ctx = {
  tenantId: "a",
  userId: "u",
  role: "owner",
  modules: { finance: true },
};
function fixture() {
  const db = createDatabase(":memory:");
  db.exec(`
 INSERT INTO tenants(id,name) VALUES('a','A'),('b','B');
 INSERT INTO users VALUES('u','Fictício','fictional@example.test','disabled'); INSERT INTO memberships VALUES('u','a','owner');
 INSERT INTO customers(id,tenant_id,name) VALUES('c','a','Fictício');
 INSERT INTO vehicles(id,tenant_id,customer_id,plate,brand,model,year) VALUES('v','a','c','ABC1D23','Marca','Modelo',2026);
 INSERT INTO orders(id,tenant_id,number,kind,status,customer_id,vehicle_id,entered_on,due_on,km,total) VALUES('o','a',1001,'order','open','c','v','2026-01-01','2026-01-01',0,10000);
 INSERT INTO cash_accounts(id,tenant_id,name,kind,opening_balance,opening_on) VALUES('account','a','Fictício','bank',0,'2020-01-01'),('other','b','Outra oficina','cash',0,'2020-01-01');`);
  return db;
}
const input = (extra: Record<string, unknown> = {}) => ({
  direction: "in",
  request_id: randomUUID(),
  account_id: "account",
  day: cashToday(),
  amount: 10001,
  method: "Pix",
  category: "Receita avulsa",
  description: "Lançamento fictício",
  supplier: "",
  notes: "",
  order_id: null,
  payable_id: null,
  ...extra,
});
const expense = (extra: Record<string, unknown> = {}) => ({
  request_id: randomUUID(),
  description: "Fornecedor fictício",
  supplier: "Fictício",
  category: "Serviços de terceiros",
  amount: 3333,
  due_on: cashToday(),
  notes: "",
  order_id: "o",
  ...extra,
});
test("entrada sem OS: centavos, aporte identificado, auditoria e repetição concorrente", async () => {
  const db = fixture();
  try {
    const v = input({ category: "Aporte de sócio" });
    await Promise.all([
      registerCashMovement(db, ctx, v),
      registerCashMovement(db, ctx, v),
    ]);
    const c = await cashControl(db, ctx);
    assert.equal(c.accounts[0].balance, 10001);
    assert.equal(c.movements.length, 1);
    assert.equal(c.movements[0].category, "Aporte de sócio");
    assert.equal(db.prepare("SELECT count(*) n FROM cash_entries").get()!.n, 0);
    assert.equal(db.prepare("SELECT count(*) n FROM payables").get()!.n, 0);
    const a = db
      .prepare(
        "SELECT metadata FROM audit_events WHERE action='cash.manual_entry'",
      )
      .get()!;
    assert.equal(JSON.parse(String(a.metadata)).amount, 10001);
    await assert.rejects(
      registerCashMovement(db, ctx, { ...v, amount: 10002 }),
      /outra entrada/,
    );
  } finally {
    db.close();
  }
});
test("nova saída cria uma única conta paga e um único movimento, preservando o vínculo da OS", async () => {
  const db = fixture();
  try {
    const v = input({
      direction: "out",
      category: "Serviços de terceiros",
      order_id: "o",
      amount: 3333,
    });
    await Promise.all([
      registerCashMovement(db, ctx, v),
      registerCashMovement(db, ctx, v),
    ]);
    assert.equal(db.prepare("SELECT count(*) n FROM payables").get()!.n, 1);
    const p = db.prepare("SELECT * FROM payables").get()!;
    assert.equal(p.status, "paid");
    assert.equal(p.order_id, "o");
    assert.equal((await cashControl(db, ctx)).accounts[0].balance, -3333);
    assert.equal(
      db.prepare("SELECT count(*) n FROM cash_movements").get()!.n,
      1,
    );
    await assert.rejects(
      registerCashMovement(db, ctx, { ...v, amount: 3334 }),
      /outra despesa/,
    );
    assert.equal(db.prepare("SELECT status FROM orders").get()!.status, "open");
  } finally {
    db.close();
  }
});
test("pagar conta existente e conta variável pelo Caixa não duplica despesas nem movimentos", async () => {
  const db = fixture();
  try {
    const p = await savePayable(db, ctx, expense({ amount: null }));
    const v = input({
      direction: "out",
      payable_id: p.id,
      amount: 4501,
      category: "Serviços de terceiros",
      order_id: "o",
    });
    await registerCashMovement(db, ctx, v);
    await payExpense(db, ctx, p.id, cashToday(), "Pix", "account");
    assert.equal(db.prepare("SELECT amount FROM payables").get()!.amount, 4501);
    assert.equal(db.prepare("SELECT count(*) n FROM payables").get()!.n, 1);
    assert.equal(
      db.prepare("SELECT count(*) n FROM cash_movements").get()!.n,
      1,
    );
    await assert.rejects(
      payExpense(db, ctx, p.id, cashToday(), "Dinheiro", "account"),
      /já foi paga/,
    );
  } finally {
    db.close();
  }
});
test("terceiros antes ou depois da finalização: finalizar não paga nem recria a conta, pagar não altera custos da OS", async () => {
  const db = fixture();
  try {
    const p = await savePayable(db, ctx, expense());
    db.exec(
      "INSERT INTO catalog(id,tenant_id,kind,name,sku,cost,price) VALUES('svc','a','service','Serviço fictício','SVC',3333,10000);INSERT INTO order_items(id,tenant_id,order_id,catalog_id,kind,name,quantity,price,cost) VALUES('item','a','o','svc','service','Serviço fictício',1,10000,3333)",
    );
    const before = db.prepare("SELECT * FROM orders WHERE id='o'").get()!;
    await transitionOrder(db, ctx, "o", "completed");
    assert.equal(
      db.prepare("SELECT status FROM payables").get()!.status,
      "open",
    );
    assert.equal(
      db.prepare("SELECT count(*) n FROM cash_movements").get()!.n,
      0,
    );
    await payExpense(db, ctx, p.id, cashToday(), "Pix", "account");
    assert.equal(
      db.prepare("SELECT total FROM orders").get()!.total,
      before.total,
    );
    assert.equal(db.prepare("SELECT count(*) n FROM payables").get()!.n, 1);
  } finally {
    db.close();
  }
});
test("dados inválidos, permissão, oficina e falha no pagamento revertem toda a operação", async () => {
  const db = fixture();
  try {
    for (const patch of [
      { amount: 1.1 },
      { amount: 0 },
      { amount: 100000001 },
      { day: "2026-02-30" },
      { day: "2099-01-01" },
      { category: "Inválida" },
      { order_id: "o" },
    ])
      await assert.rejects(registerCashMovement(db, ctx, input(patch)));
    await assert.rejects(
      registerCashMovement(db, { ...ctx, role: "operator" }, input()),
      /permissão/i,
    );
    await assert.rejects(
      registerCashMovement(
        db,
        { ...ctx, modules: { finance: false } },
        input(),
      ),
      /indisponível/i,
    );
    await assert.rejects(
      registerCashMovement(db, ctx, input({ account_id: "other" })),
      /oficina/i,
    );
    await assert.rejects(
      savePayable(db, { ...ctx, tenantId: "b" }, expense()),
      /oficina|acesso/i,
    );
    await assert.rejects(
      registerCashMovement(
        db,
        ctx,
        input({
          direction: "out",
          category: "Outras despesas",
          account_id: "other",
        }),
      ),
      /oficina/i,
    );
    assert.equal(db.prepare("SELECT count(*) n FROM payables").get()!.n, 0);
    assert.equal(
      db.prepare("SELECT count(*) n FROM cash_movements").get()!.n,
      0,
    );
    assert.throws(
      () =>
        db
          .prepare(
            "INSERT INTO payables(id,tenant_id,description,category,amount,due_on,order_id) VALUES('bad','b','bad','bad',100,'2026-01-01','o')",
          )
          .run(),
      /oficina/,
    );
  } finally {
    db.close();
  }
});
test("HTTP exige autenticação e mapeia entradas e saídas às permissões existentes", async (t) => {
  const db = fixture();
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
  const call = (token: string, v: unknown) =>
    fetch(
      `http://127.0.0.1:${(server.address() as any).port}/api/cash-movements`,
      {
        method: "POST",
        headers: {
          Cookie: "hp_session=" + token,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(v),
      },
    );
  assert.equal((await call("none", input())).status, 401);
  const v = input();
  assert.equal((await call("owner", v)).status, 201);
  assert.equal((await call("owner", v)).status, 201);
  assert.equal(
    permissionForRequest("/cash-movements", "POST", { direction: "in" }),
    "finance.receive",
  );
  assert.equal(
    permissionForRequest("/cash-movements", "POST", { direction: "out" }),
    "finance.expenses",
  );
});
