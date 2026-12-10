import { Link } from "react-router-dom";
import { money, statusLabel, type Order } from "../lib/types";
import { isOrderOverdue, orderListDateLabel, sortOrderList } from "../lib/orderList";
import { displayStatus } from "../lib/workflow";
import { Badge } from "./ui";
import { VehiclePlate } from "./VehiclePlate";

export function OrderKanban({ orders, statuses, showValues }: {
  orders: Order[];
  statuses: string[];
  showValues: boolean;
}) {
  const groups = new Map(statuses.map((status) => [status, [] as Order[]]));
  for (const order of sortOrderList(orders, "opening", "desc")) {
    groups.get(displayStatus(order))?.push(order);
  }

  return (
    <div className="order-kanban" role="region" aria-label="Ordens de serviço em Kanban" tabIndex={0}>
      {[...groups].map(([status, cards]) => (
        <section key={status} className="order-kanban-column" aria-label={statusLabel[status]}>
          <h2><Badge status={status} /> <span>{cards.length}</span></h2>
          {cards.length === 0 && <p className="muted">Nenhuma OS</p>}
          {cards.map((order) => {
            const overdue = isOrderOverdue(order);
            return (
              <Link key={order.id} className="order-kanban-card" to={`/ordens/${encodeURIComponent(order.id)}`}>
                <strong>OS #{order.number} · {order.customer_name || "Cliente não informado"}</strong>
                <span>{[order.brand, order.model].filter(Boolean).join(" ") || "Veículo não informado"}</span>
                <VehiclePlate value={order.plate} compact />
                <span>Abertura {orderListDateLabel(order.entered_on)}</span>
                {order.due_on && <span className={overdue ? "order-overdue-label" : undefined}>
                  Entrega {orderListDateLabel(order.due_on)}{overdue ? " · Vencida" : ""}
                </span>}
                {showValues && <strong>{money(order.total)}</strong>}
              </Link>
            );
          })}
        </section>
      ))}
    </div>
  );
}
