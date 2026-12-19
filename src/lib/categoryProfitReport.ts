import type { Order } from "./types";
import { hasMissingProductCost, revenueBreakdown, workshopDate } from "./workflow";

export type ProfitKind = "product" | "service";

export function categoryProfitReport(orders: Order[], kind: ProfitKind, from: string, to: string) {
  const parts = kind === "product";
  const totals = revenueBreakdown(orders, from, to);
  const rows = orders.filter((order) =>
    order.status === "completed" && workshopDate(order.completed_on || "") >= from &&
    workshopDate(order.completed_on || "") <= to && order.items.some((item) => item.kind === kind)
  ).flatMap((order) => {
    const sum = revenueBreakdown([order], from, to);
    return order.items.filter((item) => item.kind === kind).map((item, index) => ({
      order, item, first: index === 0,
      cost: parts && !(Number(item.cost) > 0) ? null : Number(item.cost || 0),
      revenue: parts ? sum.products : sum.services,
      profit: parts && hasMissingProductCost(order) ? null : parts ? sum.productProfit : sum.serviceProfit,
    }));
  });
  return {
    kind, from, to, rows,
    title: parts ? "Lucro das peças" : "Lucro dos serviços",
    labels: parts ? ["Faturamento de peças", "Custo das peças", "Lucro bruto das peças"] :
      ["Faturamento de serviços", "Custos dos serviços", "Lucro bruto dos serviços"],
    values: parts ? [totals.products, totals.productCost, totals.productProfit] :
      [totals.services, totals.serviceCost, totals.serviceProfit],
    missingCostOrders: parts ? totals.missingCostOrders : 0,
    explanation: parts
      ? "O custo inclui o frete informado no lançamento. Lucro bruto antes de taxas de cartão e despesas fixas; inclui vendas ainda a receber."
      : "O relatório usa o custo registrado na OS, inclusive de serviços próprios quando informado. Não inclui taxas de cartão, mão de obra interna sem custo registrado ou despesas fixas; inclui vendas ainda a receber.",
    headers: [parts ? "OS / peça" : "OS / serviço", "Quantidade", parts ? "Custo unitário com frete" : "Custo unitário registrado",
      "Venda unitária", parts ? "Receita de peças / OS" : "Receita de serviços / OS", "Lucro bruto / OS"],
  };
}
export type CategoryProfitReport = ReturnType<typeof categoryProfitReport>;

export function missingCostNotice(report: CategoryProfitReport) {
  return report.missingCostOrders > 0
    ? `${report.missingCostOrders} OS com custo de peças não informado. A receita permanece no faturamento, mas essas OS não entram no total de lucro até preencher todos os custos das peças.`
    : "";
}
