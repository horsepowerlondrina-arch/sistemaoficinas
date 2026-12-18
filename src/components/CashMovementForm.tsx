import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { useApp } from "../lib/context";
import { money, today, type Entity } from "../lib/types";
import { Field, Modal } from "./ui";
import { NumericInput } from "./NumericInput";
import {
  cashEntryCategories,
  cashExpenseCategories,
  cashPaymentMethods,
} from "../../shared/cashCategories";
import type { CashAccount } from "../lib/cashReports";

export function PayableOrderField({
  value,
  onChange,
}: {
  value: string;
  onChange: (id: string) => void;
}) {
  const { data } = useApp();
  return (
    <Field label="Vincular à OS" full>
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Sem vínculo com OS</option>
        {(data.orders || []).map((o) => (
          <option key={o.id} value={o.id}>
            OS #{o.number}
          </option>
        ))}
      </select>
    </Field>
  );
}
export function cashInputCents(value: string) {
  if (!/^\d+(?:\.\d{1,2})?$/.test(value)) return 0;
  const [whole, decimal = ""] = value.split(".");
  return Number(whole) * 100 + Number(decimal.padEnd(2, "0"));
}
export function CashMovementForm({
  direction,
  accounts,
  busy,
  error,
  onClose,
  onSave,
}: {
  direction: "in" | "out";
  accounts: CashAccount[];
  busy: boolean;
  error: string;
  onClose: () => void;
  onSave: (body: Record<string, unknown>) => Promise<boolean>;
}) {
  const [requestId] = useState(() => crypto.randomUUID());
  const [source, setSource] = useState("existing"),
    [payables, setPayables] = useState<Entity[]>([]),
    [loading, setLoading] = useState(direction === "out"),
    [loadError, setLoadError] = useState("");
  const [v, setV] = useState({
    account_id: "",
    day: today(),
    amount: "",
    method: "Pix",
    category: direction === "in" ? "Receita avulsa" : "Outras despesas",
    description: "",
    supplier: "",
    notes: "",
    order_id: "",
    payable_id: "",
  });
  const set = (key: string, value: string) =>
    setV((p) => ({ ...p, [key]: value }));
  useEffect(() => {
    if (direction !== "out") return;
    let live = true;
    api<{ payables: Entity[] }>("/expenses")
      .then((r) => {
        if (live) setPayables(r.payables);
      })
      .catch((e) => {
        if (live) setLoadError(e.message);
      })
      .finally(() => {
        if (live) setLoading(false);
      });
    return () => {
      live = false;
    };
  }, [direction]);
  const existing = direction === "out" && source === "existing",
    selected = payables.find((p) => p.id === v.payable_id);
  const categories =
    direction === "in" ? cashEntryCategories : cashExpenseCategories;
  const similar =
    !existing && direction === "out"
      ? payables.filter(
          (p) =>
            p.status !== "cancelled" &&
            p.amount === cashInputCents(v.amount) &&
            ((v.description.trim() &&
              String(p.description).trim().toLowerCase() ===
                v.description.trim().toLowerCase()) ||
              (v.supplier.trim() &&
                String(p.supplier).trim().toLowerCase() ===
                  v.supplier.trim().toLowerCase())),
        )
      : [];
  const choose = (id: string) => {
    const p = payables.find((p) => p.id === id);
    setSource("existing");
    setV((v) => ({
      ...v,
      payable_id: id,
      amount: p?.amount == null ? "" : String(p.amount / 100),
      description: p?.description || "",
      category: p?.category || "Outras despesas",
      supplier: p?.supplier || "",
      notes: p?.notes || "",
      order_id: p?.order_id || "",
    }));
  };
  return (
    <Modal
      title={direction === "in" ? "Registrar entrada" : "Registrar saída"}
      onClose={() => !busy && onClose()}
    >
      <form
        className="cash-movement-form"
        onSubmit={async (e) => {
          e.preventDefault();
          if (
            await onSave({
              ...v,
              request_id: requestId,
              direction,
              amount: cashInputCents(v.amount),
              order_id: direction === "out" ? v.order_id || null : null,
              payable_id: existing ? v.payable_id : null,
            })
          )
            onClose();
        }}
      >
        <div className="modal-body form-grid">
          {direction === "out" && (
            <Field label="Origem da saída" full>
              <select
                value={source}
                onChange={(e) => {
                  setSource(e.target.value);
                  setV((v) => ({
                    ...v,
                    payable_id: "",
                    description: "",
                    amount: "",
                    supplier: "",
                    category: "Outras despesas",
                    order_id: "",
                    notes: "",
                  }));
                }}
              >
                <option value="existing">Pagar conta existente</option>
                <option value="new">Registrar nova despesa</option>
              </select>
            </Field>
          )}
          {existing && (
            <Field label="Conta a pagar" full>
              <select
                required
                value={v.payable_id}
                onChange={(e) => choose(e.target.value)}
              >
                <option value="">Selecione uma conta em aberto</option>
                {payables
                  .filter((p) => p.status === "open")
                  .map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.description} ·{" "}
                      {p.amount == null ? "Valor a informar" : money(p.amount)}
                      {p.order_number ? ` · OS #${p.order_number}` : ""}
                    </option>
                  ))}
              </select>
            </Field>
          )}
          <Field
            label={direction === "in" ? "Conta de entrada" : "Conta de saída"}
          >
            <select
              required
              value={v.account_id}
              onChange={(e) => set("account_id", e.target.value)}
            >
              <option value="">Selecione a conta</option>
              {accounts
                .filter((a) => a.active)
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
            </select>
          </Field>
          <Field label="Data da movimentação">
            <input
              required
              type="date"
              max={today()}
              value={v.day}
              onChange={(e) => set("day", e.target.value)}
            />
          </Field>
          <Field label="Valor (R$)">
            <NumericInput
              required
              type="number"
              min="0.01"
              max="1000000"
              step="0.01"
              disabled={existing && selected?.amount != null}
              value={v.amount}
              onChange={(e) => set("amount", e.target.value)}
            />
          </Field>
          <Field label="Forma de pagamento">
            <select
              value={v.method}
              onChange={(e) => set("method", e.target.value)}
            >
              {cashPaymentMethods.map((m) => (
                <option key={m}>{m}</option>
              ))}
            </select>
          </Field>
          {!existing && (
            <>
              <Field label="Categoria" full>
                <select
                  value={v.category}
                  onChange={(e) => {
                    set("category", e.target.value);
                    if (e.target.value !== "Serviços de terceiros")
                      set("order_id", "");
                  }}
                >
                  {categories.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </select>
              </Field>
              <Field label="Descrição" full>
                <input
                  required
                  maxLength={150}
                  value={v.description}
                  onChange={(e) => set("description", e.target.value)}
                />
              </Field>
              <Field
                label={direction === "in" ? "Recebido de" : "Fornecedor"}
                full
              >
                <input
                  maxLength={150}
                  value={v.supplier}
                  onChange={(e) => set("supplier", e.target.value)}
                />
              </Field>
              {direction === "out" &&
                v.category === "Serviços de terceiros" && (
                  <PayableOrderField
                    value={v.order_id}
                    onChange={(id) => set("order_id", id)}
                  />
                )}
              <Field label="Observações" full>
                <textarea
                  maxLength={500}
                  value={v.notes}
                  onChange={(e) => set("notes", e.target.value)}
                />
              </Field>
            </>
          )}
          {existing && selected?.order_id && (
            <p className="full">
              Vinculada à OS #{selected.order_number}.{" "}
              <Link to={`/ordens/${selected.order_id}`}>Abrir OS</Link>
            </p>
          )}
          {!!similar.length && (
            <div className="full" role="status">
              <p>
                Já existe uma conta semelhante. Confira antes de criar outra
                despesa.
              </p>
              {similar.map((p) => (
                <p key={p.id}>
                  {p.description} · {money(p.amount)} ·{" "}
                  {p.status === "paid" ? "Paga" : "Em aberto"}{" "}
                  {p.status === "open" && (
                    <button
                      type="button"
                      className="button"
                      onClick={() => choose(p.id)}
                    >
                      Usar esta conta
                    </button>
                  )}
                </p>
              ))}
            </div>
          )}
          {loading && (
            <p className="full" role="status">
              Carregando contas...
            </p>
          )}
          {(error || loadError) && (
            <p className="full" role="alert">
              {error || loadError}
            </p>
          )}
        </div>
        <div className="modal-footer">
          <button
            type="button"
            className="button"
            disabled={busy}
            onClick={onClose}
          >
            Voltar
          </button>
          <button
            className="button primary"
            disabled={busy || loading || !!loadError || (existing && !selected)}
          >
            {direction === "in" ? "Confirmar entrada" : "Confirmar pagamento"}
          </button>
        </div>
      </form>
    </Modal>
  );
}
