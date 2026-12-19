import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Link } from "react-router-dom";
import { Package, Wallet } from "lucide-react";
import { useApp } from "../lib/context";
import { money, today } from "../lib/types";
import { reportDate } from "../lib/orderReports";
import { categoryProfitReport, missingCostNotice, type CategoryProfitReport, type ProfitKind } from "../lib/categoryProfitReport";
import { PageHeading, Stat, Field, Empty, Modal } from "../components/ui";
import { FinanceNav } from "./Expenses";

function ProfitTable({ report, links = false }: { report: CategoryProfitReport; links?: boolean }) {
  if (!report.rows.length) return <Empty title={report.search ? "Nenhum item encontrado no período" : report.kind === "product" ? "Nenhuma venda de peças no período" : "Nenhuma venda de serviços no período"} />;
  return <div className={links ? "table-scroll" : "report-table-scroll"}>
    <table>
      <thead><tr>{report.headers.map((header) => <th key={header}>{header}</th>)}</tr></thead>
      <tbody>{report.rows.map(({ order, item, first, cost, revenue, profit }) => (
        <tr key={order.id + item.id}>
          <td>
            {links ? <Link to={`/ordens/${order.id}`}>OS #{order.number}</Link> : <>OS #{order.number}</>}
            <small>{item.discounted ? <><s>{item.name}</s> (Desconto integral)</> : item.name}</small>
          </td>
          <td>{item.quantity}</td>
          <td>{cost === null ? "Custo não informado" : money(cost)}</td>
          <td>{item.discounted ? <><s>{money(item.price)}</s> {money(0)}</> : money(item.price)}</td>
          <td>{first ? money(revenue) : "—"}</td>
          <td>{first ? profit === null ? "Custo não informado" : money(profit) : "—"}</td>
        </tr>
      ))}</tbody>
    </table>
  </div>;
}

function ProfitDocument({ report, company }: { report: CategoryProfitReport; company: string }) {
  return <div className="os-result-content gain-report-content">
    <h1>{report.title}</h1>
    <p>{company} · Finalização: {reportDate(report.from)} a {reportDate(report.to)}</p>
    {report.search && <p>Nome do item: {report.search}</p>}
    <div className="report-summary">{report.labels.map((label, index) =>
      <span key={label}>{label}<b>{money(report.values[index])}</b></span>
    )}</div>
    <p className="report-explanation">{report.explanation} {report.filterExplanation}</p>
    {report.missingCostOrders > 0 && <p>{missingCostNotice(report)}</p>}
    <ProfitTable report={report} />
  </div>;
}

export function CategoryProfit({ kind }: { kind: ProfitKind }) {
  const { data, session, notify } = useApp();
  const [from, setFrom] = useState(today().slice(0, 7) + "-01");
  const [to, setTo] = useState(today());
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState(false);
  const [exporting, setExporting] = useState(false);
  const report = categoryProfitReport(data.orders, kind, from, to, search);
  const parts = kind === "product";
  const valid = Boolean(from && to && from <= to);
  useEffect(() => {
    if (!open) return;
    document.body.classList.add("printing-os-results");
    return () => document.body.classList.remove("printing-os-results");
  }, [open]);
  const exportExcel = async () => {
    setExporting(true);
    try {
      const { downloadCategoryProfitWorkbook } = await import("../lib/categoryProfitWorkbook");
      downloadCategoryProfitWorkbook(report, session.tenant.name);
      notify("Relatório exportado em Excel.");
    } catch {
      notify("Não foi possível exportar o relatório.");
    } finally {
      setExporting(false);
    }
  };
  return <>
    <FinanceNav />
    <PageHeading title={report.title} description={parts
      ? "Vendas das OS finalizadas, com desconto proporcional e custo registrado no atendimento."
      : "Serviços das OS finalizadas, com desconto proporcional e custos dos serviços registrados no atendimento."} />
    <div className="stats-grid three">
      {report.labels.map((label, index) => <Stat key={label} label={label} value={money(report.values[index])}
        detail={parts && index === 1 ? "Somente custos registrados" : parts && index === 2
          ? `${report.missingCostOrders} OS com custo não informado fora do lucro` : "OS finalizadas no período"}
        icon={index === 0 ? <Package /> : <Wallet />} />)}
    </div>
    <section className="panel work-order-section">
      {report.missingCostOrders > 0 && <p role="status">{missingCostNotice(report)}</p>}
      <div className="report-filter-dates">
        <Field label="Finalizadas de"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="Até"><input type="date" min={from} value={to} onChange={(e) => setTo(e.target.value)} /></Field>
        <Field label={parts ? "Nome da peça" : "Nome do serviço"}>
          <input type="search" placeholder={parts ? "Buscar peça..." : "Buscar serviço..."} value={search} onChange={(e) => setSearch(e.target.value)} />
        </Field>
      </div>
      <div className="report-actions">
        <button className="button" type="button" disabled={!valid} onClick={() => setOpen(true)}>Relatório / PDF</button>
        <button className="button" type="button" disabled={!valid || exporting} onClick={() => void exportExcel()}>Baixar Excel</button>
      </div>
      <p className="muted">{report.explanation} {report.filterExplanation}</p>
      <ProfitTable report={report} links />
    </section>
    {open && <>
      <Modal wide title={report.title} onClose={() => setOpen(false)}>
        <div className="modal-body">
          <div className="report-actions">
            <button className="button primary" onClick={() => window.print()}>Imprimir / salvar PDF</button>
            <button className="button" disabled={exporting} onClick={() => void exportExcel()}>Baixar Excel (.xlsx)</button>
          </div>
          <ProfitDocument report={report} company={session.tenant.name} />
        </div>
      </Modal>
      {createPortal(<div className="os-results-print"><ProfitDocument report={report} company={session.tenant.name} /></div>, document.body)}
    </>}
  </>;
}
