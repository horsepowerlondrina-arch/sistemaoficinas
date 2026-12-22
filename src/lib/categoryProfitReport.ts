import { itemNet } from "../../shared/orderItemDiscount";
import type { Order } from "./types";
import { hasMissingProductCost, revenueBreakdown, workshopDate } from "./workflow";

export type ProfitKind = "product" | "service";

const normalizeName = (value: string) =>
  value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim().replace(/\s+/g, " ");

export function categoryProfitReport(orders: Order[], kind: ProfitKind, from: string, to: string, search = "") {
  const parts = kind === "product";
  const keyword = normalizeName(search);
  const totals = revenueBreakdown(orders, from, to);
  const filteredTotals = { revenue: 0, cost: 0, profit: 0, missingCostOrders: 0 };
  const rows = orders.filter((order) =>
    order.status === "completed" && workshopDate(order.completed_on || "") >= from &&
    workshopDate(order.completed_on || "") <= to && order.items.some((item) => item.kind === kind && !item.not_approved)
  ).flatMap((order) => {
    const sum = revenueBreakdown([order], from, to);
    const categoryItems = order.items.filter((item) => item.kind === kind && !item.not_approved);
    const matchingItems = categoryItems.filter((item) => normalizeName(String(item.name || "")).includes(keyword));
    if (!matchingItems.length) return [];

    const categoryRevenue = parts ? sum.products : sum.services;
    const allItemsMatch = matchingItems.length === categoryItems.length;
    let revenue = categoryRevenue;
    let cost = parts ? sum.productCost : sum.serviceCost;
    let missingCost = parts && hasMissingProductCost(order);
    if (!allItemsMatch) {
      // Allocate the original category revenue across every item before filtering.
      // Cumulative rounding preserves the exact category total, including general discounts.
      const categorySale = categoryItems.reduce((total, item) => total + itemNet(item), 0);
      const selected = new Set(matchingItems);
      let cumulativeSale = 0;
      let previousRevenue = 0;
      revenue = 0;
      for (const item of categoryItems) {
        cumulativeSale += itemNet(item);
        const allocatedRevenue = categorySale ? Math.round(categoryRevenue * cumulativeSale / categorySale) : 0;
        if (selected.has(item)) revenue += allocatedRevenue - previousRevenue;
        previousRevenue = allocatedRevenue;
      }
      // A consolidated historical cost cannot identify the costs of a subset of parts.
      cost = matchingItems.reduce((total, item) => total + Number(item.cost || 0) * item.quantity, 0);
      missingCost = parts && matchingItems.some((item) => !(Number(item.cost) > 0));
    }

    const profit = missingCost ? null : revenue - cost;
    filteredTotals.revenue += revenue;
    filteredTotals.cost += cost;
    filteredTotals.profit += profit ?? 0;
    filteredTotals.missingCostOrders += missingCost ? 1 : 0;
    return matchingItems.map((item, index) => ({
      order, item, first: index === 0,
      cost: parts && !(Number(item.cost) > 0) ? null : Number(item.cost || 0),
      revenue, profit,
    }));
  });
  return {
    kind, from, to, rows, search: search.trim(),
    title: parts ? "Lucro das peças" : "Lucro dos serviços",
    labels: parts ? ["Faturamento de peças", "Custo das peças", "Lucro bruto das peças"] :
      ["Faturamento de serviços", "Custos dos serviços", "Lucro bruto dos serviços"],
    values: keyword ? [filteredTotals.revenue, filteredTotals.cost, filteredTotals.profit] :
      parts ? [totals.products, totals.productCost, totals.productProfit] :
        [totals.services, totals.serviceCost, totals.serviceProfit],
    missingCostOrders: keyword ? filteredTotals.missingCostOrders : parts ? totals.missingCostOrders : 0,
    explanation: parts
      ? "O custo inclui o frete informado no lançamento. Lucro bruto antes de taxas de cartão e despesas fixas; inclui vendas ainda a receber."
      : "O relatório usa o custo registrado na OS, inclusive de serviços próprios quando informado. Não inclui taxas de cartão, mão de obra interna sem custo registrado ou despesas fixas; inclui vendas ainda a receber.",
    filterExplanation: keyword ? "Totais dos itens encontrados, com desconto geral proporcional à venda original." +
      (parts ? " Custos históricos consolidados são usados quando todas as peças da OS correspondem à busca." : "") : "",
    headers: [parts ? "OS / peça" : "OS / serviço", "Quantidade", parts ? "Custo unitário com frete" : "Custo unitário registrado",
      "Venda unitária", parts ? "Receita de peças / OS" : "Receita de serviços / OS", "Lucro bruto / OS"],
  };
}
export type CategoryProfitReport = ReturnType<typeof categoryProfitReport>;

export function missingCostNotice(report: CategoryProfitReport) {
  return report.missingCostOrders > 0
    ? report.search
      ? `${report.missingCostOrders} OS com custo de peças selecionadas não informado. A receita permanece no faturamento, mas o lucro dessas peças não foi calculado.`
      : `${report.missingCostOrders} OS com custo de peças não informado. A receita permanece no faturamento, mas essas OS não entram no total de lucro até preencher todos os custos das peças.`
    : "";
}
