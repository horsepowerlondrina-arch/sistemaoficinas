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
  reportPaymentTotals,
  paymentsInPeriod,
  categoryRevenue,
  reportNote,
  paymentPeriodNote,
  completionPeriodNote,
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
  const paymentBasis = filters.basis === "payment";
  const receipts = reportPaymentTotals(results, filters);
  return (
    <div className="os-result-content">
      <h1>{paymentBasis ? "Recebimentos das OS" : "Resultado estimado das OS"} · {mode === "compact" ? "compacto" : "detalhado"}</h1>
      <p>{company}</p>
      <p>
        {dateBasisLabel[filters.basis]}:{" "}
        {filters.from ? reportDate(filters.from) : "sem início"} até{" "}
        {filters.to ? reportDate(filters.to) : "sem fim"}. Situações:{" "}
        {filters.statuses.map((s) => statusLabel[s]).join(", ") || "todas"}.
        {filters.notApproved && " Somente OS com itens não aprovados."}
        {search && ` Pesquisa: ${search}.`}
      </p>
      {!paymentBasis && missing > 0 && <p>{missing} OS com custo de peças não informado, excluídas do total de resultado e da margem. Custos apresentados são parciais.</p>}
      <p className="report-explanation">{paymentBasis ? paymentPeriodNote : completionPeriodNote}</p>
      <div className="report-summary os-category-summary">
        <span>Número de OS <b>{results.length}</b></span>
        {!paymentBasis && <>
          <span>Faturamento das OS <b>{money(totals.total)}</b></span>
          <span>Descontos integrais <b>{money(results.reduce((sum, r) => sum + r.itemDiscount, 0))}</b></span>
          <span>Descontos gerais <b>{money(results.reduce((sum, r) => sum + r.generalDiscount, 0))}</b></span>
          <span>Custo de peças <b>{money(categories.productCost)}</b></span>
          <span>Custo de serviços <b>{money(categories.serviceCost)}</b></span>
          <span>Resultado peças antes das taxas <b>{categories.productResult === null ? "Custo não informado" : money(categories.productResult)}</b></span>
          <span>Resultado serviços antes das taxas <b>{money(categories.serviceResult)}</b></span>
          <span>Horas equivalentes <b>{categories.hours === null ? "Tarifa não informada" : categories.hours.toLocaleString("pt-BR", { minimumFractionDigits: 2 }) + " h"}</b></span>
          <span>Custos totais <b>{money(totals.cost)}</b></span>
          <span>Taxas operadora confirmadas <b>{money(results.reduce((sum,r)=>sum+r.operatorFees,0))}</b></span>
          <span>Taxas repassadas confirmadas <b>{money(results.reduce((sum,r)=>sum+r.passedFees,0))}</b></span>
          <span>Taxas suportadas (vendas confirmadas) <b>{money(totals.fees)}</b></span>
          <span>Lucro estimado total <b>{money(totals.result)}</b></span>
        </>}
        <span>Pago pelo cliente (total atual) <b>{money(receipts.customerPaid)}</b></span>
        <span>Principal recebido <b>{money(receipts.principal)}</b></span>
        <span>Recebido bruto {paymentBasis ? "no período" : ""} <b>{money(receipts.gross)}</b></span>
        <span>Recebido líquido {paymentBasis ? "no período" : ""} <b>{money(receipts.net)}</b></span>
        <span>Taxas da operadora nos recebimentos <b>{money(receipts.operatorFees)}</b></span>
        <span>Taxas repassadas nos recebimentos <b>{money(receipts.surcharge)}</b></span>
        <span>Taxas suportadas nos recebimentos <b>{money(receipts.fees)}</b></span>
        <span>Juros recebidos <b>{money(receipts.interest)}</b></span>
        <span>Saldo atual dos clientes <b>{money(receipts.balance)}</b></span>
        <span>Cartão a liquidar (líquido) <b>{money(receipts.pendingCard)}</b></span>
      </div>
      {!paymentBasis && <p className="report-explanation">{reportNote} Resultados por categoria incluem o desconto geral proporcional, antes das taxas. {hourlyRate > 0 && `Horas equivalentes = resultado dos serviços ÷ ${money(hourlyRate)}/h.`}</p>}
      {mode === "compact" ? (
        <>
          {!paymentBasis && <section>
            <h3>Faturamento e resultado</h3>
            <div className="report-table-scroll">
              <table className="os-report-compact">
                <thead><tr><th>OS</th><th>Faturamento</th><th>Desconto total</th><th>Custos</th><th>Taxas suportadas</th><th>Lucro estimado</th><th>Margem</th></tr></thead>
                <tbody>{results.map(r => <tr key={r.order.id}>
                  <td>{r.order.number}</td><td>{money(r.total)}</td><td>{money(r.discount)}</td>
                  <td>{r.missingCost ? "Não informado" : money(r.productCost + r.serviceCost)}</td>
                  <td>{money(r.fees)}</td><td>{r.result === null ? "Não informado" : money(r.result)}</td>
                  <td>{r.margin === null ? "—" : `${(r.margin * 100).toLocaleString("pt-BR", {maximumFractionDigits:2})}%`}</td>
                </tr>)}</tbody>
              </table>
            </div>
          </section>}
          <section>
            <h3>Recebimentos e saldos {paymentBasis ? "(período selecionado)" : ""}</h3>
            <div className="report-table-scroll">
              <table className="os-report-compact">
                <thead><tr><th>OS</th><th>Recebimento</th><th>Recebido bruto</th><th>Recebido líquido</th><th>Pago pelo cliente</th><th>Saldo cliente</th><th>Cartão a liquidar</th>{paymentBasis && <th>Taxa suportada</th>}</tr></thead>
                <tbody>
                  {results.map(r => {
                    const received = reportPaymentTotals([r], filters);
                    return <tr key={r.order.id}>
                      <td>{r.order.number}</td><td>{r.paymentStatus}</td>
                      <td>{money(received.gross)}</td><td>{money(received.net)}</td><td>{money(r.customerPaid)}</td>
                      <td>{money(r.balance)}</td><td>{money(r.pendingCard)}</td>{paymentBasis && <td>{money(received.fees)}</td>}
                    </tr>;
                  })}
                </tbody>
              </table>
            </div>
          </section>
        </>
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
          <div className="report-summary os-payment-reference">
            <span>Recebimento <b>{r.paymentStatus}</b></span>
            <span>Total cobrado <b>{money(r.amountToCharge)}</b></span>
            <span>Pago pelo cliente (total) <b>{money(r.customerPaid)}</b></span>
            <span>Saldo atual do cliente <b>{money(r.balance)}</b></span>
            <span>Cartão a liquidar (líquido) <b>{money(r.pendingCard)}</b></span>
          </div>
          {paymentBasis && <p className="report-explanation">Itens, custos e resultado integral da OS apresentados como referência, fora dos totais de recebimento do período.</p>}
          {(["products", "services"] as const).map((kind) => (
            <section key={kind}>
              <h3>{kind === "products" ? "Peças" : "Serviços"} · OS {r.order.number}</h3>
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
          <p>Receita de peças após todos os descontos: {money(categoryRevenue(r).products)} · Receita de serviços: {money(categoryRevenue(r).services)}</p>
          <div className="os-payment-report-block">
          <h3>Recebimentos {paymentBasis ? "no período" : "creditados"} · OS {r.order.number}</h3>
          <div className="report-table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Forma</th>
                  <th>Valor bruto</th>
                  <th>Taxa da operadora</th>
                  <th>Taxa repassada</th>
                  <th>Taxa suportada</th>
                  <th>Valor líquido</th>
                </tr>
              </thead>
              <tbody>
                {paymentsInPeriod(r, filters).map((p) => (
                  <tr key={p.id}>
                    <td>{reportDate(p.day)}</td>
                    <td>{p.method}</td>
                    <td>{money(p.gross)}</td>
                    <td>{money(p.fee)}</td>
                    <td>{money(p.surcharge)}</td>
                    <td>{money(p.workshopFee)}</td>
                    <td>{money(p.net)}</td>
                  </tr>
                ))}
                {!paymentsInPeriod(r, filters).length && (
                  <tr>
                    <td colSpan={7}>{r.pendingCard > 0 ? "Cartão confirmado, aguardando liquidação." : "Nenhum recebimento creditado" + (paymentBasis ? " no período." : ".")}</td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
          <div className="report-summary">
            <span>Recebido bruto <b>{money(reportPaymentTotals([r],filters).gross)}</b></span>
            <span>Recebido líquido <b>{money(reportPaymentTotals([r],filters).net)}</b></span>
            <span>Taxas repassadas confirmadas <b>{money(r.passedFees)}</b></span>
            <span>Juros recebidos <b>{money(reportPaymentTotals([r],filters).interest)}</b></span>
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
              Taxas suportadas confirmadas <b>{money(r.fees)}</b>
            </span>
            <span>
              Lucro estimado da OS <b>{r.result === null ? "Custo não informado" : money(r.result)}</b>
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
