import type { DB } from "../db/transactions.js";
import type { Context } from "../auth/session.js";
import { redactResponse } from "../auth/userAuthorization.js";
// Optimization only: the final module/permission projection remains authoritative.
export function workspaceLoadPolicy(ctx: Context) {
  const p = ctx.access?.permissions;
  const finance = ctx.modules?.finance !== false && (!p || p["finance.view"]);
  return {
    finance: Boolean(finance),
    cash: Boolean(finance && ctx.access?.orderScope !== "assigned"),
    movements: ctx.modules?.inventory !== false && (!p || p["stock.view"]),
  };
}
export async function projectWorkspace(
  db: DB,
  ctx: Context,
  workspace: Record<string, any>,
) {
  if (!ctx.access) return workspace;
  const p = ctx.access.permissions;
  const result = { ...workspace };
  let orders = p["orders.view"] ? [...(workspace.orders || [])] : [];
  const mechanic = ctx.access.profile === "mechanic";
  const assignedOnly = ctx.access.orderScope === "assigned";
  if (orders.length && (assignedOnly || mechanic)) {
    const assignments = await db
      .prepare(
        "SELECT a.order_id FROM order_assignments a JOIN staff_accounts s ON s.tenant_id=a.tenant_id AND s.professional_id=a.professional_id WHERE a.tenant_id=? AND s.user_id=? AND a.removed_at IS NULL",
      )
      .all(ctx.tenantId, ctx.userId);
    const allowed = new Set(assignments.map((a) => a.order_id));
    orders = orders.filter(
      (order: any) => allowed.has(order.id) || (!assignedOnly && !["quote", "awaiting_approval"].includes(order.status)),
    );
  }
  result.orders = orders;
  if (!p["settings.manage"] && !p["catalog.prices"] && !p["finance.costs"])
    delete result.parts_pricing;
  const orderIds = new Set(orders.map((o: any) => o.id));
  const customerIds = new Set(orders.map((o: any) => o.customer_id));
  const vehicleIds = new Set(orders.map((o: any) => o.vehicle_id));
  result.customers = p["customers.view"]
    ? (workspace.customers || []).filter(
        (c: any) => p["personal.full"] || customerIds.has(c.id),
      )
    : [];
  if (!p["personal.full"])
    result.customers = result.customers.map((c: any) =>
      Object.fromEntries(
        [
          "id",
          "name",
          "active",
          ...(p["personal.contact"] ? ["phone"] : []),
          ...(p["personal.email"] ? ["email"] : []),
          ...(p["personal.address"] ? ["address"] : []),
        ].map((key) => [key, c[key]]),
      ),
    );
  result.vehicles = p["customers.view"]
    ? (workspace.vehicles || []).filter(
        (v: any) => p["personal.full"] || vehicleIds.has(v.id),
      )
    : [];
  result.professionals = p["staff.view"] ? workspace.professionals : [];
  result.catalog = p["catalog.view"] ? workspace.catalog : [];
  result.product_categories = p["catalog.view"]
    ? workspace.product_categories
    : [];
  result.suppliers = p["catalog.view"] ? workspace.suppliers : undefined;
  if (!p["catalog.view"]) delete result.product_categories;
  if (!p["finance.view"])
    for (const key of [
      "receivables",
      "cash",
      "installments",
      "cash_accounts",
      "receipt_accounts",
    ])
      result[key] = [];
  else if (ctx.access.orderScope === "assigned") {
    result.receivables = (workspace.receivables || []).filter((r: any) =>
      orderIds.has(r.order_id),
    );
    const receivableIds = new Set(result.receivables.map((r: any) => r.id));
    result.installments = (workspace.installments || []).filter((i: any) =>
      receivableIds.has(i.receivable_id),
    );
    result.cash = [];
  }
  // Inventory is independent from accounting. Retain the existing order-scope
  // restriction for movements linked to OS; standalone stock adjustments do
  // not belong to any order.
  result.movements = p["stock.view"] && ctx.modules?.inventory !== false
    ? (workspace.movements || []).filter((movement: any) =>
        ctx.access!.orderScope !== "assigned" ||
        !movement.order_id || orderIds.has(movement.order_id))
    : [];
  if (!p["settings.finance"] && !p["finance.receive"]) {
    result.payment_settings = null;
    result.card_rates = [];
  }
  if (p["orders.basic_receive"] && ctx.modules?.finance === false)
    result.receipt_accounts = workspace.receipt_accounts || [];
  const redacted =
    ctx.access.profile === "master" ? result : redactResponse(result, p);
  for (const key of [
    "customers",
    "vehicles",
    "catalog",
    "professionals",
    "orders",
    "receivables",
    "cash",
    "movements",
    "installments",
    "card_rates",
    "cash_accounts",
    "receipt_accounts",
  ])
    if (!Array.isArray(redacted[key])) redacted[key] = [];
  if (!redacted.payment_settings) redacted.payment_settings = null;
  return redacted;
}
