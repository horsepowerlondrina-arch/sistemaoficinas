import type { gainReport } from "./gainReports";
type ReturnTypeOfGainReport = ReturnType<typeof gainReport>;
import { createWorkbook, type Cell } from "./xlsx";

const amount = (cents: number | null): Cell =>
  cents === null ? "Custo não informado" : { value: cents / 100, style: "money" };

export function gainWorkbook(report: ReturnTypeOfGainReport, company: string) {
  const kindLabel = { products: "Peças", services: "Serviços", both: "Peças e serviços" }[report.filters.kind];
  return createWorkbook([{
    name: "Ganhos",
    widths: [14, 18, 32, 18, 18, 18, ...(report.fullOrder ? [23,23,23] : [])],
    rows: [
      [{ value: "Lucro bruto por período", style: "bold" }, company],
      ["Período", report.filters.from + " a " + report.filters.to],
      ["Tipo", kindLabel],
      ["Critério", "Data de finalização da OS"],
      ["Observação", "Faturamento pela finalização, incluindo OS ainda a receber. Lucro bruto após descontos integrais e gerais, menos custos registrados. Não inclui taxas de cartão, mão de obra interna, impostos ou despesas gerais."],
      ["Custos ausentes", report.totals.missingCostOrders + " OS excluídas do total de lucro e custo"],
      ...(report.fullOrder ? [
        ["Recebimentos e resultado integral das OS", "Sem rateio entre peças e serviços"],
        ["Recebido líquido", amount(report.fullOrder.net)],
        ["Saldo cliente atual", amount(report.fullOrder.balance)],
        ["Cartão a liquidar", amount(report.fullOrder.pendingCard)],
        ["Taxas suportadas confirmadas", amount(report.fullOrder.fees)],
        ["Lucro estimado de toda a OS", amount(report.fullOrder.result)],
      ] : []),
      [],
      ["OS", "Finalização", "Cliente", "Venda", "Custo", "Lucro bruto", ...(report.fullOrder ? ["Recebido líquido da OS", "Saldo cliente", "Cartão a liquidar"] : [])],
      ...report.rows.map((row) => [
        row.order.number, row.day, row.order.customer_name,
        amount(row.sale), amount(row.missingCost ? null : row.cost), amount(row.profit),
        ...(row.financial ? [amount(row.financial.payments.reduce((sum,p)=>sum+p.net,0)), amount(row.financial.balance), amount(row.financial.pendingCard)] : []),
      ]),
      ["TOTAL", "", "", amount(report.totals.sale), amount(report.totals.cost), amount(report.totals.profit), ...(report.fullOrder ? [amount(report.fullOrder.net), amount(report.fullOrder.balance), amount(report.fullOrder.pendingCard)] : [])],
    ],
  }]);
}

export function downloadGainWorkbook(report: ReturnTypeOfGainReport, company: string) {
  const bytes = gainWorkbook(report, company);
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], {
    type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `oficina-ganhos-${report.filters.kind}-${report.filters.from}-${report.filters.to}.xlsx`;
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
