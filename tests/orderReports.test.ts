import test from "node:test";
import assert from "node:assert/strict";
import { writeFileSync } from "node:fs";
import {
  categoryTotals,
  finalizedReportOrders,
  reportPaymentTotals,
  paymentsInPeriod,
  orderResult,
  reportTotals,
  reportDate,
  selectReportOrders,
  type OrderFilters,
} from "../src/lib/orderReports";
import { calculatePlan } from "../server/domain/payments";
import { resultWorkbook } from "../src/lib/reportWorkbook";
import type { Order } from "../src/lib/types";

const order = {
  id: "o",
  kind: "order",
  number: 1,
  status: "completed",
  display_status: "awaiting_payment",
  customer_name: "=1+1 & João",
  plate: "ABC1D23",
  customer_id: "customer",
  vehicle_id: "vehicle",
  brand: "Chevrolet",
  model: "Cobalt",
  due_on: "2026-10-07",
  km: 0,
  problem: "",
  notes: "",
  entered_on: "2026-10-01",
  completed_on: "2026-10-04T02:00:00Z",
  total: 90000,
  discount: 10000,
  items: [
    {
      id: "part",
      kind: "product",
      name: "Peça <original>",
      quantity: 2,
      price: 30000,
      cost: 15000,
    },
    {
      id: "service",
      kind: "service",
      name: "Serviço de terceiros",
      quantity: 1,
      price: 40000,
      cost: 12000,
      duration_seconds: 5400,
    },
  ],
} as Order;
const data = {
  receivables: [{ id: "r", order_id: "o" }],
  installments: [
    { id: "i1", status: "paid", paid_at: "2026-10-06T02:30:00Z", fee: 300 },
    { id: "i2", status: "paid", paid_at: "2026-10-06T15:00:00Z", fee: 400 },
    { id: "i3", status: "open", fee: 50000 },
  ],
  cash: [
    {
      id: "c1",
      receivable_id: "r",
      installment_id: "i1",
      created_at: "2026-10-06 02:30:00",
      gross_amount: 20000,
      fee_amount: 300,
      amount: 19700,
      method: "credit",
    },
    {
      id: "c2",
      receivable_id: "r",
      installment_id: "i2",
      created_at: "2026-10-06 15:00:00",
      gross_amount: 20000,
      fee_amount: 400,
      amount: 19600,
      method: "credit",
    },
    { id: "foreign", receivable_id: "other", fee_amount: 99999, amount: 1 },
  ],
};
const filters: OrderFilters = {
  from: "2026-10-05",
  to: "2026-10-06",
  basis: "payment",
  statuses: [],
};
test("payment filter uses São Paulo payment dates inclusively and never duplicates an OS", () => {
  assert.equal(reportDate("2026-10-04T02:00:00Z"), "03/10/2026");
  assert.equal(
    selectReportOrders(
      [{ ...order, id: "unpaid" }],
      { ...filters, from: "", to: "" },
      data,
    ).length,
    0,
  );
  assert.equal(selectReportOrders([order], filters, data).length, 1);
  assert.equal(
    selectReportOrders([order], { ...filters, to: "2026-10-05" }, data).length,
    1,
  );
  assert.equal(
    selectReportOrders(
      [order],
      { ...filters, from: "2026-10-07", to: "2026-10-08" },
      data,
    ).length,
    0,
  );
  assert.equal(
    selectReportOrders([{ ...order, id: "unpaid" }], filters, data).length,
    0,
  );
});
test("opening, completion, statuses, search and quotes are filtered together", () => {
  assert.equal(
    selectReportOrders(
      [order],
      {
        ...filters,
        basis: "completion",
        from: "2026-10-03",
        to: "2026-10-03",
        statuses: ["awaiting_payment"],
      },
      data,
      "joão",
    ).length,
    1,
  );
  assert.equal(
    selectReportOrders(
      [order],
      {
        ...filters,
        basis: "opening",
        from: "2026-10-01",
        to: "2026-10-01",
        statuses: ["working", "awaiting_payment"],
      },
      data,
    ).length,
    1,
  );
  assert.equal(
    selectReportOrders([order], { ...filters, statuses: ["completed"] }, data)
      .length,
    0,
  );
  assert.equal(
    selectReportOrders([{ ...order, status: "quote", display_status: "quote" }], filters, data).length,
    0,
  );
});
test("full OS result preserves saved costs and subtracts only realized fees once", () => {
  const result = orderResult(order, data);
  assert.equal(result.productSale, 60000);
  assert.equal(result.serviceSale, 40000);
  assert.equal(result.productCost, 30000);
  assert.equal(result.serviceCost, 12000);
  assert.equal(result.fees, 700);
  assert.equal(result.result, 47300);
  assert.equal(result.payments.length, 2);
  // The full-order result remains a reference; period receipt totals include only the matched payment.
  const selected = selectReportOrders(
    [order],
    { ...filters, to: "2026-10-05" },
    data,
  );
  assert.equal(orderResult(selected[0], data).result, 47300);
  assert.equal(reportPaymentTotals([result], {...filters,to:"2026-10-05"}).gross, 20000);
  assert.equal(reportPaymentTotals([result], {...filters,to:"2026-10-05"}).net, 19700);
  assert.deepEqual(reportTotals([result]), {
    total: 90000,
    cost: 42000,
    fees: 700,
    result: 47300,
  });
  assert.equal(
    orderResult(
      {
        ...order,
        total: 0,
        items: [{ id: "own", kind: "service", quantity: 1, price: 0 }],
      },
      data,
    ).margin,
    null,
  );
});
test("Excel is an OOXML ZIP snapshot with typed money and safe literal user text", () => {
  const bytes = resultWorkbook(
    [orderResult(order, data)],
    filters,
    "",
    "Horse Power",
  );
  assert.equal(new DataView(bytes.buffer).getUint32(0, true), 0x04034b50);
  const text = new TextDecoder().decode(bytes);
  assert.ok(text.includes("Peça &lt;original&gt;"));
  assert.ok(text.includes("=1+1 &amp; João"));
  assert.ok(!text.includes("<f>"));
  assert.ok(text.includes("<v>473</v>"));
  if (process.env.REPORT_TEST_XLSX)
    writeFileSync(process.env.REPORT_TEST_XLSX, bytes);
});


test("missing part costs exclude entire OS profit while preserving revenue and valid zero-cost internal services", () => {
  const incomplete = { ...order, items: order.items.map((i) => i.kind === "product" ? { ...i, cost: 0 } : i) };
  const result = orderResult(incomplete, data);
  assert.equal(result.result, null);
  assert.equal(result.margin, null);
  assert.equal(result.products[0].result, null);
  assert.equal(reportTotals([result]).result, 0);
  assert.equal(reportTotals([result, orderResult(order, data)]).result, 47300);
  assert.equal(reportTotals([result]).total, order.total);
  const bytes = resultWorkbook([result], filters, "", "Oficina");
  assert.match(new TextDecoder().decode(bytes), /Custo não informado/);
  const corrected = orderResult({ ...incomplete, items: order.items }, data);
  assert.equal(corrected.result, 47300);
  const internal = orderResult({ ...order, total: 5000, items: [{ id: "internal", kind: "service", price: 5000, quantity: 1, cost: 0 }] }, { receivables: [], cash: [], installments: [] });
  assert.equal(internal.result, 5000);
});

test("parts without costs never inflate profit; service discounts and third-party costs are separate", async () => {
  const { revenueBreakdown } = await import("../src/lib/workflow");
  const sample = { ...order, kind: "order", status: "completed", completed_on: "2026-10-08T15:00:00Z", total: 45000, discount: 5000, items: [
    { id: "part", kind: "product", price: 20000, cost: 0, quantity: 1 },
    { id: "own", kind: "service", price: 20000, cost: 0, quantity: 1 },
    { id: "third", kind: "service", price: 10000, cost: 6000, quantity: 1 },
  ] } as typeof order;
  const totals = revenueBreakdown([sample], "2026-10-01", "2026-10-31");
  assert.equal(totals.products, 18000);
  assert.equal(totals.productProfit, 0);
  assert.equal(totals.missingCostOrders, 1);
  assert.equal(totals.services, 27000);
  assert.equal(totals.serviceCost, 6000);
  assert.equal(totals.serviceProfit, 21000);
  const fixed = { ...sample, items: sample.items.map((i) => i.kind === "product" ? { ...i, cost: 12000 } : i) };
  assert.equal(revenueBreakdown([fixed], "2026-10-01", "2026-10-31").productProfit, 6000);
  const mixed = { ...fixed, items: [...fixed.items, { id: "unknown", kind: "product", quantity: 1, price: 1000, cost: 0 }] };
  assert.equal(orderResult(mixed, data).result, null);
});

test("unified attendance list includes anonymous quotes by status without adding them to financial reports", () => {
  const quote = { ...order, id: "quote", kind: "quote", status: "quote", display_status: "quote", customer_id: null, vehicle_id: null, customer_name: "Cliente não informado", completed_on: "", entered_on: "2026-10-01" } as unknown as typeof order;
  const all = { ...filters, basis: "opening" as const, from: "", to: "", statuses: [] };
  assert.equal(selectReportOrders([order, quote], all, data, "", true).length, 2);
  assert.deepEqual(selectReportOrders([order, quote], { ...all, statuses: ["quote"] }, data, "", true).map((o) => o.id), ["quote"]);
  assert.equal(selectReportOrders([quote], all, data).length, 0);
  assert.equal(selectReportOrders([quote], { ...all, basis: "completion" }, data, "", true).length, 0);
  assert.equal(selectReportOrders([quote], { ...all, basis: "payment" }, data, "", true).length, 0);
});

test("category results use registered costs and convert the aggregate labor result by hourly rate", () => {
  const result = orderResult(order, data);
  assert.deepEqual(categoryTotals([result], 17000), {
    productCost: 30000, productResult: 24000, serviceCost: 12000,
    serviceResult: 24000, hours: 1.41,
  });
  assert.equal(categoryTotals([result, result], 17000).hours, 2.82);
  assert.equal(categoryTotals([result], 0).hours, null);
  assert.equal(categoryTotals([{ ...result, missingCost: true }], 17000).productResult, null);
  for (const mode of ["compact", "detailed"] as const) {
    const xml = new TextDecoder().decode(resultWorkbook([result], {...filters,basis:"completion"}, "", "Oficina", mode, 17000));
    assert.match(xml, /Resultado estimado das peças/);
    assert.match(xml, /<v>1.41<\/v>/);
    assert.match(xml, /<v>240<\/v>/);
  }
});

test("confirmed credit fees count once before settlement without anticipating cash or payment filters", () => {
  const future = "2099-12-14";
  const credit = {
    receivables: [{ id: "r", order_id: order.id, card_sale_on: "2024-12-11" }],
    installments: [
      { id: "card", status: "paid", paid_at: future, fee: 500 },
      { id: "second", status: "paid", paid_at: future, fee: 500 },
    ],
    cash: [{ id: "entry", receivable_id: "r", installment_id: "card", method: "Cartão de crédito",
      gross_amount: 90000, amount: 89000, fee_amount: 1000, created_at: future }],
  };
  const result = orderResult(order, credit);
  assert.equal(result.fees, 1000);
  assert.equal(result.result, 47000);
  assert.equal(result.payments.length, 0);
  assert.equal(selectReportOrders([order], { ...filters, basis: "payment", from: future, to: future }, credit).length, 0);
  assert.equal(orderResult(order, { ...credit, cash: [] }).fees, 0);
  credit.installments[0].status = "open";
  assert.equal(orderResult(order, credit).fees, 0);
  credit.installments[0].status = "paid";
  credit.installments[0].paid_at = "2024-12-12";
  assert.equal(orderResult(order, credit).fees, 1000);
});

test("a palavra-chave encontra peças, serviços e observações junto com data e status", () => {
  const period: OrderFilters = {
    from: "2026-10-01", to: "2026-10-07", basis: "completion", statuses: ["awaiting_payment"],
  };
  const withText = (id: string, notes: string, items: Order["items"]) => ({ ...order, id, notes, items });
  const part = withText("peça", "", [{ ...order.items[0], kind: "product", name: "Pastilha dianteira" }]);
  const service = withText("serviço", "", [{ ...order.items[0], kind: "service", name: "Substituição de pastilhas" }]);
  const notes = withText("observação", "Conferir pastílha no retorno", []);
  const otherDate = { ...part, id: "fora da semana", completed_on: "2026-10-09T15:00:00Z" };
  const otherStatus = { ...service, id: "outro status", display_status: "completed" };
  const otherField = { ...order, id: "relato", problem: "pastilha" };
  const orders = [part, service, notes, otherDate, otherStatus, otherField];
  assert.deepEqual(selectReportOrders(orders, period, data, "  PASTILHA ").map((item) => item.id), [
    "peça", "serviço", "observação",
  ]);
  assert.deepEqual(selectReportOrders(orders, period, data, "substituicao").map((item) => item.id), ["serviço"]);
  assert.deepEqual(selectReportOrders([order], period, data, "joao").map((item) => item.id), ["o"]);
  assert.deepEqual(selectReportOrders([order], period, data, "ABC1D23").map((item) => item.id), ["o"]);
});

test("reports include the item discount while retaining its original sale and cost", () => {
  const gifted = { ...order, discount: 60000, total: 40000, items: order.items.map(i => ({ ...i, discounted: i.kind === "product" ? 1 : 0 })) };
  const result = orderResult(gifted, data);
  assert.equal(result.productGross, 60000);
  assert.equal(result.productSale, 0);
  assert.equal(result.productCost, 30000);
  assert.equal(result.itemDiscount, 60000);
  assert.equal(result.generalDiscount, 0);
  assert.equal(result.products[0].result, -30000);
  const workbook = new TextDecoder().decode(resultWorkbook([result], filters, "", "Oficina Fictícia"));
  assert.ok(workbook.includes("Desconto integral"));
  assert.ok(workbook.includes("Venda após desconto do item"));
});

test("financial reports distinguish pending, partial and paid balances; exclude unfinished and cancelled orders", () => {
  const receipt = { id: "r", order_id: order.id, status: "open", amount: 90000, gross_total: 90000, plan_configured: 1 };
  const unpaid = orderResult(order,{receivables:[receipt],installments:[],cash:[]});
  assert.equal(unpaid.paymentStatus,"A receber");
  assert.equal(unpaid.balance,90000);
  assert.equal(unpaid.result,48000);
  const parts = [
    { id:"i1",receivable_id:"r",status:"paid",principal:20000,gross:20000,net:20000,fee:0,method:"Pix",paid_at:"2026-10-05" },
    { id:"i2",receivable_id:"r",status:"open",principal:70000,gross:70000,net:70000,fee:0,method:"Pix" },
  ];
  const partialData = {receivables:[receipt],installments:parts,cash:[{id:"c",receivable_id:"r",installment_id:"i1",method:"Pix",gross_amount:20000,amount:20000,fee_amount:0,created_at:"2026-10-05"}]};
  const partial=orderResult(order,partialData);
  assert.equal(partial.paymentStatus,"Parcial");assert.equal(partial.customerPaid,20000);assert.equal(partial.balance,70000);
  assert.equal(reportPaymentTotals([partial],filters).net,20000);
  assert.equal(partial.result,unpaid.result);
  const both={...partialData,installments:parts.map(p=>({...p,status:"paid",paid_at:p.id==="i1"?"2026-10-05":"2026-11-05"})),cash:[...partialData.cash,{id:"c2",receivable_id:"r",installment_id:"i2",method:"Pix",gross_amount:70000,amount:70000,fee_amount:0,created_at:"2026-11-05"}]};
  const paid=orderResult(order,both);
  assert.equal(paid.paymentStatus,"Quitada");assert.equal(paid.balance,0);
  const oct={...filters,from:"2026-10-01",to:"2026-10-31"};
  const nov={...filters,from:"2026-11-01",to:"2026-11-30"};
  assert.equal(paymentsInPeriod(paid,oct).length,1);
  assert.equal(reportPaymentTotals([paid],oct).gross,20000);
  assert.equal(reportPaymentTotals([paid],nov).gross,70000);
  for (const mode of ["compact","detailed"] as const) {
    const xml = new TextDecoder().decode(resultWorkbook([paid],oct,"","Oficina",mode));
    assert.ok(xml.includes("Recebimentos do período"));
    assert.ok(!xml.includes("Faturamento das OS"));
    assert.ok(!xml.includes("Lucro estimado total"));
    assert.ok(xml.includes("Saldo atual dos clientes"));
    assert.ok(!xml.includes("05/11/2026"));
  }
  assert.deepEqual(finalizedReportOrders([order,{...order,status:"working"},{...order,status:"cancelled"},{...order,status:"awaiting_approval"}]),[order]);
});

test("confirmed credit card, installments, fee pass-through and interest are reconciled exactly once", () => {
  const plan=calculatePlan(order.total,{method:"Cartão de crédito",installments:3,card_fee_bps:300,interest_bps:500,pass_card_fee:true,first_due_on:"2026-10-06"});
  const receipt={id:"r",order_id:order.id,status:"paid",amount:order.total,gross_total:plan.gross,plan_configured:1,method:"Cartão de crédito",interest_bps:500,card_sale_on:"2026-10-06"};
  const installments=plan.installments.map((part,i)=>({...part,id:"credit"+i,receivable_id:"r",paid_at:"2099-12-14",status:"paid",method:"Cartão de crédito",pass_card_fee:1,interest_bps:500}));
  const cash=[{id:"c",receivable_id:"r",installment_id:"credit0",method:"Cartão de crédito",created_at:"2099-12-14",gross_amount:plan.gross,fee_amount:plan.fee,amount:plan.net}];
  const result=orderResult(order,{receivables:[receipt],installments,cash});
  assert.equal(result.paymentStatus,"Quitada");
  assert.equal(result.pendingCard,plan.net);
  assert.equal(result.customerPaid,plan.gross);
  assert.equal(result.balance,0);
  assert.equal(result.fees,0);
  assert.equal(result.passedFees,plan.fee);
  assert.equal(result.operatorFees,plan.fee);
  assert.equal(result.result,48000);
  assert.equal(reportPaymentTotals([result],filters).net,0);
  const settled=orderResult(order,{receivables:[receipt],installments:installments.map(i=>({...i,paid_at:"2026-10-06"})),cash});
  const totals=reportPaymentTotals([settled],filters);
  assert.equal(settled.pendingCard,0);assert.equal(totals.principal,order.total);
  assert.equal(totals.interest,plan.interest);assert.equal(totals.net,plan.net);
  assert.equal(totals.operatorFees,plan.fee);assert.equal(totals.fees,0);
});

test("filtro de itens não aprovados combina peças e serviços com período, status e pesquisa", () => {
  const rejectedPart = { ...order, id: "part", items: [{ ...order.items[0], name: "Pastilha", not_approved: 1 }] };
  const rejectedService = { ...order, id: "service", items: [{ ...order.items[1], name: "Alinhamento", not_approved: true }] };
  const restored = { ...rejectedPart, id: "restored", items: [{ ...rejectedPart.items[0], not_approved: 0, discounted: 1 }] };
  const outside = { ...rejectedPart, id: "outside", completed_on: "2026-09-01" };
  const otherStatus = { ...rejectedPart, id: "other", display_status: "completed" };
  const period: OrderFilters = { from: "2026-10-01", to: "2026-10-31", basis: "completion", statuses: ["awaiting_payment"], notApproved: true };
  const orders = [rejectedPart, rejectedService, restored, outside, otherStatus, order];
  const selected = selectReportOrders(orders, period, data);
  assert.deepEqual(selected.map(o => o.id), ["part", "service"]);
  const workbook = new TextDecoder().decode(resultWorkbook(selected.map(o => orderResult(o, data)), period, "", "Oficina Fictícia"));
  assert.match(workbook, /Somente OS com itens não aprovados/);
  assert.deepEqual(selectReportOrders(orders, period, data, "pastilha").map(o => o.id), ["part"]);
  assert.deepEqual(selectReportOrders(orders, { ...period, notApproved: false }, data).map(o => o.id), ["part", "service", "restored", order.id]);
});
