import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { money, statusLabel, type Order } from "../lib/types";
import { isOrderOverdue, orderListDateLabel, sortOrderList } from "../lib/orderList";
import { displayStatus } from "../lib/workflow";
import { Badge, Field, Modal } from "./ui";
import { useApp } from "../lib/context";
import { send } from "../lib/api";
import { canChangeOrderStatus, needsOrderApprovalDate } from "../lib/orderStatusActions";
import { VehiclePlate } from "./VehiclePlate";

export function OrderKanban({ orders, statuses, showValues }: {
  orders: Order[];
  statuses: string[];
  showValues: boolean;
}) {
  const { session, refresh, notify } = useApp();
  const navigate = useNavigate();
  const dragged = useRef<Order | null>(null);
  const [target, setTarget] = useState("");
  const [move, setMove] = useState<{ order: Order; status: string } | null>(null);
  const [dueOn, setDueOn] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const financeEnabled = session.modules?.finance !== false;
  const needsDate = Boolean(move && needsOrderApprovalDate(move.order.status, move.status));
  const needsReason = Boolean(move && !financeEnabled && move.order.status === "completed" && move.order.payment_status === "paid");

  function offerMove(order: Order, status: string) {
    if (move || !canChangeOrderStatus(session, order.status, status)) return;
    setDueOn("");
    setReason("");
    setError("");
    setMove({ order, status });
  }

  async function confirmMove() {
    if (!move || busy) return;
    const { order, status } = move;
    if (needsDate && (!order.customer_id || !order.vehicle_id)) {
      setError("Vincule o cliente e o veículo nos detalhes da OS antes de aprová-la.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await send(`/orders/${encodeURIComponent(order.id)}/status`, {
        status,
        ...(needsDate ? { due_on: dueOn } : {}),
        ...(needsReason ? { reversal_reason: reason.trim() } : {}),
      });
      setMove(null);
      await refresh();
      notify(result.warnings?.length ? result.warnings.join(" ") : "Status da OS atualizado.");
      if (status === "completed" && financeEnabled) {
        const path = `/ordens/${encodeURIComponent(order.id)}`;
        if (Number(order.total) > 0) navigate(`${path}/receber`);
        else navigate(path, { state: { postReceipt: true } });
      }
    } catch (e) {
      setError((e as Error).message);

    } finally {
      setBusy(false);
    }
  }

  const groups = new Map(statuses.map((status) => [status, [] as Order[]]));
  for (const order of sortOrderList(orders, "opening", "desc")) {
    groups.get(displayStatus(order))?.push(order);
  }

  return (
    <>
    <div className="order-kanban" role="region" aria-label="Ordens de serviço em Kanban" tabIndex={0}>
      {[...groups].map(([status, cards]) => (
        <section
          key={status}
          className={`order-kanban-column${target === status ? " order-kanban-drop-target" : ""}`}
          aria-label={statusLabel[status]}
          onDragOver={(event) => {
            if (!dragged.current || !canChangeOrderStatus(session, dragged.current.status, status)) return;
            event.preventDefault();
            event.dataTransfer.dropEffect = "move";
            setTarget(status);
          }}
          onDragLeave={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setTarget("");
          }}
          onDrop={(event) => {
            event.preventDefault();
            if (dragged.current) offerMove(dragged.current, status);
            dragged.current = null;
            setTarget("");
          }}
        >
          <h2><Badge status={status} /> <span>{cards.length}</span></h2>
          {cards.length === 0 && <p className="muted">Nenhuma OS</p>}
          {cards.map((order) => {
            const overdue = isOrderOverdue(order);
            const allowed = statuses.filter((status) => canChangeOrderStatus(session, order.status, status));
            return (
              <div key={order.id} className="order-kanban-ticket">
              <Link className="order-kanban-card" to={`/ordens/${encodeURIComponent(order.id)}`}
                draggable={allowed.length > 0}
                onDragStart={(event) => {
                  dragged.current = order;
                  event.dataTransfer.effectAllowed = "move";
                  event.dataTransfer.setData("text/plain", order.id);
                }}
                onDragEnd={() => { dragged.current = null; setTarget(""); }}
              >
                <strong>OS #{order.number} · {order.customer_name || "Cliente não informado"}</strong>
                <span>{[order.brand, order.model].filter(Boolean).join(" ") || "Veículo não informado"}</span>
                <VehiclePlate value={order.plate} compact />
                <span>Abertura {orderListDateLabel(order.entered_on)}</span>
                {order.due_on && <span className={overdue ? "order-overdue-label" : undefined}>
                  Entrega {orderListDateLabel(order.due_on)}{overdue ? " · Vencida" : ""}
                </span>}
                {showValues && <strong>{money(order.total)}</strong>}
              </Link>
              {allowed.length > 0 && (
                <select aria-label={`Mover OS #${order.number}`} value="" onChange={(event) => offerMove(order, event.target.value)}>
                  <option value="">Mover para…</option>
                  {allowed.map((status) => <option key={status} value={status}>{statusLabel[status]}</option>)}
                </select>
              )}
              </div>
            );
          })}
        </section>
      ))}
    </div>
    {move && (
      <Modal
        title={`Mudar status da OS #${move.order.number}?`}
        description={`De ${statusLabel[displayStatus(move.order)]} para ${statusLabel[move.status]}.`}
        onClose={() => { if (!busy) setMove(null); }}
      >
        <div className="modal-body">
          {move.status === "completed" && <p>A finalização baixa as peças do estoque e pode gerar cobrança.</p>}
          {move.order.status === "completed" && <p>A reabertura pode estornar estoque e cobrança.</p>}
          {needsDate && <Field label="Previsão de entrega">
            <input type="date" min={move.order.entered_on} value={dueOn} onChange={(event) => setDueOn(event.target.value)} disabled={busy} />
          </Field>}
          {needsReason && <Field label="Motivo do estorno">
            <textarea maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} disabled={busy} />
          </Field>}
          {error && <p className="error-box" role="alert">{error}</p>}
        </div>
        <div className="modal-footer">
          <button type="button" className="button" onClick={() => setMove(null)} disabled={busy}>Cancelar</button>
          <button type="button" className="button primary" onClick={confirmMove}
            disabled={busy || (needsDate && (!dueOn || dueOn < move.order.entered_on)) || (needsReason && reason.trim().length < 10)}>
            {busy ? "Mudando…" : "Mudar status"}
          </button>
        </div>
      </Modal>
    )}
    </>
  );
}
