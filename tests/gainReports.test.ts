import assert from "node:assert/strict";
import test from "node:test";
import { gainReport } from "../src/lib/gainReports";
import type { Order } from "../src/lib/types";

const order = (id: string, completed_on: string, productCost: number): Order => ({
  id, number: id, status: "completed", completed_on, total: 15000, discount: 1000,
  items: [
    { id: id + "-p", kind: "product", name: "Peça", quantity: 1, price: 10000, cost: productCost },
    { id: id + "-s", kind: "service", name: "Serviço", quantity: 1, price: 6000, cost: 2000 },
  ],
} as unknown as Order);

test("ganhos por finalização separam peças, serviços e lucro bruto", () => {
  const orders = [order("1", "2026-11-05T15:00:00Z", 4000), order("2", "2026-10-31T15:00:00Z", 4000)];
  const base = { from: "2026-11-01", to: "2026-11-30" };
  const products = gainReport(orders, { ...base, kind: "products" });
  const services = gainReport(orders, { ...base, kind: "services" });
  const both = gainReport(orders, { ...base, kind: "both" });
  assert.equal(products.rows.length, 1);
  assert.equal(products.totals.sale, 9375);
  assert.equal(products.totals.profit, 5375);
  assert.equal(services.totals.sale, 5625);
  assert.equal(services.totals.profit, 3625);
  assert.equal(both.totals.profit, 9000);
});

test("custo de peça ausente não vira lucro conhecido", () => {
  const report = gainReport([order("1", "2026-11-05T15:00:00Z", 0)], { from: "2026-11-01", to: "2026-11-30", kind: "both" });
  assert.equal(report.rows[0].profit, null);
  assert.equal(report.totals.missingCostOrders, 1);
  assert.equal(report.totals.profit, 0);
});

test("custo consolidado positivo de OS importada substitui detalhe de peça ausente", () => {
  const imported = { ...order("77", "2026-11-05T15:00:00Z", 0), product_cost_total: 3500 };
  const report = gainReport([imported], { from: "2026-11-01", to: "2026-11-30", kind: "both" });
  assert.equal(report.rows[0].missingCost, false);
  assert.equal(report.rows[0].cost, 5500);
  assert.equal(report.rows[0].profit, imported.total - 5500);
});

test("período invertido é recusado", () => {
  assert.throws(() => gainReport([], { from: "2026-11-30", to: "2026-11-01", kind: "both" }));
});

test("finalized gain report keeps gross profitability separate from incomplete receipts", () => {
  const completed = order("1", "2026-11-05T15:00:00Z", 4000);
  const data = {
    receivables:[{id:"r",order_id:"1",status:"open",amount:15000,plan_configured:1,gross_total:15000}],
    installments:[{id:"p",receivable_id:"r",method:"Pix",status:"paid",gross:5000,principal:5000,fee:0,paid_at:"2026-11-06"},
      {id:"pending",receivable_id:"r",method:"Pix",status:"open",gross:10000,principal:10000,fee:0}],
    cash:[{id:"c",receivable_id:"r",installment_id:"p",method:"Pix",gross_amount:5000,fee_amount:0,amount:5000,created_at:"2026-11-06"}],
  };
  const both = gainReport([completed], {from:"2026-11-01",to:"2026-11-30",kind:"both"},data);
  assert.equal(both.totals.sale,15000);
  assert.equal(both.totals.profit,9000);
  assert.equal(both.fullOrder?.net,5000);
  assert.equal(both.fullOrder?.balance,10000);
  assert.equal(both.fullOrder?.result,9000);
  const serviceOnly=gainReport([completed],{from:"2026-11-01",to:"2026-11-30",kind:"services"},data);
  assert.equal(serviceOnly.totals.sale,5625);
  assert.equal(serviceOnly.fullOrder?.net,5000); // customer receipts refer to the complete OS
});
