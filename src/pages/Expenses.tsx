import { cashExpenseCategories } from "../../shared/cashCategories";
import { PayableOrderField } from "../components/CashMovementForm";
import { expenseAppliesToMonth } from "../../shared/expensePlanning";
import { NumericInput } from "../components/NumericInput";
import { useEffect, useState } from "react";
import { NavLink, Link, useSearchParams } from "react-router-dom";
import {
  Plus,
  ArrowDownLeft,
  ArrowUpRight,
  Wallet,
  CalendarDays,
} from "lucide-react";
import { api, send } from "../lib/api";
import { money, today, type Entity } from "../lib/types";
import { useApp } from "../lib/context";
import { canOpenPath } from "../lib/userAccess";
import {
  PageHeading,
  Field,
  Modal,
  Empty,
  Stat,
  SearchBox,
} from "../components/ui";
export function FinanceNav() {
  const { session } = useApp();
  const links = [
    ["/financeiro", "Contas a pagar"], ["/financeiro/receber", "Contas a receber"],
    ["/financeiro/caixa", "Caixa"], ["/financeiro/pecas", "Lucro das peças"],
    ["/financeiro/servicos", "Lucro dos serviços"], ["/financeiro/ganhos", "Ganhos por período"],
  ];
  return <div className="tabs finance-nav">
    {session.modules?.finance !== false && links.filter(([path]) => canOpenPath(session, path)).map(([path, label]) =>
      <NavLink key={path} to={path} end={path === "/financeiro"}>{label}</NavLink>)}
  </div>;
}
export function Expenses({ cash = false }: { cash?: boolean }) {
  const { data, notify } = useApp();
  const [params]=useSearchParams();
  const orderFilter=params.get("order") || "";
  const [records, setRecords] = useState<{
    templates: Entity[];
    payables: Entity[];
    manual_entries?: Entity[];
  }>({ templates: [], payables: [] });
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [tab, setTab] = useState(orderFilter?"all":"open"),
    [search, setSearch] = useState(""),
    [month, setMonth] = useState(orderFilter?"":today().slice(0, 7));
  const [editing, setEditing] = useState<Entity | null>(null),
    [paying, setPaying] = useState<Entity | null>(null),
    [template, setTemplate] = useState<Entity | null>(null),
    [cancel, setCancel] = useState<Entity | null>(null),
    [deletingTemplate, setDeletingTemplate] = useState<Entity | null>(null);
  const load = async () => {
    try {
      setRecords(await api("/expenses"));
    } catch (e) {
      setError((e as Error).message);
    }
  };
  useEffect(() => {
    void load();
  }, []);
  const action = async (fn: () => Promise<any>) => {
    setBusy(true);
    setError("");
    try {
      await fn();
      await load();
      notify("Financeiro atualizado.");
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };
  const blank = () => ({
    id: "",
    request_id:crypto.randomUUID(),
    order_id:orderFilter,
    description: "",
    supplier: "",
    category: orderFilter?"Serviços de terceiros":"Outras despesas",
    amount: "",
    due_on: today(),
    notes: "",
  });
  const filtered = records.payables.filter(
    (p) =>
      (!orderFilter || p.order_id===orderFilter) &&
      (tab === "all" ||
        (tab === "overdue"
          ? p.status === "open" && p.due_on < today()
          : p.status === tab)) &&
      (!month || p.due_on.startsWith(month)) &&
      `${p.description} ${p.supplier}`
        .toLowerCase()
        .includes(search.toLowerCase()),
  );
  const open = records.payables.filter(
    (p) => p.status === "open" && (!month || p.due_on.startsWith(month)),
  );
  const cashRows: Entity[] = [
    ...(records.manual_entries || []).map(c=>({...c,date:c.day,signed:c.amount})),
    ...data.cash.map((c) => ({
      ...c,
      description: "Recebimento de OS",
      date: c.created_at.slice(0, 10),
      signed: c.amount,
    })),
    ...records.payables
      .filter((p) => p.status === "paid")
      .map((p) => ({ ...p, date: p.paid_on, signed: -p.amount })),
  ]
    .filter((c) => !month || c.date.startsWith(month))
    .sort((a, b) => b.date.localeCompare(a.date));
  return (
    <>
      <FinanceNav />
      <PageHeading
        title={cash ? "Caixa da oficina" : "Contas a pagar"}
        description={
          cash
            ? "Entradas recebidas e despesas efetivamente pagas."
            : "Vencimentos, pagamentos e planejamento dos gastos da sua oficina."
        }
        actions={
          !cash && (
            <button
              className="button primary"
              onClick={() => setEditing(blank())}
            >
              <Plus size={17} />
              Nova conta
            </button>
          )
        }
      />
      {error && (
        <div className="error-box" role="alert">
          {error}
        </div>
      )}
      <div className="stats-grid three">
        <Stat
          detail={
            cash
              ? "Conforme o mês selecionado"
              : `${open.filter((p) => p.amount === null).length} conta(s) com valor a informar`
          }
          label={cash ? "Entradas no período" : "A pagar no período"}
          value={money(
            cash
              ? cashRows
                  .filter((c) => c.signed > 0)
                  .reduce((s, c) => s + c.signed, 0)
              : open.reduce((s, p) => s + (p.amount ?? 0), 0),
          )}
          icon={<Wallet size={18} />}
        />
        <Stat
          detail="Conforme o mês selecionado"
          label={cash ? "Saídas no período" : "Vencidas no período"}
          value={money(
            cash
              ? -cashRows
                  .filter((c) => c.signed < 0)
                  .reduce((s, c) => s + c.signed, 0)
              : open
                  .filter((p) => p.due_on < today())
                  .reduce((s, p) => s + (p.amount ?? 0), 0),
          )}
          icon={<ArrowUpRight size={18} />}
        />
        <Stat
          label={
            cash
              ? "Movimento líquido do período"
              : "Planejamento mensal conhecido"
          }
          value={money(
            cash
              ? cashRows.reduce((s, c) => s + c.signed, 0)
              : records.templates
                  .filter((t) =>
                    expenseAppliesToMonth(t, month || today().slice(0, 7)),
                  )
                  .reduce((s, t) => s + (t.amount ?? 0), 0),
          )}
          detail={
            cash
              ? "Não inclui saldo bancário inicial."
              : "Gastos previstos para o mês; valores a informar ficam fora do total."
          }
          icon={<CalendarDays size={18} />}
        />
      </div>
      {orderFilter && <p>Contas vinculadas à OS #{data.orders.find(o=>o.id===orderFilter)?.number || ""} · <Link to={`/ordens/${orderFilter}`}>Voltar à OS</Link> · <Link to="/financeiro">Ver todas as contas</Link></p>}
      <section className="panel">
        <div className="expense-toolbar">
          <div className="tabs">
            {!cash &&
              [
                ["open", "Em aberto"],
                ["overdue", "Vencidas"],
                ["paid", "Pagas"],
                ["all", "Todas"],
                ["templates", "Planejamento mensal"],
              ].map(([v, l]) => (
                <button
                  key={v}
                  className={tab === v ? "active" : ""}
                  onClick={() => setTab(v)}
                >
                  {l}
                </button>
              ))}
          </div>
          {tab !== "templates" && (
            <label className="field">
              <span>Mês</span>
              <input
                type="month"
                value={month}
                onChange={(e) => setMonth(e.target.value)}
              />
            </label>
          )}
          {!cash && tab !== "templates" && (
            <SearchBox
              value={search}
              onChange={setSearch}
              placeholder="Buscar despesa ou fornecedor"
            />
          )}
        </div>
        {cash ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Movimento</th>
                  <th>Forma</th>
                  <th>Valor</th>
                </tr>
              </thead>
              <tbody>
                {cashRows.map((c) => (
                  <tr key={c.id}>
                    <td>
                      {new Date(c.date + "T12:00:00").toLocaleDateString(
                        "pt-BR",
                      )}
                    </td>
                    <td>{c.description}</td>
                    <td>{c.method}</td>
                    <td className={c.signed < 0 ? "negative" : "positive"}>
                      {money(c.signed)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!cashRows.length && (
              <Empty title="Nenhum movimento confirmado neste mês" />
            )}
          </div>
        ) : tab === "templates" ? (
          <>
            <div className="expense-toolbar">
              <button
                className="button"
                onClick={() =>
                  setTemplate({
                    id: "",
                    request_id: crypto.randomUUID(),
                    description: "",
                    category: "Fixo",
                    supplier: "",
                    amount: "",
                    due_day: 10,
                    remaining_months: "",
                    start_month: "",
                    source: "",
                    active: 1,
                  })
                }
              >
                Novo gasto recorrente
              </button>
            </div>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Gasto</th>
                    <th>Categoria</th>
                    <th>Valor mensal</th>
                    <th>Vencimento</th>
                    <th>Parcelas informadas</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {records.templates.map((t) => (
                    <tr key={t.id}>
                      <td>
                        <strong>{t.description}</strong>
                        <small className="cell-secondary">
                          {t.active ? "Ativo" : "Pausado"}
                          {t.start_month
                            ? " · início " + t.start_month
                            : " · mês inicial a definir"}
                        </small>
                      </td>
                      <td>{t.category}</td>
                      <td>
                        {t.amount === null || t.amount === 0
                          ? "A informar"
                          : money(t.amount)}
                      </td>
                      <td>Dia {t.due_day}</td>
                      <td>{t.remaining_months ?? "Recorrente"}</td>
                      <td>
                        <button
                          className="button"
                          onClick={() =>
                            setTemplate({
                              ...t,
                              amount:
                                t.amount === null || t.amount === 0
                                  ? ""
                                  : t.amount / 100,
                            })
                          }
                        >
                          Editar
                        </button>
                        <button
                          className="button danger"
                          onClick={() => setDeletingTemplate(t)}
                        >
                          Excluir
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Despesa / fornecedor</th>
                  <th>Categoria</th>
                  <th>Vencimento</th>
                  <th>Valor</th>
                  <th>Situação</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {filtered.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <strong>{p.description}</strong>
                      {p.order_id && <small className="cell-secondary"><Link to={`/ordens/${p.order_id}`}>OS #{p.order_number}</Link></small>}
                      <small className="cell-secondary">{p.supplier}{p.order_item_id && " · Serviço da OS"}</small>
                    </td>
                    <td>{p.category}</td>
                    <td>
                      {new Date(p.due_on + "T12:00:00").toLocaleDateString(
                        "pt-BR",
                      )}
                    </td>
                    <td>
                      {p.amount === null ? "Valor a informar" : money(p.amount)}
                    </td>
                    <td>
                      {p.status === "paid"
                        ? "Paga"
                        : p.status === "cancelled"
                          ? "Cancelada"
                          : p.due_on < today()
                            ? "Vencida"
                            : "Em aberto"}
                    </td>
                    <td>
                      {p.status === "open" && (
                        <div className="action-row">
                          <button
                            className="button"
                            onClick={() =>
                              setEditing({
                                ...p,
                                amount: p.amount === null ? "" : p.amount / 100,
                              })
                            }
                          >
                            Editar
                          </button>
                          <button
                            className="button primary"
                            disabled={p.amount === null}
                            title={
                              p.amount === null
                                ? "Edite a conta e informe o valor antes de pagar"
                                : undefined
                            }
                            onClick={() =>
                              setPaying({
                                ...p,
                                paid_on: today(),
                                method: "Pix",
                              })
                            }
                          >
                            Pagar
                          </button>
                          {!p.order_item_id && <button
                            className="button"
                            onClick={() => setCancel(p)}
                          >
                            Cancelar
                          </button>}
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            {!filtered.length && (
              <Empty
                title="Nenhuma conta neste filtro"
                description="Cadastre uma despesa esporádica ou configure os gastos recorrentes no Planejamento mensal."
              />
            )}
          </div>
        )}
      </section>
      {editing && (
        <Modal
          title={editing.id ? "Editar conta" : "Nova conta a pagar"}
          onClose={() => setEditing(null)}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                await action(() =>
                  send(
                    "/payables" + (editing.id ? "/" + editing.id : ""),
                    {
                      ...editing,
                      amount:
                        editing.amount === ""
                          ? null
                          : Math.round(Number(editing.amount) * 100),
                    },
                    editing.id ? "PUT" : "POST",
                  ),
                )
              )
                setEditing(null);
            }}
          >
            <div className="modal-body form-grid">
              {[
                ["description", "Descrição"],
                ["supplier", "Fornecedor"],
                ["category", "Categoria"],
                ["amount", "Valor (R$)"],
                ["due_on", "Vencimento"],
              ].map(([k, l]) => (
                <Field label={l} key={k}>
                  <input
                    list={k==="category"?"expense-categories":undefined}
                    readOnly={Boolean(editing.order_item_id && k !== "due_on")}
                    required={k !== "supplier" && k !== "amount"}
                    type={
                      k === "amount"
                        ? "number"
                        : k === "due_on"
                          ? "date"
                          : "text"
                    }
                    min={k === "amount" ? "0.01" : undefined}
                    step={k === "amount" ? "0.01" : undefined}
                    value={editing[k]}
                    onChange={(e) =>
                      setEditing({ ...editing, [k]: e.target.value })
                    }
                  />
                </Field>
              ))}
              <datalist id="expense-categories">{cashExpenseCategories.map(c=><option key={c} value={c}/>)}</datalist>
              {!editing.order_item_id && (editing.category==="Serviços de terceiros" || editing.order_id) && <PayableOrderField value={editing.order_id || ""} onChange={order_id=>setEditing({...editing,order_id})}/>}
              {editing.order_item_id && <p className="muted full">Valor e parceiro vinculados ao serviço da OS. Edite o serviço no atendimento para alterar a conta.</p>}
              <Field label="Observações" full>
                <textarea
                  value={editing.notes}
                  onChange={(e) =>
                    setEditing({ ...editing, notes: e.target.value })
                  }
                />
              </Field>
              {error && <p role="alert">{error}</p>}
            </div>
            <div className="modal-footer">
              <button className="button primary" disabled={busy}>
                Salvar conta
              </button>
            </div>
          </form>
        </Modal>
      )}
      {paying && (
        <Modal
          title="Confirmar pagamento"
          description={`${paying.description} · ${money(paying.amount)}`}
          onClose={() => setPaying(null)}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                await action(() =>
                  send(`/payables/${paying.id}/pay`, {
                    paid_on: paying.paid_on,
                    method: paying.method,
                    account_id: paying.account_id || undefined,
                  }),
                )
              )
                setPaying(null);
            }}
          >
            <div className="modal-body form-grid">
              {!!data.cash_accounts?.length && (
                <Field label="Conta de saída">
                  <select
                    required
                    value={paying.account_id || ""}
                    onChange={(e) =>
                      setPaying({ ...paying, account_id: e.target.value })
                    }
                  >
                    <option value="">Selecione a conta</option>
                    {data.cash_accounts
                      .filter((a) => a.active)
                      .map((a) => (
                        <option key={a.id} value={a.id}>
                          {a.name} ·{" "}
                          {a.kind === "cash"
                            ? "Dinheiro físico"
                            : "Conta bancária"}
                        </option>
                      ))}
                  </select>
                </Field>
              )}
              <Field label="Data do pagamento">
                <input
                  required
                  type="date"
                  value={paying.paid_on}
                  onChange={(e) =>
                    setPaying({ ...paying, paid_on: e.target.value })
                  }
                />
              </Field>
              <Field label="Forma de pagamento">
                <select
                  value={paying.method}
                  onChange={(e) =>
                    setPaying({ ...paying, method: e.target.value })
                  }
                >
                  {["Pix", "Dinheiro", "Transferência", "Boleto", "Cartão"].map(
                    (m) => (
                      <option key={m}>{m}</option>
                    ),
                  )}
                </select>
              </Field>
              {error && <p role="alert">{error}</p>}
            </div>
            <div className="modal-footer">
              <button className="button primary" disabled={busy}>
                Confirmar saída do caixa
              </button>
            </div>
          </form>
        </Modal>
      )}
      {template && (
        <Modal
          title={
            template.id ? "Editar gasto recorrente" : "Novo gasto recorrente"
          }
          onClose={() => setTemplate(null)}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (
                await action(() =>
                  send(
                    "/expense-templates" +
                      (template.id ? "/" + template.id : ""),
                    {
                      amount:
                        template.amount === ""
                          ? null
                          : Math.round(Number(template.amount) * 100),
                      due_day: Number(template.due_day),
                      active: template.active,
                      description: template.description,
                      category: template.category,
                      supplier: template.supplier || "",
                      remaining_months: template.remaining_months
                        ? Number(template.remaining_months)
                        : null,
                      start_month: template.start_month || null,
                      source: template.source || "",
                      request_id: template.request_id,
                    },
                    template.id ? "PUT" : "POST",
                  ),
                )
              )
                setTemplate(null);
            }}
          >
            <div className="modal-body form-grid">
              <Field label="Descrição" full>
                <input
                  required
                  maxLength={200}
                  value={template.description}
                  onChange={(e) =>
                    setTemplate({ ...template, description: e.target.value })
                  }
                />
              </Field>
              <Field label="Categoria">
                <input
                  required
                  maxLength={200}
                  value={template.category}
                  onChange={(e) =>
                    setTemplate({ ...template, category: e.target.value })
                  }
                />
              </Field>
              <Field label="Fornecedor">
                <input
                  maxLength={500}
                  value={template.supplier || ""}
                  onChange={(e) =>
                    setTemplate({ ...template, supplier: e.target.value })
                  }
                />
              </Field>
              <Field label="Quantidade de parcelas (vazio = recorrente)">
                <NumericInput
                  type="number"
                  min="1"
                  max="600"
                  value={template.remaining_months ?? ""}
                  onChange={(e) =>
                    setTemplate({
                      ...template,
                      remaining_months: e.target.value,
                    })
                  }
                />
              </Field>
              <Field label="Mês inicial (opcional)">
                <input
                  type="month"
                  value={template.start_month || ""}
                  onChange={(e) =>
                    setTemplate({ ...template, start_month: e.target.value })
                  }
                />
              </Field>
              <Field label="Valor mensal (R$)">
                <NumericInput
                  type="number"
                  min="0"
                  step="0.01"
                  value={template.amount}
                  onChange={(e) =>
                    setTemplate({ ...template, amount: e.target.value })
                  }
                />
              </Field>
              <Field label="Dia do vencimento">
                <NumericInput
                  type="number"
                  min="1"
                  max="31"
                  required
                  value={template.due_day}
                  onChange={(e) =>
                    setTemplate({ ...template, due_day: e.target.value })
                  }
                />
              </Field>
              <Field label="Observações" full>
                <textarea
                  value={template.source || ""}
                  onChange={(e) =>
                    setTemplate({ ...template, source: e.target.value })
                  }
                />
              </Field>
              <label>
                <input
                  type="checkbox"
                  checked={!!template.active}
                  onChange={(e) =>
                    setTemplate({
                      ...template,
                      active: e.target.checked ? 1 : 0,
                    })
                  }
                />{" "}
                Incluir nos próximos meses
              </label>
              <p className="muted">
                Alterações valem para contas ainda não geradas.
              </p>
              {error && <p role="alert">{error}</p>}
            </div>
            <div className="modal-footer">
              <button className="button primary" disabled={busy}>
                Salvar planejamento
              </button>
            </div>
          </form>
        </Modal>
      )}
      {deletingTemplate && (
        <Modal
          title="Excluir gasto recorrente"
          description={deletingTemplate.description}
          onClose={() => setDeletingTemplate(null)}
        >
          <div className="modal-body">
            Este gasto sairá do planejamento e não gerará novas contas. As
            contas já lançadas e os pagamentos serão preservados.
          </div>
          <div className="modal-footer">
            <button
              className="button"
              onClick={() => setDeletingTemplate(null)}
            >
              Voltar
            </button>
            <button
              className="button danger"
              disabled={busy}
              onClick={async () => {
                if (
                  await action(() =>
                    send(
                      "/expense-templates/" + deletingTemplate.id,
                      {},
                      "DELETE",
                    ),
                  )
                )
                  setDeletingTemplate(null);
              }}
            >
              Excluir do planejamento
            </button>
          </div>
        </Modal>
      )}
      {cancel && (
        <Modal
          title="Cancelar conta"
          description={cancel.description}
          onClose={() => setCancel(null)}
        >
          <div className="modal-body">
            A conta continuará no histórico como cancelada.
          </div>
          <div className="modal-footer">
            <button
              className="button danger"
              disabled={busy}
              onClick={async () => {
                if (
                  await action(() => send(`/payables/${cancel.id}/cancel`, {}))
                )
                  setCancel(null);
              }}
            >
              Confirmar cancelamento
            </button>
          </div>
        </Modal>
      )}
    </>
  );
}
