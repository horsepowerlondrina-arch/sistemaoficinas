import { createWorkbook, type Cell } from "./xlsx";
import { missingCostNotice, type CategoryProfitReport } from "./categoryProfitReport";

const amount = (cents: number | null): Cell =>
  cents === null ? "Custo não informado" : { value: cents / 100, style: "money" };

export function categoryProfitWorkbook(report: CategoryProfitReport, company: string) {
  return createWorkbook([{
    name: report.kind === "product" ? "Peças" : "Serviços",
    widths: [32, 40, 20, 16, 24, 24, 24, 24, 24],
    rows: [
      [{ value: report.title, style: "bold" }, company],
      ["Período de finalização", report.from + " a " + report.to],
      ...(report.search ? [["Nome do item", report.search]] : []),
      ["Critério", report.explanation + (report.filterExplanation ? " " + report.filterExplanation : "")],
      ...(report.missingCostOrders ? [["Custos ausentes", missingCostNotice(report)]] : []),
      ...report.labels.map((label, index) => [label, amount(report.values[index])]),
      [],
      ["OS", "Item", "Desconto integral", report.headers[1], report.headers[2], "Venda unitária original", "Venda unitária após cortesia", report.headers[4], report.headers[5]],
      ...report.rows.map(({ order, item, first, cost, revenue, profit }) => [
        order.number, item.name, item.discounted ? "Sim" : "Não", item.quantity,
        amount(cost), amount(item.price), amount(item.discounted ? 0 : item.price),
        first ? amount(revenue) : "", first ? amount(profit) : "",
      ]),
      ["TOTAL", "", "", "", "", "", "", amount(report.values[0]), amount(report.values[2])],
    ],
  }]);
}

export function downloadCategoryProfitWorkbook(report: CategoryProfitReport, company: string) {
  const bytes = categoryProfitWorkbook(report, company);
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `lucro-${report.kind === "product" ? "pecas" : "servicos"}-${report.from}-${report.to}.xlsx`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
