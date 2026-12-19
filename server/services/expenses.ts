import { type DB, transaction } from "../db/transactions.js";
import { type Context } from "../auth/session.js";
import { audit, id, scoped } from "./workshop.js";
import { requireAdmin } from "./payments.js";
import { cashAccount, recordCash, cashToday } from "./cashControl.js";
import { requirePermission, assertOrderVisible } from "./userAccess.js";
export async function savePayable(db: DB, ctx: Context, v: Record<string, any>, record?: string) {
  requirePermission(ctx, "finance.expenses");
  if (ctx.modules?.finance === false) throw Object.assign(new Error("Financeiro indisponível nesta oficina."),{status:403});
  return transaction(db, async () => {
    await db.lockTenantMutations?.(ctx.tenantId);
    const old = record ? await scoped(db,"payables",ctx.tenantId,record) : null;
    const orderId = v.order_id === undefined ? old?.order_id || null : v.order_id;
    if (orderId) await assertOrderVisible(db,ctx,String(orderId));
    const values = {description:v.description,supplier:v.supplier || "",category:v.category,
      amount:v.amount,due_on:v.due_on,notes:v.notes || "",order_id:orderId};
    const payableId = record || v.request_id || id();
    const repeated = !record && v.request_id ? await db.prepare("SELECT * FROM payables WHERE tenant_id=? AND id=?").get(ctx.tenantId,payableId) : null;
    if (repeated) {
      if (!Object.entries(values).every(([k,value]) => (repeated[k] ?? null) === value))
        throw new Error("Este pedido já cadastrou outra despesa. Confira Contas a pagar antes de repetir.");
      return {id:payableId,repeated:true};
    }
    if (old && old.status !== "open") throw new Error("Somente contas em aberto podem ser editadas.");
    if (old?.order_item_id && ["description","supplier","category","amount","order_id"].some(key => old[key] !== values[key as keyof typeof values]))
      throw new Error("Altere o serviço ou o custo na OS vinculada para atualizar esta conta.");

    if (old) await db.prepare("UPDATE payables SET description=?,supplier=?,category=?,amount=?,due_on=?,notes=?,order_id=? WHERE tenant_id=? AND id=?")
      .run(...Object.values(values),ctx.tenantId,payableId);
    else await db.prepare("INSERT INTO payables(description,supplier,category,amount,due_on,notes,order_id,tenant_id,id) VALUES(?,?,?,?,?,?,?,?,?)")
      .run(...Object.values(values),ctx.tenantId,payableId);
    if (!await audit(db,ctx,old ? "expense.updated" : "expense.created",payableId,{before:old,after:values}))
      throw new Error("Auditoria detalhada indisponível. Conta não salva.");
    return {id:payableId};
  });
}
export const currentExpenseMonth = () => cashToday().slice(0, 7);
export async function generateExpenses(db: DB, ctx: Context, month: string) {
  requireAdmin(ctx);
  return await transaction(db, async () => {
    await db.lockTenantMutations?.(ctx.tenantId);
    let created = 0;
    const templates = await db
      .prepare(
        "SELECT * FROM expense_templates WHERE tenant_id=? AND active=1 AND deleted_at IS NULL",
      )
      .all(ctx.tenantId);
    for (const t of templates) {
      if (!t.start_month)
        await db
          .prepare(
            "UPDATE expense_templates SET start_month=? WHERE id=? AND tenant_id=?",
          )
          .run(month, t.id, ctx.tenantId);
      const start = String(t.start_month || month);
      const diff =
        (Number(month.slice(0, 4)) - Number(start.slice(0, 4))) * 12 +
        Number(month.slice(5)) -
        Number(start.slice(5));
      if (
        diff < 0 ||
        (t.remaining_months !== null && diff >= Number(t.remaining_months))
      )
        continue;
      const last = new Date(
        Number(month.slice(0, 4)),
        Number(month.slice(5)),
        0,
      ).getDate();
      const due =
        month +
        "-" +
        String(Math.min(Number(t.due_day), last)).padStart(2, "0");
      const result = await db
        .prepare(
          "INSERT OR IGNORE INTO payables(id,tenant_id,template_id,description,category,amount,due_on,notes,supplier,generation_month) VALUES(?,?,?,?,?,?,?,?,?,?)",
        )
        .run(
          id(),
          ctx.tenantId,
          t.id,
          String(t.description) +
            (t.remaining_months
              ? ` · parcela ${diff + 1}/${t.remaining_months}`
              : ""),
          t.category,
          t.amount === null || Number(t.amount) === 0 ? null : t.amount,
          due,
          t.source,
          t.supplier || "",
          month,
        );
      created += Number(result.changes);
    }
    if (created) await audit(db, ctx, "expenses.generated", month, { created });
    return { created };
  });
}
export async function payExpense(
  db: DB,
  ctx: Context,
  record: string,
  paidOn: string,
  method: string,
  accountId?: string,
) {
  requireAdmin(ctx);
  return await transaction(db, async () => {
    await db.lockTenantMutations?.(ctx.tenantId);
    const p = await scoped(db, "payables", ctx.tenantId, record);
    if (p.order_id) await assertOrderVisible(db,ctx,String(p.order_id));
    if (p.status === "paid") {
      const movement = await db.prepare("SELECT * FROM cash_movements WHERE tenant_id=? AND origin='expense' AND source_id=?").get(ctx.tenantId,record);
      if (movement && movement.account_id === accountId && movement.day === paidOn && movement.method === method && Number(movement.amount) === -Number(p.amount))
        return {ok:true,repeated:true};
      throw new Error("Esta conta já foi paga. O pagamento existente foi preservado.");
    }
    if (p.status !== "open") throw new Error("Esta conta não está em aberto.");
    if (p.amount === null || Number(p.amount) <= 0)
      throw new Error(
        "Informe o valor da conta antes de confirmar o pagamento.",
      );
    const account = await cashAccount(db, ctx, accountId, paidOn);
    await db
      .prepare(
        "UPDATE payables SET status='paid',paid_on=?,method=? WHERE tenant_id=? AND id=?",
      )
      .run(paidOn, method, ctx.tenantId, record);
    await recordCash(db, ctx, account, {
      day: paidOn,
      amount: -p.amount,
      description: p.description,
      method,
      origin: "expense",
      source_id: record,
      source_payload: JSON.stringify({category:p.category,order_id:p.order_id || null,supplier:p.supplier,notes:p.notes}),
    });
    await audit(db, ctx, "expense.paid", record, {account_id:accountId || null,paid_on:paidOn,method,amount:p.amount,order_id:p.order_id || null});
  });
}
