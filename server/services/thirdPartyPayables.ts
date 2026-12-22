import type { Context } from "../auth/session.js";
import type { DB, Row } from "../db/transactions.js";
import { audit, id } from "./workshop.js";
import { cashToday } from "./cashControl.js";

const category = "Serviços de terceiros";

/** Reconcile automatic payables inside the OS transaction and tenant mutation lock. */
export async function reconcileThirdPartyPayables(db: DB, ctx: Context, orderId: string, status: string) {
  const existing = await db.prepare(
    "SELECT * FROM payables WHERE tenant_id=? AND order_id=? AND order_item_id IS NOT NULL AND status<>'cancelled'",
  ).all(ctx.tenantId, orderId);
  const approved = ["open", "working", "ready", "completed"].includes(status);
  const items = approved ? await db.prepare(
    "SELECT * FROM order_items WHERE tenant_id=? AND order_id=? AND kind='service' AND partner_id IS NOT NULL AND not_approved=0",
  ).all(ctx.tenantId, orderId) : [];
  const byItem = new Map(items.map((item: Row) => [item.id, item]));
  for (const payable of existing) {
    const item = byItem.get(payable.order_item_id);
    const amount = item ? Number(item.cost) * Number(item.quantity) : 0;
    if (item && (!Number.isSafeInteger(amount) || amount <= 0)) throw new Error("Informe um custo válido para o serviço terceirizado.");
    if (payable.status === "paid" && (!item || amount !== Number(payable.amount) || item.partner_id !== payable.partner_id)) {
      throw new Error("O serviço possui uma conta de parceiro já paga. Regularize o pagamento no Financeiro antes de removê-lo ou alterar o custo.");
    }
    if (!item) {
      await db.prepare("UPDATE payables SET status='cancelled' WHERE tenant_id=? AND id=? AND status='open'").run(ctx.tenantId, payable.id);
      await audit(db, ctx, "expense.third_party_cancelled", payable.id, { order_id: orderId, order_item_id: payable.order_item_id });
      continue;
    }
    byItem.delete(item.id);
    if (payable.status === "open" && (amount !== Number(payable.amount) || item.name !== payable.description || item.partner_id !== payable.partner_id || item.partner_name !== payable.supplier)) {
      await db.prepare("UPDATE payables SET amount=?,description=?,supplier=?,partner_id=? WHERE tenant_id=? AND id=?")
        .run(amount, item.name, item.partner_name, item.partner_id, ctx.tenantId, payable.id);
      await audit(db, ctx, "expense.third_party_updated", payable.id, { order_id: orderId, order_item_id: item.id, amount });
    }
  }
  if (ctx.modules?.finance === false) return;
  for (const item of byItem.values()) {
    const amount = Number(item.cost) * Number(item.quantity);
    if (!Number.isSafeInteger(amount) || amount <= 0) throw new Error("Informe um custo válido para o serviço terceirizado.");
    const payableId = id();
    await db.prepare("INSERT INTO payables(id,tenant_id,order_id,order_item_id,partner_id,description,supplier,category,amount,due_on) VALUES(?,?,?,?,?,?,?,?,?,?)")
      .run(payableId, ctx.tenantId, orderId, item.id, item.partner_id, item.name, item.partner_name, category, amount, cashToday());
    await audit(db, ctx, "expense.third_party_created", payableId, { order_id: orderId, order_item_id: item.id, amount });
  }
}
