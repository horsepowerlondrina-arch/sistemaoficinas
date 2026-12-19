import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { NumericInput } from "./NumericInput";
import { Modal } from "./ui";
import { money, statusLabel } from "../lib/types";
import { displayStatus } from "../lib/workflow";
import {
  categoryTotals,
  dateBasisLabel,
  durationLabel,
  reportDate,
  reportTotals,
  type OrderFilters,
  type OrderResult,
} from "../lib/orderReports";

function ReportContent({
  results,
  filters,
  search,
  company,
  mode,
  hourlyRate,
}: {
  results: OrderResult[];
  filters: OrderFilters;
  search: string;
  company: string;
  hourlyRate: number;
  mode: "detailed" | "compact";
}) {
  const totals = reportTotals(results);
  const categories = categoryTotals(results, hourlyRate);
  const missing = results.filter((r) => r.missingCost).length;
  return (
    <div className="os-result-content">
      <h1>Resultado estimado da OS · {mode === "compact" ? "compacto" : "detalhado"}</h1>
      <p>{company}</p>
      <p>
        {dateBasisLabel[filters.basis]}:{" "}
        {filters.from ? reportDate(filters.from) : "sem início"} até{" "}
        {filters.to ? reportDate(filters.to) : "sem fim"}. Situações:{" "}
        {filters.statuses.map((s) => statusLabel[s]).join(", ") || "todas"}.
        {search && ` Pesquisa: ${search}.`}
      </p>
      {missing > 0 && <p>{missing} OS com custo de peças não informado, excluídas do total de resultado. Custos apresentados são parciais.</p>}
      <div className="report-summary os-category-summary">
        <span>Número de OS <b>{results.length}</b></span>
        <span>Valor das OS <b>{money(totals.total)}</b></span>
        <span>Descontos <b>{money(results.reduce((sum, r) => sum + r.discount, 0))}</b></span>
        <span>Custo de peças <b>{money(categories.productCost)}</b></span>
        <span>Custo terceiros <b>{money(categories.serviceCost)}</b></span>
        <span>Resultado peças <b>{categories.productResult === null ? "Custo não informado" : money(categories.productResult)}</b></span>
        <span>Resultado mão de obra / horas
          <b>{money(categories.serviceResult)} / {categories.hours === null ? "Tarifa não informada" : categories.hours.toLocaleString("pt-BR", { minimumFractionDigits: 2 }) + "\u00a0h"}</b>
        </span>
        <span>Custos totais <b>{money(totals.cost)}</b></span>
        <span>Taxas realizadas <b>{money(totals.fees)}</b></span>
        <span>Resultado total <b>{money(totals.result)}</b></span>
      </div>
      <p>
        Resultados por categoria após descontos integrais dos itens, antes do desconto geral e taxas. A taxa do cartão entra na venda confirmada, mesmo antes do crédito em conta.
        {hourlyRate > 0 && ` Horas equivalentes = resultado da mão de obra ÷ ${money(hourlyRate)}/h.`}
      </p>
      {mode === "compact" ? (
        <div className="report-table-scroll">
          <table>
            <thead><tr><th>OS</th><th>Valor da OS</th><th>Custos conhecidos</th><th>Taxas realizadas</th><th>Resultado estimado</th><th>Margem</th></tr></thead>
            <tbody>
              {results.map((r) => <tr key={r.order.id}>
                <td>{r.order.number}</td>
                <td>{money(r.total)}</td>
                <td>{r.missingCost ? "Custo não informado" : money(r.productCost + r.serviceCost)}</td>
                <td>{money(r.fees)}</td>
                <td>{r.result === null ? "Custo não informado" : money(r.result)}</td>
                <td>{r.margin === null ? "—" : `${(r.margin * 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`}</td>
              </tr>)}
            </tbody>
          </table>
        </div>
      ) : results.map((r) => (
        <article className="os-result-order" key={r.order.id}>
          <h2>
            OS {r.order.number} · {r.order.customer_name}
          </h2>
          <p>
            {r.order.plate} · {statusLabel[displayStatus(r.order)]} · Abertura:{" "}
            {reportDate(r.order.entered_on)} · Finalização:{" "}
            {reportDate(r.order.completed_on)}
          </p>
          {(["products", "services"] as const).map((kind) => (
            <section key={kind}>
              <h3>{kind === "products" ? "Peças" : "Serviços"}</h3>
              <div className="report-table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>Descrição</th>
                      <th>Qtd.</th>
                      {kind === "services" && <th>Duração</th>}
                      <th>Venda unit.</th>
                      <th>
                        {kind === "products"
                          ? "Custo unit. com frete"
                          : "Custo unit. de terceiros"}
                      </th>
                      <th>Venda total</th>
                      <th>Custo total</th>
                      <th>Resultado*</th>
                    </tr>
                  </thead>
                  <tbody>
                    {r[kind].map((i) => (
                      <tr key={i.id}>
                        <td>{i.discounted ? <><s>{i.name}</s> (Desconto integral)</> : i.name}</td>
                        <td>{i.quantity}</td>
                        {kind === "services" && (
                          <td>{durationLabel(i.duration_seconds)}</td>
                        )}
                        <td>{money(i.price)}</td>
                        <td>{i.missingCost ? "Custo não informado" : money(i.cost)}</td>
                        <td>{i.discounted ? <><s>{money(i.grossSale)}</s> {money(i.sale)}</> : money(i.sale)}</td>
                        <td>{i.missingCost ? "Custo não informado" : money(i.totalCost)}</td>
                        <td>{i.result === null ? "Custo não informado" : money(i.result)}</td>
                      </tr>
                    ))}
                    {!r[kind].length && (
                      <tr>
                        <td colSpan={kind === "services" ? 8 : 7}>
                          Nenhum item.
                        </td>
                      </tr>
                    )}
                  </tbody>
                  <tfoot>
                    <tr>
                      <th colSpan={kind === "services" ? 5 : 4}>Subtotal</th>
                      <th>
                        {money(
                          kind === "products" ? r.productSale : r.serviceSale,
                        )}
                      </th>
                      <th>
                        {kind === "products" && r.missingCost ? "Custo não informado" : money(kind === "products" ? r.productCost : r.serviceCost)}
                      </th>
                      <th>
                        {kind === "products" && r.missingCost ? "Custo não informado" : money(kind === "products" ? r.productSale - r.productCost : r.serviceSale - r.serviceCost)}
                      </th>
                    </tr>
                  </tfoot>
                </table>
              </div>
            </section>
          ))}
          <p>* Após desconto integral do item, antes do desconto geral e das taxas.</p>
          <h3>Pagamentos realizados</h3>
          <div className="report-table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Forma</th>
                  <th>Valor bruto</th>
                  <th>Taxa</th>
                  <th>Valor líquido</th>
                </tr>
              </thead>
              <tbody>
                {r.payments.map((p) => (
                  <tr key={p.id}>
                    <td>{reportDate(p.day)}</td>
                    <td>{p.method}</td>
                    <td>{money(p.gross)}</td>
                    <td>{money(p.fee)}</td>
                    <td>{money(p.net)}</td>
                  </tr>
                ))}
                {!r.payments.length && (
                  <tr>
                    <td colSpan={5}>Nenhum pagamento realizado.</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="report-summary">
            <span>
              Desconto total <b>{money(r.discount)}</b>
            </span>
            <span>
              Valor da OS <b>{money(r.total)}</b>
            </span>
            <span>
              Custos <b>{r.missingCost ? "Custo de peças não informado" : money(r.productCost + r.serviceCost)}</b>
            </span>
            <span>
              Taxas realizadas <b>{money(r.fees)}</b>
            </span>
            <span>
              Resultado estimado <b>{r.result === null ? "Custo não informado" : money(r.result)}</b>
            </span>
            <span>
              Margem estimada{" "}
              <b>
                {r.margin === null
                  ? "—"
                  : `${(r.margin * 100).toLocaleString("pt-BR", { maximumFractionDigits: 2 })}%`}
              </b>
            </span>
          </div>
        </article>
      ))}
    </div>
  );
}
export function OrderResultReport(props: {
  results: OrderResult[];
  filters: OrderFilters;
  search: string;
  company: string;
  onClose: () => void;
  initialHourlyRate: number;
  onExcel: (mode: "detailed" | "compact", hourlyRate: number) => void;
  exporting: boolean;
}) {
  const [hourlyRate, setHourlyRate] = useState(props.initialHourlyRate);
  const [mode, setMode] = useState<"detailed" | "compact">("detailed");
  useEffect(() => {
    document.body.classList.add("printing-os-results");
    return () => document.body.classList.remove("printing-os-results");
  }, []);
  return (
    <>
      <Modal
        wide
        title="Relatório das OS selecionadas"
        description="Confira os detalhes e escolha como salvar o relatório."
        onClose={props.onClose}
      >
        <div className="modal-body">
          <div className="report-actions">
            <label><input type="radio" name="report-mode" checked={mode === "detailed"} onChange={() => setMode("detailed")} /> Detalhado</label>
            <label><input type="radio" name="report-mode" checked={mode === "compact"} onChange={() => setMode("compact")} /> Compacto</label>
            <label>Valor da hora (R$)
              <NumericInput min={0} step="0.01" value={hourlyRate / 100}
                onChange={(event) => setHourlyRate(Math.max(0, Math.round(Number(event.target.value) * 100)))} />
            </label>
            <button className="button primary" onClick={() => window.print()}>
              Imprimir / salvar PDF
            </button>
            <button
              className="button"
              onClick={() => props.onExcel(mode, hourlyRate)}
              disabled={props.exporting}
            >
              {props.exporting ? "Gerando Excel..." : "Baixar Excel (.xlsx)"}
            </button>
          </div>
          <ReportContent {...props} mode={mode} hourlyRate={hourlyRate} />
        </div>
      </Modal>
      {createPortal(
        <div className="os-results-print">
          <ReportContent {...props} mode={mode} hourlyRate={hourlyRate} />
        </div>,
        document.body,
      )}
    </>
  );
}
