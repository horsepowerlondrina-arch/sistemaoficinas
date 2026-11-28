import test from "node:test";
import assert from "node:assert/strict";
import { effectivePermissions } from "../shared/userPermissions.js";
import { projectWorkspace } from "../server/services/workspaceAccess.js";

const movements = [
  { id: "standalone", order_id: null, product_name: "Produto fictício", quantity: 2, unit_cost: 500 },
  { id: "linked", order_id: "assigned-order", product_name: "Produto fictício", quantity: -1 },
  { id: "other", order_id: "other-order", product_name: "Produto fictício", quantity: -1 },
];
const workspace = {
  orders: [{ id: "assigned-order", status: "open" }, { id: "other-order", status: "open" }],
  movements, catalog: [], customers: [], vehicles: [], professionals: [],
  receivables: [], cash: [], installments: [], cash_accounts: [], card_rates: [],
};
const db = { prepare: () => ({ all: async () => [{ order_id: "assigned-order" }] }) } as any;
function context(stock: boolean, finance: boolean, scope: "all" | "assigned" = "all", inventory = true) {
  return {
    tenantId: "fictional", userId: "fictional", role: "operator", modules: { inventory },
    access: {
      active: true, profile: "mechanic", orderScope: scope, discountBps: 0, discountCents: null,
      permissions: effectivePermissions("mechanic", { "stock.view": stock, "finance.view": finance }, { inventory }),
    },
  } as const;
}

test("stock projection is explicit and independent from finance for fictional records", async () => {
  for (const stock of [false, true]) for (const finance of [false, true]) {
    const result = await projectWorkspace(db, context(stock, finance), workspace);
    assert.equal(result.movements.length, stock ? 3 : 0);
    if (stock) assert.equal(result.movements[0].unit_cost, undefined, "financial cost remains protected");
  }
  assert.equal(workspace.movements.length, 3, "source data must not be mutated");
});

test("stock projection respects module availability and assigned-order boundaries", async () => {
  assert.deepEqual((await projectWorkspace(db, context(true, true, "all", false), workspace)).movements, []);
  const result = await projectWorkspace(db, context(true, false, "assigned"), workspace);
  assert.deepEqual(result.movements.map((row: any) => row.id), ["standalone", "linked"]);
});
