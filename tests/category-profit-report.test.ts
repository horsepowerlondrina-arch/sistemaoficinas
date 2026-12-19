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

test("name filter computes only matching items, allocates discounts in cents and preserves gifts", () => {
  const orders = [{
    id: "mixed", number: 103, status: "completed", completed_on: "2024-12-05T12:00:00Z",
    discount: 102, total: 301,
    items: [
      { id: "p1", kind: "product", name: "Pastilha dianteira", quantity: 1, price: 100, cost: 40 },
      { id: "p2", kind: "product", name: "Disco", quantity: 1, price: 101, cost: 50 },
      { id: "p3", kind: "product", name: "Pastilha cortesia", quantity: 1, price: 100, cost: 30, discounted: 1 },
      { id: "s1", kind: "service", name: "Revisão geral", quantity: 1, price: 100, cost: 25 },
      { id: "s2", kind: "service", name: "Alinhamento", quantity: 1, price: 2, cost: 1 },
    ],
  }] as unknown as Order[];
  const report = (kind: "product" | "service", term = "") =>
    categoryProfitReport(orders, kind, "2024-12-05", "2024-12-05", term);
  const pastilhas = report("product", " PASTILHA ");
  assert.deepEqual(pastilhas.values, [100, 70, 30]);
  assert.deepEqual(pastilhas.rows.map(row => row.item.id), ["p1", "p3"]);
  assert.equal(pastilhas.rows[1].first, false);
  const disc = report("product", "Disco");
  assert.equal(disc.values[0] + pastilhas.values[0], report("product").values[0]);
  const revision = report("service", "REVISAO");
  assert.deepEqual(revision.values, [99, 25, 74]);
  assert.equal(revision.values[0] + report("service", "alinhamento").values[0], report("service").values[0]);
  assert.deepEqual(report("product", "inexistente").values, [0, 0, 0]);
  const workbook = new TextDecoder().decode(categoryProfitWorkbook(pastilhas, "Oficina Fictícia"));
  assert.match(workbook, /Nome do item/);
  assert.match(workbook, /PASTILHA/);
  assert.match(workbook, /Pastilha cortesia/);
  assert.doesNotMatch(workbook, /Disco|Revisão geral/);
});

test("partial filters retain unknown individual historical costs without assigning the consolidated cost", () => {
  const orders = [{
    id: "historic", number: 104, status: "completed", completed_on: "2024-12-05T12:00:00Z",
    discount: 0, total: 20000, product_cost_total: 8000,
    items: [
      { id: "p1", kind: "product", name: "Peça antiga A", quantity: 1, price: 10000, cost: 0 },
      { id: "p2", kind: "product", name: "Peça antiga B", quantity: 1, price: 10000, cost: 3000 },
    ],
  }] as unknown as Order[];
  const report = (term: string) => categoryProfitReport(orders, "product", "2024-12-05", "2024-12-05", term);
  assert.deepEqual(report("Peça antiga").values, [20000, 8000, 12000]);
  assert.deepEqual(report("antiga A").values, [10000, 0, 0]);
  assert.equal(report("antiga A").rows[0].profit, null);
  assert.equal(report("antiga A").missingCostOrders, 1);
  assert.deepEqual(report("antiga B").values, [10000, 3000, 7000]);
});
