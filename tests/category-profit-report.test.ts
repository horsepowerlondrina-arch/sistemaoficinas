import { test } from "node:test";
import assert from "node:assert/strict";
import type { Order } from "../src/lib/types";
import { categoryProfitReport } from "../src/lib/categoryProfitReport";
import { categoryProfitWorkbook } from "../src/lib/categoryProfitWorkbook";

test("category exports preserve completion filters, gift costs, discounts and OS totals", () => {
  const orders = [{
    id: "included", number: 101, status: "completed", completed_on: "2024-12-05T12:00:00Z",
    discount: 12000, total: 18000,
    items: [
      { id: "p1", kind: "product", name: "Peça cobrada", quantity: 2, price: 10000, cost: 4000 },
      { id: "p2", kind: "product", name: "Peça cortesia", quantity: 1, price: 10000, cost: 3000, discounted: 1 },
      { id: "s1", kind: "service", name: "Serviço cortesia", quantity: 1, price: 0, cost: 500, discounted: 1 },
    ],
  }, {
    id: "missing", number: 102, status: "completed", completed_on: "2024-12-05T12:00:00Z",
    discount: 0, total: 5000,
    items: [{ id: "p3", kind: "product", name: "Custo ausente", quantity: 1, price: 5000, cost: 0 }],
  }] as unknown as Order[];
  orders.push({ ...orders[0], id: "outside", number: 999, completed_on: "2024-12-06T12:00:00Z" },
    { ...orders[0], id: "open", number: 998, status: "working" });
  const parts = categoryProfitReport(orders, "product", "2024-12-05", "2024-12-05");
  assert.deepEqual(parts.values, [23000, 11000, 7000]);
  assert.equal(parts.missingCostOrders, 1);
  assert.deepEqual(parts.rows.map(row => [row.order.number, row.first, row.profit]), [
    [101, true, 7000], [101, false, 7000], [102, true, null],
  ]);
  const services = categoryProfitReport(orders, "service", "2024-12-05", "2024-12-05");
  assert.deepEqual(services.values, [0, 500, -500]);
  assert.equal(services.rows.length, 1);
  for (const report of [parts, services]) {
    const workbook = new TextDecoder().decode(categoryProfitWorkbook(report, "Oficina Fictícia"));
    assert.match(workbook, /2024-12-05 a 2024-12-05/);
    assert.match(workbook, /Desconto integral/);
    assert.doesNotMatch(workbook, /<v>99[89]<\/v>/);
  }
  assert.match(new TextDecoder().decode(categoryProfitWorkbook(parts, "Oficina Fictícia")), /Custo não informado/);
});
