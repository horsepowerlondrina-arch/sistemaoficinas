import { HORSE_POWER_EXTENSION_TENANT_ID } from "../../shared/horsePowerExtension";
import {can} from '../lib/userAccess';
import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Plus, Download, Filter, ChevronDown } from "lucide-react";
import { useApp } from "../lib/context";
import { money, statusLabel } from "../lib/types";
import { PageHeading } from "../components/ui";
import { PlateSearchBox } from "../components/PlatePhotoButton";
import { orderFilterStorageKey, readOrderFilterSearch, saveOrderFilterSearch } from "../lib/orderFilterSession";
import { OrderKanban } from "../components/OrderKanban";
import { OrderTable } from "../components/OrderTable";
import { OrderResultReport } from "../components/OrderResultReport";
import {
  dateBasisLabel,
  orderResult,
  reportPaymentTotals,
  finalizedReportOrders,
  selectReportOrders,
  type OrderFilters,
} from "../lib/orderReports";
export function Orders() {
  const { data, notify, session } = useApp();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const filterStorageKey = orderFilterStorageKey(session.tenant.id, session.user.id);
  const storedParams = new URLSearchParams(
    typeof sessionStorage === "undefined" ? "" : readOrderFilterSearch(sessionStorage, filterStorageKey),
  );
  const vehicleId = params.get("vehicle");
  const vehicle = vehicleId ? data.vehicles.find((entry) => entry.id === vehicleId) : undefined;
  const searchScope = vehicleId ? `${filterStorageKey}:vehicle:${vehicleId}` : filterStorageKey;
  const storedKeyword = storedParams.get("keyword") ?? "";
  storedParams.delete("keyword");
  const appliedParams = params.size ? params : storedParams;
  const appliedSearch = appliedParams.toString();
  const [keyword, setKeyword] = useState<{ key: string; value: string } | null>(null);
  const search = keyword?.key === searchScope ? keyword.value : vehicleId ? "" : storedKeyword;
  const setSearch = (value: string) => setKeyword({ key: searchScope, value });

  useEffect(() => {
    if (typeof sessionStorage === "undefined" || vehicleId) return;
    const saved = new URLSearchParams(appliedSearch);
    if (search) saved.set("keyword", search);
    saveOrderFilterSearch(sessionStorage, filterStorageKey, saved.toString());
  }, [filterStorageKey, appliedSearch, search, vehicleId]);
  const canReport = session.modules?.finance !== false && can(session, "finance.profit") && can(session, "finance.costs") && can(session, "finance.view") && session.access?.orderScope !== "assigned";
  const canListQuotes = session.role === "owner" || session.access?.profile === "mechanic";
  const view = appliedParams.get("view") === "kanban" ? "kanban" : "list";
  const statusOptions = [
    ...(canListQuotes ? ["quote", "awaiting_approval"] : []),
    "open", "working", "ready",
    ...(session.role === "owner" ? ["awaiting_payment"] : []),
    "completed", "cancelled",
  ];
  const status = appliedParams.get("status") || "active";
  const initialStatuses =
    status === "all"
      ? []
      : status === "active"
        ? [
            "open",
            "working",
            "ready",
            ...(canListQuotes ? ["quote", "awaiting_approval"] : []),
            ...(session.role === "owner" ? ["awaiting_payment"] : []),
          ]
        : status.split(",");
  const requestedBasis = appliedParams.get("basis");
  const filters: OrderFilters = {
    from: appliedParams.get("from") || "",
    to: appliedParams.get("to") || "",
    basis:
      requestedBasis === "completion"
        ? "completion"
        : requestedBasis === "payment" && canReport
          ? "payment"
          : "opening",
    statuses: initialStatuses,
    notApproved: appliedParams.get("notApproved") === "1",
  };
  const [draft, setDraft] = useState(filters);
  const filterKey = JSON.stringify(filters);
  useEffect(() => {
    setDraft(JSON.parse(filterKey) as OrderFilters);
  }, [filterKey]);
  const [showReport, setShowReport] = useState(false);
  const [exporting, setExporting] = useState(false);
  const orders = vehicleId ? data.orders.filter((order) => order.vehicle_id === vehicleId) : data.orders;
  const rows = selectReportOrders(orders, filters, data, search, canListQuotes);
  const financialRows = finalizedReportOrders(rows);
  const appliedFiltersCount =
    Number(filters.statuses.length > 0) +
    Number(!!filters.from || !!filters.to) +
    Number(filters.basis !== "opening") + Number(!!vehicleId) + Number(!!filters.notApproved);
  const results = showReport ? financialRows.map((o) => orderResult(o, data)) : [];
  const exportExcel = async (mode: "detailed" | "compact", hourlyRate: number) => {
    setExporting(true);
    try {
      const { downloadResults } = await import("../lib/reportWorkbook");
      downloadResults(
        financialRows.map((o) => orderResult(o, data)),
        filters,
        search,
        session.tenant.name,
        mode,
        hourlyRate,
      );
      notify("Relatório exportado em Excel.");
    } catch {
      notify("Não foi possível exportar o relatório. Tente novamente.");
    } finally {
      setExporting(false);
    }
  };
  return (
    <div className="orders-list-page">
      <PageHeading
        eyebrow="ATENDIMENTO"
        title="Ordens de Serviço"
        description="Uma única OS, do status Orçamento até a entrega."
        actions={can(session,"orders.edit") ? <>
          {canReport && <button className="button" onClick={() => setShowReport(true)} disabled={!financialRows.length}>
            <Download size={17} />Relatório PDF / Excel
          </button>}
          <button className="button primary" onClick={() => navigate("/ordens/nova?status=quote")}>
            <Plus size={18} />Nova Ordem de Serviço
          </button>
        </> : undefined}
      />
      <section className="panel">
        {vehicleId && (
          <div className="table-toolbar">
            <strong>Veículo: {vehicle?.plate || vehicle?.model || "Cadastro vinculado"}</strong>
            <button type="button" className="button small" onClick={() => {
              const next = new URLSearchParams(appliedParams);
              next.delete("vehicle");
              if (vehicleId) next.set("vehicle", vehicleId);
              setParams(next);
            }}>Remover filtro de veículo</button>
          </div>
        )}
        <div className="table-toolbar">
          <PlateSearchBox value={search} onChange={setSearch} placeholder="Buscar cliente, placa, OS, peça, serviço ou observação..." />
          <label className="order-view-picker">
            Exibir como
            <select value={view} onChange={(event) => {
              const next = new URLSearchParams(appliedParams);
              next.set("view", event.target.value);
              setParams(next, { replace: true });
            }}>
              <option value="list">Lista</option>
              <option value="kanban">Kanban</option>
            </select>
          </label>
        </div>
        <details className="order-filter-panel">
          <summary>
            <span className="order-filter-summary-label">
              <Filter size={16} />
              Filtros da consulta
              <small>{appliedFiltersCount} {appliedFiltersCount === 1 ? "filtro aplicado" : "filtros aplicados"}</small>
            </span>
            <ChevronDown size={17} aria-hidden="true" />
          </summary>
          <form
            className="order-report-filters"
            onSubmit={(e) => {
              e.preventDefault();
              if (draft.from && draft.to && draft.from > draft.to) {
                notify(
                  "A data inicial deve ser anterior ou igual à data final.",
                );
                return;
              }
              const next = new URLSearchParams({
                view,
                status: draft.statuses.length ? draft.statuses.join(",") : "all",
                basis: draft.basis,
                from: draft.from,
                to: draft.to,
              });
              if (draft.notApproved) next.set("notApproved", "1");
              if (vehicleId) next.set("vehicle", vehicleId);
              setParams(next);
            }}
          >
            <div className="report-filter-dates">
              <label className="field">
                <span>Filtrar período por</span>
                <select
                  value={draft.basis}
                  onChange={(e) =>
                    setDraft({
                      ...draft,
                      basis: e.target.value as OrderFilters["basis"],
                    })
                  }
                >
                  {Object.entries(dateBasisLabel)
                    .filter(
                      ([key]) => canReport || key !== "payment",
                    )
                    .map(([key, label]) => (
                      <option key={key} value={key}>
                        {label}
                      </option>
                    ))}
                </select>
              </label>
              <label className="field">
                <span>De</span>
                <input
                  type="date"
                  value={draft.from}
                  onChange={(e) => setDraft({ ...draft, from: e.target.value })}
                />
              </label>
              <label className="field">
                <span>Até</span>
                <input
                  type="date"
                  min={draft.from}
                  value={draft.to}
                  onChange={(e) => setDraft({ ...draft, to: e.target.value })}
                />
              </label>
            </div>
            <fieldset className="report-statuses">
              <legend>Status da OS</legend>
              <label>
                <input
                  type="checkbox"
                  checked={!draft.statuses.length}
                  onChange={() => setDraft({ ...draft, statuses: [] })}
                />{" "}
                Todas
              </label>
              {statusOptions.map((s) => (
                  <label key={s}>
                    <input
                      type="checkbox"
                      checked={draft.statuses.includes(s)}
                      onChange={(e) =>
                        setDraft({
                          ...draft,
                          statuses: e.target.checked
                            ? [...draft.statuses, s]
                            : draft.statuses.filter((v) => v !== s),
                        })
                      }
                    />
                    {statusLabel[s]}
                  </label>
                ))}
            </fieldset>
            <fieldset className="report-statuses order-filter-items">
              <legend>Itens da OS</legend>
              <label>
                <input
                  type="checkbox"
                  checked={!!draft.notApproved}
                  onChange={(e) => setDraft({ ...draft, notApproved: e.target.checked })}
                />
                Somente OS com itens não aprovados
              </label>
            </fieldset>
            <div className="report-actions">
              <button type="submit" className="button primary">
                Aplicar filtros
              </button>
              <button
                type="button"
                className="button"
                onClick={() => {
                  const cleared: OrderFilters = {
                    from: "",
                    to: "",
                    basis: "opening",
                    statuses: [],
                    notApproved: false,
                  };
                  setDraft(cleared);
                  setSearch("");
                  setParams({ status: "all", view });
                }}
              >
                Limpar filtros
              </button>
            </div>
            {filters.basis === "payment" && (
              <p className="report-explanation">
                Seleciona as OS com crédito em caixa no período. O relatório soma apenas os recebimentos do intervalo e apresenta os saldos atuais como referência.
              </p>
            )}
          </form>
        </details>
        {view === "kanban" ? (
          <OrderKanban
            orders={rows}
            statuses={statusOptions.filter((status) => !filters.statuses.length || filters.statuses.includes(status))}
            showValues={session.role === "owner"}
          />
        ) : <OrderTable orders={rows} />}
        <div className="panel-foot">
          <span>
            {rows.length} ordens de serviço
          </span>
          {session.role === "owner" && (
            <span>
              {filters.basis === "payment" ? "Recebido líquido no período" : "Total da consulta"}{" "}
              <strong>{money(filters.basis === "payment" ? reportPaymentTotals(financialRows.map(o => orderResult(o,data)), filters).net : rows.reduce((s, o) => s + o.total, 0))}</strong>
            </span>
          )}
        </div>
      </section>
      {showReport && canReport && (
        <OrderResultReport
          results={results}
          filters={filters}
          search={search}
          company={session.tenant.name}
          onClose={() => setShowReport(false)}
          initialHourlyRate={session.tenant.id === HORSE_POWER_EXTENSION_TENANT_ID ? 17000 : 0}
          onExcel={(mode, hourlyRate) => {
            if (!exporting) void exportExcel(mode, hourlyRate);
          }}
          exporting={exporting}
        />
      )}
    </div>
  );
}
