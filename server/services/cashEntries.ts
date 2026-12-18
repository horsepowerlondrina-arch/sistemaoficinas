import { z } from "zod";
import { transaction, type DB } from "../db/transactions.js";
import type { Context } from "../auth/session.js";
import { requirePermission, assertOrderVisible } from "./userAccess.js";
import { scoped, audit } from "./workshop.js";
import { cashAccount, recordCash } from "./cashControl.js";
import { savePayable, payExpense } from "./expenses.js";
import {
  cashEntryCategories,
  cashExpenseCategories,
  cashPaymentMethods,
} from "../../shared/cashCategories.js";

const day = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((v) => {
    const d = new Date(v + "T12:00:00Z");
    return !isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
  }, "Data inválida.");
export const cashMovementSchema = z
  .object({
    direction: z.enum(["in", "out"]),
    request_id: z.string().uuid(),
    account_id: z.string().min(1),
    day,
    amount: z.number().int().positive().max(100000000),
    method: z.enum(cashPaymentMethods),
    category: z.string().trim().min(1).max(200),
    description: z.string().trim().min(2).max(150),
    supplier: z.string().trim().max(150).default(""),
    notes: z.string().max(500).default(""),
    order_id: z.string().min(1).nullable().default(null),
    payable_id: z.string().min(1).nullable().default(null),
  })
  .strict();

export async function registerCashMovement(
  db: DB,
  ctx: Context,
  input: unknown,
) {
  const v = cashMovementSchema.parse(input);
  requirePermission(
    ctx,
    v.direction === "in" ? "finance.receive" : "finance.expenses",
  );
  if (ctx.modules?.finance === false || ctx.access?.orderScope === "assigned")
    throw Object.assign(
      new Error("Movimentação de caixa indisponível para este acesso."),
      { status: 403 },
    );
  return transaction(db, async () => {
    await db.lockTenantMutations?.(ctx.tenantId);
    if (v.direction === "in") {
      if (
        !(cashEntryCategories as readonly string[]).includes(v.category) ||
        v.order_id ||
        v.payable_id
      )
        throw new Error(
          "Selecione uma categoria válida para a entrada sem OS.",
        );
      const source = "manual-entry:" + v.request_id,
        payload = JSON.stringify(v);
      const prior = await db
        .prepare(
          "SELECT * FROM cash_movements WHERE tenant_id=? AND origin='receipt' AND source_id=?",
        )
        .get(ctx.tenantId, source);
      if (prior) {
        if (prior.source_payload !== payload)
          throw new Error("Este pedido já registrou outra entrada.");
        return { id: prior.id, repeated: true };
      }
      const account = await cashAccount(db, ctx, v.account_id, v.day);
      if (!account) throw new Error("Selecione a conta de entrada.");
      await recordCash(db, ctx, account, {
        day: v.day,
        amount: v.amount,
        gross_amount: v.amount,
        description: v.description,
        method: v.method,
        origin: "receipt",
        source_id: source,
        source_payload: payload,
      });
      if (!(await audit(db, ctx, "cash.manual_entry", source, v)))
        throw new Error(
          "Auditoria detalhada indisponível. Entrada não registrada.",
        );
      return { ok: true };
    }
    if (v.payable_id) {
      const p = await scoped(db, "payables", ctx.tenantId, v.payable_id);
      if (p.order_id) await assertOrderVisible(db, ctx, String(p.order_id));
      if (p.amount === null)
        await savePayable(db, ctx, { ...p, amount: v.amount }, String(p.id));
      else if (Number(p.amount) !== v.amount)
        throw new Error(
          "O valor da conta mudou. Confira a conta antes de pagar.",
        );
      await payExpense(db, ctx, String(p.id), v.day, v.method, v.account_id);
      return { ok: true, payable_id: p.id };
    }
    if (!(cashExpenseCategories as readonly string[]).includes(v.category))
      throw new Error("Selecione uma categoria válida para a despesa.");
    const p = await savePayable(db, ctx, {
      description: v.description,
      supplier: v.supplier,
      category: v.category,
      amount: v.amount,
      due_on: v.day,
      notes: v.notes,
      order_id: v.order_id,
      request_id: v.request_id,
    });
    await payExpense(db, ctx, p.id, v.day, v.method, v.account_id);
    return { ok: true, payable_id: p.id };
  });
}
