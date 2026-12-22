import { statusLabel } from "./types";
import { displayStatus } from "./workflow";
import {
  categoryTotals,
  dateBasisLabel,
  durationLabel,
  reportDate,
  reportTotals,
  reportPaymentTotals,
  paymentsInPeriod,
  categoryRevenue,
  reportNote,
  paymentPeriodNote,
  completionPeriodNote,
  type OrderFilters,
  type OrderResult,
} from "./orderReports";
import { createWorkbook, type Cell, type Sheet } from "./xlsx";
const currency = (cents: number | null): Cell => cents === null ? "Custo não informado" : ({
  value: cents / 100,
  style: "money",
});
const heading = (values: string[]): Cell[] =>
  values.map((value) => ({ value, style: "bold" }));
export function resultWorkbook(
  results: OrderResult[],
  filters: OrderFilters,
  search: string,
  company: string,
  mode: "detailed" | "compact" = "detailed",
  hourlyRate = 0,
) {
  const totals = reportTotals(results);
  const categories = categoryTotals(results, hourlyRate);
  const paymentBasis = filters.basis === "payment";
  const payment = reportPaymentTotals(results, filters);
  const summary: Cell[][] = [
    heading([paymentBasis ? "Recebimentos do período" : "Resultado das OS finalizadas"]),
    ...(paymentBasis ? [] : [
      ["Faturamento das OS", currency(totals.total)],
      ["Descontos integrais", currency(results.reduce((sum, r) => sum + r.itemDiscount, 0))],
      ["Descontos gerais", currency(results.reduce((sum, r) => sum + r.generalDiscount, 0))],
      ["Custo de peças", currency(categories.productCost)],
      ["Resultado estimado das peças antes das taxas", currency(categories.productResult)],
      ["Custo de mão de obra de terceiros", currency(categories.serviceCost)],
      ["Resultado estimado da mão de obra antes das taxas", currency(categories.serviceResult)],
      ["Valor da hora (R$)", hourlyRate > 0 ? currency(hourlyRate) : "Não informado"],
      ["Horas equivalentes de mão de obra", categories.hours ?? "Tarifa não informada"],
      ["Custos totais", currency(totals.cost)],
      ["Taxas operadora confirmadas", currency(results.reduce((sum,r)=>sum+r.operatorFees,0))],
      ["Taxas repassadas confirmadas", currency(results.reduce((sum,r)=>sum+r.passedFees,0))],
      ["Taxas suportadas nas vendas confirmadas", currency(totals.fees)],
      ["Lucro estimado total", currency(totals.result)],
    ]),
    ["Pago pelo cliente (total atual)", currency(payment.customerPaid)],
    ["Recebido bruto", currency(payment.gross)],
    ["Recebido líquido", currency(payment.net)],
    ["Principal recebido", currency(payment.principal)],
    ["Taxas da operadora nos recebimentos", currency(payment.operatorFees)],
    ["Taxas repassadas nos recebimentos", currency(payment.surcharge)],
    ["Taxas suportadas nos recebimentos", currency(payment.fees)],
    ["Juros recebidos", currency(payment.interest)],
    ["Saldo atual dos clientes", currency(payment.balance)],
    ["Cartão a liquidar (líquido)", currency(payment.pendingCard)],
  ];
  const header: Cell[][] = [
    heading([paymentBasis ? "Recebimentos das OS" : "Resultado estimado da OS", company]),
    [dateBasisLabel[filters.basis], `De ${reportDate(filters.from)} até ${reportDate(filters.to)}`],
    ["Situações", filters.statuses.map(s => statusLabel[s]).join(", ") || "Todas"],
    ...(filters.notApproved ? [["Itens da OS", "Somente OS com itens não aprovados"]] : []),
    ["Pesquisa", search || "Todas"],
    ["Critério", paymentBasis ? paymentPeriodNote : completionPeriodNote],
    ...(paymentBasis ? [] : [["Critério de resultado", reportNote]]),
    [], ...summary, [],
  ];
  const columns = [
    "OS", "Cliente", "Situação de recebimento",
    ...(paymentBasis ? [] : ["Faturamento OS", "Desconto integral", "Desconto geral", "Custos conhecidos", "Taxas suportadas confirmadas", "Lucro estimado", "Margem (%)"]),
    "Recebido bruto", "Recebido líquido", "Pago pelo cliente (total atual)", "Saldo cliente atual", "Cartão a liquidar", "Taxas suportadas nos recebimentos",
  ];
  const rows: Cell[][] = results.map(r => {
    const received = reportPaymentTotals([r], filters);
    return [
      r.order.number, r.order.customer_name, r.paymentStatus,
      ...(paymentBasis ? [] : [
        currency(r.total), currency(r.itemDiscount), currency(r.generalDiscount),
        currency(r.missingCost ? null : r.productCost + r.serviceCost),
        currency(r.fees), currency(r.result), r.margin === null ? "—" : Math.round(r.margin * 10000) / 100,
      ]),
      currency(received.gross), currency(received.net), currency(r.customerPaid), currency(r.balance),
      currency(r.pendingCard), currency(received.fees),
    ];
  });
  const totalRow: Cell[] = [
    "TOTAL", "", "",
    ...(paymentBasis ? [] : [
      currency(totals.total), currency(results.reduce((sum, r) => sum + r.itemDiscount, 0)),
      currency(results.reduce((sum, r) => sum + r.generalDiscount, 0)),
      currency(totals.cost), currency(totals.fees), currency(totals.result),
      results.some(r => r.missingCost) || !totals.total ? "—" : Math.round(totals.result / totals.total * 10000) / 100,
    ]),
    currency(payment.gross), currency(payment.net), currency(payment.customerPaid), currency(payment.balance), currency(payment.pendingCard), currency(payment.fees),
  ];
  const mainSheet: Sheet = {
    name: mode === "compact" ? "Totais por OS" : "Resumo",
    widths: [42, 32, 23, ...Array(columns.length - 3).fill(21)],
    rows: [...header, heading(columns), ...rows, totalRow],
  };
  if (mode === "compact") return createWorkbook([mainSheet]);

  // Full-order figures are references when the criterion is payment, and carry no period total.
  const references: Sheet = {
    name: "OS - valores integrais",
    widths: [14, 32, 16, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20, 20],
    rows: [
      heading(["Valores integrais das OS", "Referência: não somar entre períodos de recebimento"]),
      heading(["OS", "Cliente", "Placa", "Data finalização", "Venda bruta peças", "Venda bruta serviços", "Desconto integral", "Desconto geral", "Receita peças", "Receita serviços", "Custo peças", "Custo serviços", "Taxas suportadas", "Lucro estimado"]),
      ...results.map(r => [
        r.order.number, r.order.customer_name, r.order.plate, reportDate(r.order.completed_on),
        currency(r.productGross), currency(r.serviceGross), currency(r.itemDiscount), currency(r.generalDiscount),
        currency(categoryRevenue(r).products), currency(categoryRevenue(r).services),
        currency(r.missingCost ? null : r.productCost), currency(r.serviceCost), currency(r.fees), currency(r.result),
      ]),
    ],
  };
  const sheets: Sheet[] = [
    mainSheet, references,
    ...(["products", "services"] as const).map((kind) => ({
      name: kind === "products" ? "Peças" : "Serviços",
      widths: [12, 32, 14, 45, 12, 20, 20, 20, 20, 20, 20, 20, 14],
      rows: [
        heading([
          "OS",
          "Cliente",
          "Placa",
          "Descrição",
          "Quantidade",
          "Venda unitária",
          kind === "products"
            ? "Custo unitário com frete"
            : "Custo unitário de terceiros",
          "Venda bruta",
          "Desconto integral",
          "Venda após desconto do item",
          "Custo total",
          "Resultado antes do desconto geral e taxas",
          "Duração",
        ]),
        ...results.flatMap((r) =>
          r[kind].map((i) => [
            r.order.number,
            r.order.customer_name,
            r.order.plate,
            i.discounted ? i.name + " (Desconto integral)" : i.name,
            i.quantity,
            currency(i.price),
            currency(i.missingCost ? null : i.cost),
            currency(i.grossSale),
            currency(i.itemDiscount),
            currency(i.sale),
            currency(i.missingCost ? null : i.totalCost),
            currency(i.result),
            kind === "services" ? durationLabel(i.duration_seconds) : "—",
          ]),
        ),
      ],
    })),
    {
      name: "Pagamentos",
      widths: [12, 32, 14, 20, 20, 20, 20, 20, 20, 20],
      rows: [
        heading([
          "OS",
          "Cliente",
          "Crédito em caixa",
          "Forma",
          "Principal",
          "Valor bruto",
          "Taxa da operadora",
          "Taxa repassada",
          "Taxa suportada",
          "Valor líquido",
        ]),
        ...results.flatMap((r) =>
          paymentsInPeriod(r, filters).map((p) => [
            r.order.number,
            r.order.customer_name,
            reportDate(p.day),
            p.method || "—",
            currency(p.principal),
            currency(p.gross),
            currency(p.fee),
            currency(p.surcharge),
            currency(p.workshopFee),
            currency(p.net),
          ]),
        ),
        ["TOTAL", "", "", "", currency(payment.principal), currency(payment.gross), currency(payment.operatorFees), currency(payment.surcharge), currency(payment.fees), currency(payment.net)],
      ],
    },
  ];
  return createWorkbook(sheets);
}
export function downloadResults(
  results: OrderResult[],
  filters: OrderFilters,
  search: string,
  company: string,
  mode: "detailed" | "compact" = "detailed",
  hourlyRate = 0,
) {
  const bytes = resultWorkbook(results, filters, search, company, mode, hourlyRate);
  const url = URL.createObjectURL(
    new Blob([bytes as BlobPart], {
      type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    }),
  );
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `oficina-resultado-os-${mode}-${new Date().toISOString().slice(0, 10)}.xlsx`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
