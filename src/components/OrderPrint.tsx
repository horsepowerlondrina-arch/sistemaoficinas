import { itemNet, itemGross, itemDiscountTotal } from "../../shared/orderItemDiscount";
import { vehicleDisplayModel } from "../../shared/vehicleIdentity";
import { VehiclePlate } from "./VehiclePlate";
import { DocumentTerms } from "./DocumentTerms";
import { money, statusLabel, type Entity } from "../lib/types";
import { DocumentHeader } from "./DocumentHeader";

function fullDate(value?: string) {
  if (!value) return "—";
  const day = value.slice(0, 10);
  const date = new Date(day + "T12:00:00");
  return Number.isNaN(date.getTime())
    ? value
    : date.toLocaleDateString("pt-BR");
}

export function OrderPrint({
  order,
  tenant,
  customer,
  vehicle,
  publicView = false,
}: {
  order: Entity;
  tenant: Entity;
  customer?: Entity;
  vehicle?: Entity;
  publicView?: boolean;
}) {
  const items = order.items || [];
  const products = items.filter((i: Entity) => i.kind === "product" && !i.not_approved);
  const services = items.filter((i: Entity) => i.kind === "service" && !i.not_approved);
  const rejectedItems = items.filter((i: Entity) => i.not_approved);
  const productTotal = products.reduce(
    (sum: number, item: Entity) => sum + item.price * item.quantity,
    0,
  );
  const serviceTotal = services.reduce(
    (sum: number, item: Entity) => sum + item.price * item.quantity,
    0,
  );
  const discount = Number(order.discount || 0);
  const total = productTotal + serviceTotal - discount;
  const customerName =
    customer?.name || order.customer_name || order.guest_name || "—";
  const customerPhone = customer?.phone || "—";
  const customerDocument = customer?.document || "—";
  const customerAddress = customer?.address || "—";
  const plate = vehicle?.plate || order.plate || order.guest_plate || "—";
  const vehicleLabel = vehicle
    ? [vehicle.brand, vehicleDisplayModel(vehicle)]
        .filter(Boolean)
        .join(" ")
    : order.guest_vehicle ||
      [order.brand, order.model].filter(Boolean).join(" ") ||
      "—";
  const chassis = vehicle?.chassis || "Não informado";
  const year = [vehicle?.year, vehicle?.model_year].filter(Boolean).join(" / ") || "Não informado";
  // The mileage belongs to this service, never to the vehicle's current odometer.
  const hasKm = order.km !== null && order.km !== undefined && String(order.km).trim() !== "";
  const km = Number(order.km);
  const mileage = hasKm && Number.isFinite(km) && km >= 0 ? km.toLocaleString("pt-BR") + " km" : "Não informado";
  const status =
    statusLabel[order.display_status || order.status] ||
    order.display_status ||
    order.status ||
    "—";

  return (
    <section className={`${publicView ? "customer-document" : "print-only"} workshop-document hp-print-order`}>
      <DocumentHeader shop={tenant} />

      <div className="hp-print-titlebar">
        <strong>
          ORDEM DE SERVIÇO Nº{" "}
          {order.number || "—"}
        </strong>
        <span>{fullDate(order.entered_on)}</span>
        <strong>STATUS: {String(status).toUpperCase()}</strong>
      </div>

      <section className="hp-print-customer">
        <div><b>Cliente:</b> {customerName}</div>
        {!publicView && <div><b>Endereço:</b> {customerAddress}</div>}
        {!publicView && <div className="hp-print-two">
          <span><b>Telefones:</b> {customerPhone}</span>
          <span><b>Docs:</b> {customerDocument}</span>
        </div>}
        <div className="hp-print-two">
          <span><b>Veículo:</b> {vehicleLabel}</span>
          <span className="document-plate"><b>Placa:</b> <VehiclePlate value={plate === "—" ? "" : plate} compact /></span>
        </div>
        <div className="hp-print-two">
          <span><b>Ano fabricação / modelo:</b> {year}</span>
          <span><b>Cor:</b> {vehicle?.color || "Não informado"}</span>
        </div>
        <div className="hp-print-two">
          <span><b>KM:</b> {mileage}</span>
          <span><b>Combustível:</b> {vehicle?.fuel || "Não informado"}</span>
        </div>
        <div><b>Chassi:</b> {chassis}</div>
      </section>

      <section className="hp-print-section">
        <h2>SERVIÇOS:</h2>
        <table className="hp-print-table hp-print-services">
          <thead>
            <tr><th>Descrição</th><th>Valor</th></tr>
          </thead>
          <tbody>
            {services.length ? (
              services.map((item: Entity) => (
                <tr key={item.id}>
                  <td>{item.discounted ? <><s>{item.name}</s> (Desconto integral)</> : item.name}</td>
                  <td>{item.discounted ? <><s>{money(itemGross(item))}</s> {money(0)}</> : money(itemGross(item))}</td>
                </tr>
              ))
            ) : (
              <tr><td>Nenhum serviço informado.</td><td>—</td></tr>
            )}
          </tbody>
          <tfoot>
            <tr>
              <th>TOTAL SERVIÇOS:</th>
              <th>{money(services.reduce((sum: number, i: Entity) => sum + itemNet(i), 0))}</th>
            </tr>
          </tfoot>
        </table>
      </section>

      <section className="hp-print-section">
        <h2>PRODUTOS:</h2>
        <table className="hp-print-table hp-print-products">
          <thead>
            <tr>
              <th>Descrição</th>
              <th>Valor Unitário</th>
              <th>Qtde.</th>
              <th>Total</th>
            </tr>
          </thead>
          <tbody>
            {products.length ? (
              products.map((item: Entity) => (
                <tr key={item.id}>
                  <td>{item.discounted ? <><s>{item.name}</s> (Desconto integral)</> : item.name}</td>
                  <td>{item.discounted ? <s>{money(item.price)}</s> : money(item.price)}</td>
                  <td>{item.quantity}</td>
                  <td>{item.discounted ? <><s>{money(itemGross(item))}</s> {money(0)}</> : money(itemGross(item))}</td>
                </tr>
              ))
            ) : (
              <tr><td>Nenhum produto informado.</td><td>—</td><td>—</td><td>—</td></tr>
            )}
          </tbody>
          <tfoot>
            <tr>
              <th>TOTAL PRODUTOS:</th>
              <th />
              <th />
              <th>{money(products.reduce((sum: number, i: Entity) => sum + itemNet(i), 0))}</th>
            </tr>
          </tfoot>
        </table>
      </section>

      {(rejectedItems.length > 0 || (!publicView && (order.problem || order.notes))) && (
        <section className="hp-print-notes">
          {!publicView && order.problem && (
            <p><b>Relato do cliente:</b> {order.problem}</p>
          )}
          {!publicView && order.notes && (
            <p><b>Observações:</b> {order.notes}</p>
          )}
          {rejectedItems.length > 0 && <p><b>Itens não aprovados pelo cliente: </b>
            {rejectedItems.map((item: Entity) => `${item.quantity}× ${item.name}`).join("; ")}
            {" · Total não aprovado: "}<b>{money(rejectedItems.reduce((sum: number, item: Entity) => sum + itemGross(item), 0))}</b>
          </p>}
        </section>
      )}

      {order.payment_summary && <section className="hp-print-observations">
        <h2>PAGAMENTOS REALIZADOS</h2>
        <p><strong>{order.payment_summary.status === "paid" ? "PAGO · OS QUITADA" : "PAGAMENTO PARCIAL"}</strong></p>
        <table><thead><tr><th>Forma de pagamento</th><th>Data do pagamento</th><th>Valor pago</th></tr></thead><tbody>
          {order.payment_summary.payments.map((p:Entity,n:number)=><tr key={n}><td>{p.method}{p.method === "Cartão de crédito" && p.installments > 1 ? ` · ${p.installments} parcelas` : ""}</td><td>{fullDate(p.date)}</td><td>{money(p.amount)}</td></tr>)}
        </tbody></table>
        <p>Total cobrado: <strong>{money(order.payment_summary.total)}</strong> · Total pago: <strong>{money(order.payment_summary.paid)}</strong> · Saldo a pagar: <strong>{money(order.payment_summary.balance)}</strong></p>
      </section>}
      <DocumentTerms shop={tenant} validUntil={order.quote_valid_until} />
      <footer className="hp-print-footer">
        {!publicView && (
<div className="hp-print-dates">
          <p><b>DATA ENTRADA:</b> {fullDate(order.entered_on)}</p>
          <p><b>DATA FINALIZAÇÃO:</b> {fullDate(order.completed_on)}</p>
          <div className="hp-print-signature">
            <span />
            Assinatura Oficina
          </div>
          <div className="hp-print-signature">
            <span />
            Assinatura Cliente
          </div>
        </div>
        )}
        <div className="hp-print-totalbox">
          <h2>TOTAL</h2>
          <div><span>{itemDiscountTotal(order.items) ? "BRUTO SERVIÇOS:" : "TOTAL SERVIÇOS:"}</span><strong>{money(serviceTotal)}</strong></div>
          <div><span>{itemDiscountTotal(order.items) ? "BRUTO PRODUTOS:" : "TOTAL PRODUTOS:"}</span><strong>{money(productTotal)}</strong></div>
          <div><span>(-) DESCONTO:</span><strong>{money(discount)}</strong></div>
          <div className="hp-print-grand-total">
            <span>{order.payment_summary ? "TOTAL DA OS:" : "TOTAL A PAGAR:"}</span><strong>{money(total)}</strong>
          </div>
        </div>
      </footer>
    </section>
  );
}
