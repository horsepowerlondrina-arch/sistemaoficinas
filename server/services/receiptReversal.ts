import { transaction, type DB, type Row } from "../db/transactions.js";
import type { Context } from "../auth/session.js";
import { requirePermission, assertOrderVisible } from "./userAccess.js";
import { scoped, audit, id, invalidateOrderShares } from "./workshop.js";
import { cashToday } from "./cashControl.js";

function authorize(ctx: Context) {
  requirePermission(ctx, "finance.reverse");
  if (ctx.modules?.finance === false)
    throw Object.assign(
      new Error("Estorno financeiro indisponível nesta oficina."),
      { status: 403 },
    );
}
const metadata = (row: Row) =>
  typeof row.metadata === "string" ? JSON.parse(row.metadata) : row.metadata;
const total = (rows: Row[], key: string) =>
  rows.reduce((sum, row) => sum + Number(row[key]), 0);
function sameAmounts(entry: Row, rows: Row[]) {
  return ["gross", "fee", "net"].every((key) => {
    const value = Number(entry[key === "net" ? "amount" : key + "_amount"]);
    return (
      Number.isSafeInteger(value) && value >= 0 && value === total(rows, key)
    );
  });
}

/** Archive the complete original receipt in the detailed audit before retiring its active plan.
 * Cash ledger movements remain intact, with linked compensating movements on the original accounts.
 */
export async function reverseReceipt(
  db: DB,
  ctx: Context,
  record: string,
  reason: string,
  requestId: string,
) {
  authorize(ctx);
  if (reason.trim().length < 10 || reason.trim().length > 500)
    throw new Error("Informe o motivo do estorno com 10 a 500 caracteres.");
  return transaction(db, async () => {
    await db.lockTenantMutations?.(ctx.tenantId);
    const receivable = await scoped(db, "receivables", ctx.tenantId, record);
    await assertOrderVisible(db, ctx, String(receivable.order_id));
    const order = await scoped(
      db,
      "orders",
      ctx.tenantId,
      String(receivable.order_id),
    );
    let prior: Row[];
    try {
      prior = await db
        .prepare(
          "SELECT id,metadata FROM audit_events WHERE tenant_id=? AND entity_id=? AND action='payment.receipt_reversed'",
        )
        .all(ctx.tenantId, order.id);
    } catch {
      throw new Error(
        "A auditoria detalhada está indisponível. Nenhum recebimento foi estornado.",
      );
    }
    const repeated = prior.find(
      (row) => metadata(row)?.request_id === requestId,
    );
    if (repeated) {
      if (metadata(repeated).receivable.id !== record)
        throw new Error("Este pedido já foi usado para outro recebimento.");
      return { ok: true, reversal_id: repeated.id, repeated: true };
    }
    if (order.status !== "completed")
      throw new Error("O estorno exige uma OS finalizada.");
    const installments = await db
      .prepare(
        "SELECT * FROM payment_installments WHERE tenant_id=? AND receivable_id=? ORDER BY sequence",
      )
      .all(ctx.tenantId, record);
    const paid = installments.filter((p) => p.status === "paid");
    const entries = await db
      .prepare(
        "SELECT * FROM cash_entries WHERE tenant_id=? AND receivable_id=?",
      )
      .all(ctx.tenantId, record);
    if (!paid.length || !entries.length)
      throw new Error("Nenhum recebimento confirmado disponível para estorno.");
    const covered = new Set<string>();
    for (const entry of entries) {
      const part = paid.find((p) => p.id === entry.installment_id);
      const group =
        part?.method === "Cartão de crédito"
          ? paid.filter((p) => p.method === "Cartão de crédito")
          : part
            ? [part]
            : [];
      if (
        !group.length ||
        entry.method !== part?.method ||
        !sameAmounts(entry, group) ||
        group.some((p) => covered.has(String(p.id)))
      )
        throw new Error(
          "Os recebimentos e as parcelas estão inconsistentes. Nenhum estorno foi realizado.",
        );
      group.forEach((p) => covered.add(String(p.id)));
    }
    if (
      covered.size !== paid.length ||
      total(paid, "principal") > Number(receivable.amount)
    )
      throw new Error(
        "As parcelas recebidas estão inconsistentes. Nenhum estorno foi realizado.",
      );
    const movements = await db
      .prepare(
        "SELECT m.* FROM cash_movements m JOIN payment_installments p ON p.tenant_id=m.tenant_id AND p.id=m.source_id WHERE m.tenant_id=? AND p.receivable_id=? AND m.origin='receipt'",
      )
      .all(ctx.tenantId, record);
    const reversals: Row[] = [];
    for (const original of movements) {
      const entry = entries.find(
        (e) => e.installment_id === original.source_id,
      );
      if (
        !entry ||
        ["amount", "gross_amount", "fee_amount"].some(
          (k) => Number(entry[k]) !== Number(original[k]),
        )
      )
        throw new Error(
          "O movimento do caixa não corresponde ao recebimento. Nenhum estorno foi realizado.",
        );
      reversals.push({
        id: id(),
        original,
        day: String(original.day) > cashToday() ? original.day : cashToday(),
      });
    }
    const snapshot = {
      request_id: requestId,
      reason: reason.trim(),
      order_id: order.id,
      order_number: order.number,
      receivable,
      installments,
      cash_entries: entries,
      cash_movements: movements,
      reversals: reversals.map((v) => ({
        id: v.id,
        original_id: v.original.id,
        day: v.day,
      })),
      gross: total(entries, "gross_amount"),
      fee: total(entries, "fee_amount"),
      net: total(entries, "amount"),
    };
    const archived = await audit(
      db,
      ctx,
      "payment.receipt_reversed",
      String(order.id),
      snapshot,
    );
    if (!archived)
      throw new Error(
        "A auditoria detalhada está indisponível. Nenhum recebimento foi estornado.",
      );
    for (const reversal of reversals) {
      const m = reversal.original;
      await db
        .prepare(
          "INSERT INTO cash_movements(id,tenant_id,account_id,day,amount,gross_amount,fee_amount,description,method,origin,source_id,source_payload) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)",
        )
        .run(
          reversal.id,
          ctx.tenantId,
          m.account_id,
          reversal.day,
          -Number(m.amount),
          -Number(m.gross_amount),
          -Number(m.fee_amount),
          `Estorno de recebimento OS #${order.number}`,
          m.method,
          "adjustment",
          `receipt-reversal:${m.id}`,
          JSON.stringify({
            reason: reason.trim(),
            original_movement_id: m.id,
            order_id: order.id,
            request_id: requestId,
          }),
        );
    }
    await db
      .prepare("DELETE FROM cash_entries WHERE tenant_id=? AND receivable_id=?")
      .run(ctx.tenantId, record);
    await db
      .prepare(
        "DELETE FROM payment_installments WHERE tenant_id=? AND receivable_id=?",
      )
      .run(ctx.tenantId, record);
    await db
      .prepare(
        "UPDATE receivables SET status='open',paid_at=NULL,plan_configured=0,installment_count=1,card_fee_bps=0,interest_bps=0,gross_total=amount,fee_total=0,net_total=amount,method='',card_sale_on='',due_on=? WHERE tenant_id=? AND id=?",
      )
      .run(cashToday(), ctx.tenantId, record);
    await invalidateOrderShares(db, ctx, String(order.id), true);
    return {
      ok: true,
      repeated: false,
      gross: snapshot.gross,
      net: snapshot.net,
    };
  });
}

export async function receiptReversalHistory(
  db: DB,
  ctx: Context,
  orderId: string,
) {
  authorize(ctx);
  await scoped(db, "orders", ctx.tenantId, orderId);
  await assertOrderVisible(db, ctx, orderId);
  const rows = await db
    .prepare(
      "SELECT a.id,a.created_at,a.metadata,u.name user_name FROM audit_events a LEFT JOIN users u ON u.id=a.user_id WHERE a.tenant_id=? AND a.entity_id=? AND a.action='payment.receipt_reversed' ORDER BY a.created_at DESC,a.id DESC",
    )
    .all(ctx.tenantId, orderId);
  return rows.map((row) => {
    const m = metadata(row);
    return {
      id: row.id,
      created_at: row.created_at,
      user_name: row.user_name || "Usuário",
      reason: m.reason,
      gross: m.gross,
      net: m.net,
      fee: m.fee,
      methods: [...new Set(m.cash_entries.map((e: Row) => e.method))],
    };
  });
}
