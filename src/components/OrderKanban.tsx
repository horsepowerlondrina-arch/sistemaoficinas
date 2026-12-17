import { useEffect, useRef, useState, type CSSProperties, type TouchEvent as ReactTouchEvent } from "react";
import { MessageCircle } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { money, statusLabel, type Order } from "../lib/types";
import { isOrderOverdue, orderListDateLabel, sortOrderList } from "../lib/orderList";
import { displayStatus } from "../lib/workflow";
import { Badge, Field, Modal } from "./ui";
import { useApp } from "../lib/context";
import { send } from "../lib/api";
import { canChangeOrderStatus, needsOrderApprovalDate } from "../lib/orderStatusActions";
import { VehiclePlate } from "./VehiclePlate";
import { customerPhoneDigits } from "../../shared/customerIdentity";
import { can } from "../lib/userAccess";

export function OrderKanban({ orders, statuses, showValues }: {
  orders: Order[];
  statuses: string[];
  showValues: boolean;
}) {
  const { data, session, refresh, notify } = useApp();
  const customerPhones = new Map(
    can(session, "orders.prices") ? data.customers.map((customer) => [customer.id, customer.phone]) : [],
  );
  const navigate = useNavigate();
  const board = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = board.current;
    if (!element) return;
    const resize = () => {
      const top = element.getBoundingClientRect().top + window.scrollY;
      element.style.setProperty("--kanban-top", `${Math.max(0, Math.round(top))}px`);
    };
    resize();
    const observer = new ResizeObserver(resize);
    if (element.parentElement) observer.observe(element.parentElement);
    window.addEventListener("resize", resize);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", resize);
    };
  }, []);
  const touch = useRef<{ order: Order; id: number; x: number; y: number; active: boolean; timer: number; frame: number } | null>(null);
  const suppressClickUntil = useRef(0);
  const [heldCard, setHeldCard] = useState("");
  const dragged = useRef<Order | null>(null);
  const [target, setTarget] = useState("");
  const [move, setMove] = useState<{ order: Order; status: string } | null>(null);
  const [dueOn, setDueOn] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const financeEnabled = session.modules?.finance !== false;
  let missingLink = "";
  if (move && !["quote", "awaiting_approval", "cancelled"].includes(move.status)) {
    if (!move.order.customer_id) missingLink = "A OS está sem cliente vinculado. Adicione um cliente para poder mudar o status.";
    else if (!move.order.vehicle_id) missingLink = "A OS está sem veículo vinculado. Adicione um veículo para poder mudar o status.";
  }
  const needsDate = Boolean(move && needsOrderApprovalDate(move.order.status, move.status));
  const needsReason = Boolean(move && !financeEnabled && move.order.status === "completed" && move.order.payment_status === "paid");

  function offerMove(order: Order, status: string) {
    if (move || !canChangeOrderStatus(session, order.status, status)) return;
    setDueOn("");
    setReason("");
    setError("");
    setMove({ order, status });
  }

  function stopTouch() {
    const gesture = touch.current;
    if (!gesture) return;
    window.clearTimeout(gesture.timer);
    window.cancelAnimationFrame(gesture.frame);
    touch.current = null;
  }

  function columnAt(x: number, y: number) {
    const column = document.elementFromPoint(x, y)?.closest<HTMLElement>("[data-kanban-status]");
    return column && board.current?.contains(column) ? column.dataset.kanbanStatus ?? "" : "";
  }

  function startTouch(event: ReactTouchEvent, order: Order) {
    stopTouch();
    setHeldCard("");
    setTarget("");
    if (event.touches.length !== 1 || move) return;
    const finger = event.changedTouches[0];
    const gesture = { order, id: finger.identifier, x: finger.clientX, y: finger.clientY, active: false, timer: 0, frame: 0 };
    gesture.timer = window.setTimeout(() => {
      gesture.active = true;
      setHeldCard(order.id);
      function scrollAtEdge() {
        const element = board.current;
        const bounds = element?.getBoundingClientRect();
        if (element && bounds && gesture.x >= bounds.left && gesture.x <= bounds.right) {
          const horizontal = gesture.x < bounds.left + 40 ? -9 : gesture.x > bounds.right - 40 ? 9 : 0;
          const vertical = gesture.y < 40 ? -9 : gesture.y > window.innerHeight - 40 ? 9 : 0;
          if (horizontal && gesture.y >= bounds.top && gesture.y <= bounds.bottom) {
            element.scrollBy({ left: horizontal });
          }
          if (vertical) window.scrollBy({ top: vertical });
          if (horizontal || vertical) {
            const status = columnAt(gesture.x, gesture.y);
            setTarget(canChangeOrderStatus(session, order.status, status) ? status : "");
          }
        }
        gesture.frame = window.requestAnimationFrame(scrollAtEdge);
      }
      gesture.frame = window.requestAnimationFrame(scrollAtEdge);
    }, 425);
    touch.current = gesture;
  }

  // A native non-passive listener lets the board scroll normally until the hold activates.
  useEffect(() => {
    const element = board.current;
    if (!element) return;
    function trackTouch(event: TouchEvent) {
      const gesture = touch.current;
      if (!gesture) return;
      const finger = Array.from(event.touches).find((item) => item.identifier === gesture.id);
      if (!finger || event.touches.length !== 1) {
        if (gesture.active) suppressClickUntil.current = Date.now() + 500;
        stopTouch();
        setHeldCard("");
        setTarget("");
        return;
      }
      if (!gesture.active) {
        if (Math.hypot(finger.clientX - gesture.x, finger.clientY - gesture.y) > 10) stopTouch();
        return;
      }
      if (event.cancelable) event.preventDefault();
      gesture.x = finger.clientX;
      gesture.y = finger.clientY;
      const status = columnAt(gesture.x, gesture.y);
      setTarget(canChangeOrderStatus(session, gesture.order.status, status) ? status : "");
    }
    element.addEventListener("touchmove", trackTouch, { passive: false });
    return () => {
      element.removeEventListener("touchmove", trackTouch);
      stopTouch();
    };
  }, [session]);

  function endTouch(event: ReactTouchEvent, cancelled = false) {
    const gesture = touch.current;
    if (!gesture) return;
    const finger = Array.from(event.changedTouches).find((item) => item.identifier === gesture.id);
    if (!finger && !cancelled) return;
    stopTouch();
    setHeldCard("");
    setTarget("");
    if (!gesture.active) return;
    suppressClickUntil.current = Date.now() + 500;
    if (!cancelled && finger) {
      const status = columnAt(finger.clientX, finger.clientY);
      if (status) offerMove(gesture.order, status);
    }
  }

  async function confirmMove() {
    if (!move || busy) return;
    const { order, status } = move;
    if (missingLink) {
      setMove(null);
      navigate(`/ordens/${encodeURIComponent(order.id)}/editar`);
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
    <div className="order-kanban-shell">
    <div ref={board} className="order-kanban" role="region" aria-label="Ordens de serviço em Kanban"
      style={{ "--kanban-status-count": Math.max(1, groups.size) } as CSSProperties}>
      {[...groups].map(([status, cards]) => (
        <section
          key={status}
          className={`order-kanban-column${target === status ? " order-kanban-drop-target" : ""}`}
          aria-label={statusLabel[status]}
          data-kanban-status={status}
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
          {cards.length > 0 && (
            <div className="order-kanban-stack" role="group" aria-label={`Cartões: ${statusLabel[status]}`} tabIndex={0}>
            {cards.map((order) => {
                const overdue = isOrderOverdue(order);
                const allowed = statuses.filter((status) => canChangeOrderStatus(session, order.status, status));
                const phone = customerPhoneDigits((customerPhones.get(order.customer_id ?? "") ?? "").split("/")[0]);
                const whatsappUrl = /^\d{10,11}$/.test(phone) ? `https://wa.me/55${phone}` : null;
                return (
                  <div key={order.id} className="order-kanban-card-frame">
                    <Link className={`order-kanban-card${heldCard === order.id ? " order-kanban-card-held" : ""}`} to={`/ordens/${encodeURIComponent(order.id)}`}
                      draggable={allowed.length > 0}
                      onTouchStart={allowed.length ? (event) => startTouch(event, order) : undefined}
                      onTouchEnd={endTouch}
                      onTouchCancel={(event) => endTouch(event, true)}
                      onContextMenu={(event) => { if (touch.current) event.preventDefault(); }}
                      onClick={(event) => {
                        if (Date.now() < suppressClickUntil.current && event.detail !== 0) event.preventDefault();
                      }}
                      onDragStart={(event) => {
                        if (touch.current) { event.preventDefault(); return; }
                        dragged.current = order;
                        event.dataTransfer.effectAllowed = "move";
                        event.dataTransfer.setData("text/plain", order.id);
                      }}
                      onDragEnd={() => { dragged.current = null; setTarget(""); }}
                    >
                      <strong>OS #{order.number} · {order.customer_name || "Cliente não informado"}</strong>
                      <span>{[order.brand, order.model].filter(Boolean).join(" ") || "Veículo não informado"}</span>
                      <span className="order-kanban-card-meta">
                        <VehiclePlate value={order.plate} compact />
                        <span>
                          Abertura {orderListDateLabel(order.entered_on)}
                          {order.due_on && <span className={overdue ? "order-overdue-label" : undefined}>
                            {" · "}Entrega {orderListDateLabel(order.due_on)}{overdue ? " · Vencida" : ""}
                          </span>}
                        </span>
                      </span>
                      {(showValues || whatsappUrl) && (
                        <span className="order-kanban-card-summary">
                          {showValues && <strong>{money(order.total)}</strong>}
                        </span>
                      )}
                    </Link>
                    {whatsappUrl && (
                      <a className="order-kanban-whatsapp" href={whatsappUrl} target="_blank"
                        rel="noopener noreferrer" draggable={false} aria-label={`Abrir WhatsApp do cliente da OS #${order.number}`}>
                        <MessageCircle size={15} aria-hidden="true" />
                        WhatsApp
                      </a>
                    )}
                  </div>
                );
            })}
            </div>
          )}
        </section>
      ))}
    </div>
    </div>
    {move && (
      <Modal
        title={missingLink ? `Não é possível mudar o status da OS #${move.order.number}` : `Mudar status da OS #${move.order.number}?`}
        description={`De ${statusLabel[displayStatus(move.order)]} para ${statusLabel[move.status]}.`}
        onClose={() => { if (!busy) setMove(null); }}
      >
        <div className="modal-body">
          {!missingLink && move.status === "completed" && <p>A finalização baixa as peças do estoque e pode gerar cobrança.</p>}
          {!missingLink && move.order.status === "completed" && <p>A reabertura pode estornar estoque e cobrança.</p>}
          {missingLink && <p role="alert">{missingLink}</p>}
          {!missingLink && needsDate && <Field label="Previsão de entrega">
            <input type="date" min={move.order.entered_on} value={dueOn} onChange={(event) => setDueOn(event.target.value)} disabled={busy} />
          </Field>}
          {!missingLink && needsReason && <Field label="Motivo do estorno">
            <textarea maxLength={500} value={reason} onChange={(event) => setReason(event.target.value)} disabled={busy} />
          </Field>}
          {error && <p className="error-box" role="alert">{error}</p>}
        </div>
        <div className="modal-footer">
          <button type="button" className="button" onClick={() => setMove(null)} disabled={busy}>Cancelar</button>
          <button type="button" className="button primary" onClick={confirmMove}
            disabled={busy || (!missingLink && ((needsDate && (!dueOn || dueOn < move.order.entered_on)) || (needsReason && reason.trim().length < 10)))}>
            {busy ? "Mudando…" : missingLink ? "Editar atendimento" : "Mudar status"}
          </button>
        </div>
      </Modal>
    )}
    </>
  );
}
