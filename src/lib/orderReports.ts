import { itemDiscountTotal, itemNet, generalDiscount } from "../../shared/orderItemDiscount";
import { today, type Entity, type Order, type Workspace } from "./types";
import { displayStatus, workshopDate, hasMissingProductCost } from "./workflow";

export type OrderFilters = {
  from: string;
  to: string;
  basis: "opening" | "completion" | "payment";
  statuses: string[];
  notApproved?: boolean;
};
export const dateBasisLabel = {
  opening: "Data de abertura",
  completion: "Data de finalização",
  payment: "Data de pagamento (crédito em caixa)",
};
export const reportNote =
  "O resultado estimado considera o faturamento líquido de descontos, os custos registrados e as taxas efetivamente suportadas pela oficina nas vendas confirmadas. Juros de parcelamento são apresentados separadamente e não integram o faturamento da OS. Despesas gerais, impostos e mão de obra interna sem custo registrado não estão incluídos. OS com custos de peças desconhecidos ficam fora do resultado total.";
export const paymentPeriodNote =
  "O período considera apenas valores creditados no caixa no intervalo. O valor da OS, o saldo do cliente e o cartão a liquidar são referências da situação atual do atendimento. Não some esses saldos entre períodos.";
export const completionPeriodNote =
  "A seleção por abertura ou finalização inclui somente OS finalizadas. Recebimentos, saldo do cliente e cartão a liquidar abrangem toda a OS até hoje, inclusive pagamentos fora do período selecionado.";
const number = (value: unknown) => Number(value || 0);
const date = (value: string) =>
  /^\d{4}-\d{2}-\d{2}$/.test(value || "") ? value : workshopDate(value || "");

type ReportData = Pick<Workspace, "receivables" | "cash" | "installments">;

/** The cash ledger is authoritative for credited amounts; a confirmed credit sale may settle later. */
function reportEntries(order: Order, data: ReportData) {
  const receipts = new Map(data.receivables.filter(r => r.order_id === order.id).map(r => [r.id, r]));
  const installments = new Map(data.installments.map(i => [i.id, i]));
  const currentDay = today();
  return data.cash.filter(c => receipts.has(c.receivable_id)).map(c => {
    const receipt = receipts.get(c.receivable_id)!;
    const part = installments.get(c.installment_id);
    const method = String(c.method || "—");
    const gross = number(c.gross_amount ?? c.amount);
    const fee = number(c.fee_amount);
    const group = part && method === "Cartão de crédito"
      ? data.installments.filter(i => i.receivable_id === receipt.id && i.method === method && i.status === "paid" && i.paid_at === part.paid_at)
      : part ? [part] : [];
    // Credit sales are recorded in one cash entry for all of their installments.
    const principal = group.length && group.every(i => i.principal != null)
      ? group.reduce((sum, i) => sum + number(i.principal), 0) : gross;
    const configuredInterest = group.length && group.every(i => i.interest_bps != null)
      ? Math.round(principal * number(group[0].interest_bps) / 10000)
      : receipt.method !== "Misto" && receipt.interest_bps != null
        ? Math.round(principal * number(receipt.interest_bps) / 10000) : null;
    const passed = group.some(i => i.pass_card_fee === 1 || i.pass_card_fee === true);
    const explicitNoPass = group.length > 0 && group.every(i => i.pass_card_fee === 0 || i.pass_card_fee === false);
    const surcharge = explicitNoPass ? 0 : configuredInterest !== null
      ? Math.min(fee, Math.max(0, gross - principal - configuredInterest))
      : passed ? Math.min(fee, Math.max(0, gross - principal)) : 0;
    const day = date(part?.paid_at || c.created_at);
    const cardSale = method === "Cartão de crédito" && part?.status === "paid" ? String(receipt.card_sale_on || "") : "";
    return {
      ...c, receivable_id: String(c.receivable_id), method, day, cardSale, principal, gross, fee, surcharge,
      workshopFee: fee - surcharge,
      interest: Math.max(0, gross - principal - surcharge),
      net: number(c.amount),
    };
  }).filter(entry => (entry.day && entry.day <= currentDay) || (entry.cardSale && entry.cardSale <= currentDay));
}

export function orderPayments(order: Order, data: ReportData) {
  const currentDay = today();
  return reportEntries(order, data).filter(entry => entry.day && entry.day <= currentDay);
}

export function paymentsInPeriod(result: OrderResult, filters: OrderFilters) {
  return filters.basis === "payment"
    ? result.payments.filter(p => (!filters.from || p.day >= filters.from) && (!filters.to || p.day <= filters.to))
    : result.payments;
}

function paymentState(order: Order, data: ReportData, entries: ReturnType<typeof reportEntries>) {
  const receipts = data.receivables.filter(r => r.order_id === order.id);
  const customerPaid = receipts.reduce((sum, receipt) => {
    const parts = data.installments.filter(p => p.receivable_id === receipt.id);
    const paid = parts.filter(p => p.status === "paid");
    if (parts.length) return sum + paid.reduce((total, p) => total + number(p.gross), 0);
    if (receipt.status === "paid") return sum + number(receipt.gross_total || receipt.amount || order.total);
    return sum + entries.filter(e => e.receivable_id === receipt.id).reduce((total, e) => total + e.gross, 0);
  }, 0);
  const amountToCharge = receipts.length
    ? receipts.reduce((sum, receipt) => {
        const parts = data.installments.filter(p => p.receivable_id === receipt.id);
        return sum + (parts.length && parts.every(p => p.gross != null)
          ? parts.reduce((total,p)=>total+number(p.gross),0)
          : number(receipt.plan_configured ? (receipt.gross_total || receipt.amount || order.total) : (receipt.amount ?? order.total)));
      }, 0) : number(order.total);
  const balance = Math.max(0, amountToCharge - customerPaid);
  const pendingCard = entries.filter(e => e.cardSale && e.day > today()).reduce((sum,e) => sum + e.net, 0);
  return { customerPaid, amountToCharge, balance, pendingCard,
    paymentStatus: amountToCharge === 0 ? "Sem cobrança" : balance === 0 ? "Quitada" : customerPaid > 0 ? "Parcial" : "A receber" };
}

const normalizeOrderSearch = (value: string) =>
  value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().trim();

export function selectReportOrders(
  orders: Order[],
  filters: OrderFilters,
  data: Pick<Workspace, "receivables" | "cash" | "installments">,
  search = "",
  includeQuotes = false,
) {
  const keyword = normalizeOrderSearch(search);
  const inRange = (day: string) =>
    Boolean(day) &&
    (!filters.from || day >= filters.from) &&
    (!filters.to || day <= filters.to);
  return orders.filter((o) => {
    if (
      (!includeQuotes && ["quote", "awaiting_approval"].includes(o.status)) ||
      (filters.statuses.length && !filters.statuses.includes(displayStatus(o)))
    )
      return false;
    if (filters.notApproved && !o.items.some(item => item.not_approved)) return false;
    if (keyword) {
      const identity = `${o.number} ${o.customer_name} ${o.plate} ${o.brand} ${o.model}`;
      const matches = (value: string) => normalizeOrderSearch(value).includes(keyword);
      if (!matches(identity) && !matches(o.notes || "") &&
        !o.items.some((item) => matches(String(item.name ?? "")))) return false;
    }
    return filters.basis === "payment"
      ? orderPayments(o, data).some((p) => inRange(p.day))
      : inRange(
          date(filters.basis === "opening" ? o.entered_on : o.completed_on),
        );
  });
}

export const finalizedReportOrders = (orders: Order[]) => orders.filter(o => o.status === "completed");

export function resultItem(item: Entity) {
  const quantity = number(item.quantity),
    price = number(item.price),
    cost = number(item.cost);
  const grossSale = Math.round(price * quantity),
    sale = itemNet(item),
    totalCost = Math.round(cost * quantity);
  return {
    ...item,
    name: String(item.name || ""),
    duration_seconds: item.duration_seconds as number | undefined,
    quantity,
    price,
    cost,
    grossSale,
    discounted: Boolean(item.discounted),
    itemDiscount: grossSale - sale,
    sale,
    totalCost,
    missingCost: item.kind === "product" && !(cost > 0),
    result: item.kind === "product" && !(cost > 0) ? null : sale - totalCost,
  };
}
export function orderResult(
  order: Order,
  data: Pick<Workspace, "receivables" | "cash" | "installments">,
) {
  const products = order.items
    .filter((i) => i.kind === "product" && !i.not_approved)
    .map(resultItem);
  const services = order.items
    .filter((i) => i.kind === "service" && !i.not_approved)
    .map(resultItem);
  const sum = (
    items: ReturnType<typeof resultItem>[],
    key: "sale" | "totalCost",
  ) => items.reduce((s, i) => s + i[key], 0);
  // The confirmed sale incurs the fee before the bank credits the account.
  const entries = reportEntries(order, data);
  const currentDay = today();
  const payments = entries.filter((entry) => entry.day && entry.day <= currentDay);
  const payment = paymentState(order,data,entries);
  const productSale = sum(products, "sale"),
    serviceSale = sum(services, "sale");
  const productCost = number(order.product_cost_total) > 0 ? number(order.product_cost_total) : sum(products, "totalCost"),
    serviceCost = sum(services, "totalCost");
  const fees = entries.reduce((s, p) => s + p.workshopFee, 0);
  const operatorFees = entries.reduce((s, p) => s + p.fee, 0);
  const passedFees = entries.reduce((s, p) => s + p.surcharge, 0);
  const total = number(order.total),
    result = hasMissingProductCost(order) ? null : total - productCost - serviceCost - fees;
  return {
    order,
    missingCost: hasMissingProductCost(order),
    products,
    services,
    payments,
    ...payment,
    operatorFees,
    passedFees,
    productSale,
    serviceSale,
    productGross: products.reduce((sum, item) => sum + item.grossSale, 0),
    serviceGross: services.reduce((sum, item) => sum + item.grossSale, 0),
    productCost,
    serviceCost,
    fees,
    total,
    discount: number(order.discount),
    itemDiscount: itemDiscountTotal(order.items),
    generalDiscount: generalDiscount(order.discount, order.items),
    result,
    margin: total && result !== null ? result / total : null,
  };
}
export type OrderResult = ReturnType<typeof orderResult>;
export function reportTotals(results: OrderResult[]) {
  return results.reduce(
    (s, r) => ({
      total: s.total + r.total,
      cost: s.cost + r.productCost + r.serviceCost,
      fees: s.fees + r.fees,
      result: s.result + (r.result ?? 0),
    }),
    { total: 0, cost: 0, fees: 0, result: 0 },
  );
}
export function reportPaymentTotals(results: OrderResult[], filters: OrderFilters) {
  const payments = results.flatMap(r => paymentsInPeriod(r, filters));
  return {
    gross: payments.reduce((sum, p) => sum + p.gross, 0),
    net: payments.reduce((sum, p) => sum + p.net, 0),
    principal: payments.reduce((sum, p) => sum + p.principal, 0),
    fees: payments.reduce((sum, p) => sum + p.workshopFee, 0),
    operatorFees: payments.reduce((sum, p) => sum + p.fee, 0),
    surcharge: payments.reduce((sum, p) => sum + p.surcharge, 0),
    interest: payments.reduce((sum, p) => sum + p.interest, 0),
    customerPaid: results.reduce((sum, r) => sum + r.customerPaid, 0),
    balance: results.reduce((sum, r) => sum + r.balance, 0),
    pendingCard: results.reduce((sum, r) => sum + r.pendingCard, 0),
  };
}
export function categoryRevenue(result: OrderResult) {
  const subtotal = result.productSale + result.serviceSale;
  const productDiscount = subtotal ? Math.round(result.generalDiscount * result.productSale / subtotal) : 0;
  const products = result.productSale - productDiscount;
  return { products, services: result.total - products };
}
export function categoryTotals(results: OrderResult[], hourlyRate: number) {
  const productCost = results.reduce((sum, r) => sum + r.productCost, 0);
  const productResult = results.some((r) => r.missingCost)
    ? null
    : results.reduce((sum, r) => sum + categoryRevenue(r).products, 0) - productCost;
  const serviceCost = results.reduce((sum, r) => sum + r.serviceCost, 0);
  const serviceResult = results.reduce((sum, r) => sum + categoryRevenue(r).services, 0) - serviceCost;
  const hours = hourlyRate > 0 ? Math.round(serviceResult * 100 / hourlyRate) / 100 : null;
  return { productCost, productResult, serviceCost, serviceResult, hours };
}
export const reportDate = (day: string) =>
  day ? date(day).split("-").reverse().join("/") : "—";
export const durationLabel = (seconds: number | undefined) =>
  seconds
    ? `${Number((seconds / 3600).toFixed(2)).toLocaleString("pt-BR")} h`
    : "—";
