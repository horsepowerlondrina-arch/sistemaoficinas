import test from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { AppContext } from "../src/lib/context";
import { Orders } from "../src/pages/Orders";
import { OrderTable } from "../src/components/OrderTable";
import type { Order } from "../src/lib/types";
import { isOrderOverdue, sortOrderList } from "../src/lib/orderList";
import { orderFilterStorageKey, saveOrderFilterSearch } from "../src/lib/orderFilterSession";

const order = (overrides: Partial<Order> = {}): Order => ({
  id: "os-1",
  number: 1,
  status: "open",
  kind: "order",
  display_status: "open",
  customer_id: "customer-1",
  vehicle_id: "vehicle-1",
  customer_name: "Cliente Teste",
  plate: "ABC1D23",
  brand: "Honda",
  model: "Civic",
  entered_on: "2026-10-10",
  due_on: "2026-10-12",
  km: 100,
  problem: "",
  notes: "",
  discount: 0,
  total: 125000,
  items: [],
  ...overrides,
});

function renderOrderTable(orders: Order[], role = "owner") {
  return renderToStaticMarkup(
    h(AppContext.Provider, {
      value: { session: { role } } as any,
      children: h(MemoryRouter, { children: h(OrderTable, { orders }) }),
    }),
  );
}

function renderOrders(role = "owner", path = "/ordens", phone?: string, orders = [order()]) {
  const context: any = {
    session: {
      role,
      user: { id: "user", name: "Admin", email: "admin@example.test" },
      tenant: { id: "tenant", name: "Oficina Teste" },
      tenants: [],
    },
    data: {
      orders,
      customers: phone === undefined ? [] : [{ id: "customer-1", phone }],
      vehicles: [],
      catalog: [],
      professionals: [],
      receivables: [],
      cash: [],
      installments: [],
    },
    notify: () => {},
  };
  return renderToStaticMarkup(
    h(AppContext.Provider, {
      value: context,
      children: h(MemoryRouter, {
        initialEntries: [path],
        children: h(Routes, {
          children: h(Route, { path: "/ordens", element: h(Orders) }),
        }),
      }),
    }),
  );
}

test("orders search stays visible and all filter controls are in one closed-by-default details panel", () => {
  const html = renderOrders();
  const searchIndex = html.indexOf('placeholder="Buscar cliente, placa, OS, peça, serviço ou observação..."');
  const panelIndex = html.indexOf('<details class="order-filter-panel">');
  assert.ok(searchIndex >= 0 && searchIndex < panelIndex);
  assert.ok(html.slice(panelIndex).includes("Filtros da consulta"));
  assert.match(html.slice(panelIndex), /Status da OS/);
  assert.match(html.slice(panelIndex), /Somente OS com itens não aprovados/);
  assert.match(html.slice(panelIndex), /Filtrar período por/);
  assert.match(html.slice(panelIndex), /type="date"/);
  assert.doesNotMatch(html.slice(panelIndex, html.indexOf("</details>", panelIndex)), /<details[^>]*open/);
  assert.match(html, /Aguardando aprovação/);
});
test("aguardando aprovação aparece nos filtros e mantém o tratamento de prazo do orçamento", () => {
  const html = renderOrders();
  assert.match(html, /Aguardando aprovação/);
  assert.equal(isOrderOverdue(order({status: "awaiting_approval", display_status: "awaiting_approval", due_on: "2020-01-01"}), "2026-12-03"), false);
});

test("orders table has requested columns, sorting controls, row navigation and mobile cards", () => {
  const html = renderOrderTable([order()]);
  const headers = ["OS / Cliente", "Veículo / Placa", "Abertura", "Previsão de entrega", "Status", "Valor"];
  let prior = -1;
  for (const header of headers) {
    const next = html.indexOf(header);
    assert.ok(next > prior, `Expected column ${header} in order`);
    prior = next;
  }
  assert.match(html, /order-sort-button/);
  assert.match(html, /<tr[^>]*role="link"[^>]*tabindex="0"/);
  assert.match(html, /class="orders-mobile-list"/);
  assert.match(html, /OS #1 · Cliente Teste/);
  assert.ok(html.includes("10/10/2026") && html.includes("12/10/2026"));
});

test("non-owner order lists do not expose order values", () => {
  const html = renderOrderTable([order()], "operator");
  assert.doesNotMatch(html, />Valor</);
  assert.doesNotMatch(html, /data-label="Valor"/);
  assert.match(html, /class="order-list-table order-list-table-no-value"/);
});

test("sort controls order OS numbers, vehicles, statuses, dates and amounts", () => {
  const low = order({ id: "low", number: 2, brand: "Chevrolet", status: "open", display_status: "open", entered_on: "2026-10-01", due_on: "2026-10-03", total: 100 });
  const high = order({ id: "high", number: 10, brand: "Honda", status: "ready", display_status: "ready", entered_on: "2026-10-04", due_on: "2026-10-05", total: 900 });
  assert.deepEqual(sortOrderList([low, high], "number", "asc").map((item) => item.id), ["low", "high"]);
  assert.deepEqual(sortOrderList([low, high], "vehicle", "asc").map((item) => item.id), ["low", "high"]);
  assert.deepEqual(sortOrderList([low, high], "status", "asc").map((item) => item.id), ["low", "high"]);
  assert.deepEqual(sortOrderList([high, low], "opening", "asc").map((item) => item.id), ["low", "high"]);
  assert.deepEqual(sortOrderList([low, high], "due", "desc").map((item) => item.id), ["high", "low"]);
  assert.deepEqual(sortOrderList([low, high], "total", "desc").map((item) => item.id), ["high", "low"]);
});

test("only overdue delivery dates on unfinished, uncancelled OS are marked", () => {
  assert.equal(isOrderOverdue(order({ due_on: "2026-10-13" }), "2026-10-14"), true);
  assert.equal(isOrderOverdue(order({ due_on: "2026-10-14" }), "2026-10-14"), false);
  assert.equal(isOrderOverdue(order({ status: "quote", due_on: "2026-10-01" }), "2026-10-14"), false);
  assert.equal(isOrderOverdue(order({ status: "completed", due_on: "2026-10-01" }), "2026-10-14"), false);
  assert.equal(isOrderOverdue(order({ status: "cancelled", due_on: "2026-10-01" }), "2026-10-14"), false);
  assert.equal(isOrderOverdue(order({ status: "working", due_on: "2026-10-13" }), "2026-10-14"), true);
});

test("returning to the OS list shows session filters immediately, while an explicit URL takes precedence", () => {
  const saved = new Map<string, string>();
  const storage = {
    getItem: (key: string) => saved.get(key) || null,
    setItem: (key: string, value: string) => { saved.set(key, value); },
  };
  const key = orderFilterStorageKey("tenant", "user");
  saveOrderFilterSearch(storage, key, "status=completed&basis=completion&from=2026-10-01&to=2026-10-31");
  const original = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "sessionStorage", { configurable: true, value: storage });
  try {
    const restored = renderOrders();
    assert.match(restored, /0 ordens de serviço/);
    assert.match(restored, /value="2026-10-01"/);
    assert.match(restored, /value="2026-10-31"/);
    const explicit = renderOrders("owner", "/ordens?status=active");
    assert.match(explicit, /1 ordens de serviço/);
  } finally {
    if (original) Object.defineProperty(globalThis, "sessionStorage", original);
    else Reflect.deleteProperty(globalThis, "sessionStorage");
  }
});

test("a palavra-chave é restaurada com os filtros e com o modo Kanban", () => {
  const original = Object.getOwnPropertyDescriptor(globalThis, "sessionStorage");
  Object.defineProperty(globalThis, "sessionStorage", {
    configurable: true,
    value: {
      getItem: (key: string) => key === orderFilterStorageKey("tenant", "user")
        ? "view=kanban&status=open&from=2026-10-01&to=2026-10-31&keyword=Cliente+Teste"
        : null,
    },
  });
  try {
    const html = renderOrders();
    assert.match(html, /value="Cliente Teste"/);
    assert.match(html, /aria-label="Ordens de serviço em Kanban"/);
    assert.match(html, /href="\/ordens\/os-1"/);
  } finally {
    if (original) Object.defineProperty(globalThis, "sessionStorage", original);
    else Reflect.deleteProperty(globalThis, "sessionStorage");
  }
});

test("Kanban usa os filtros aplicados, mantém colunas selecionadas e abre os detalhes", () => {
  const board = (html: string) => html.split('aria-label="Ordens de serviço em Kanban"')[1];
  const html = board(renderOrders("owner", "/ordens?view=kanban&status=open,working&from=2026-10-01&to=2026-10-31"));
  assert.match(html, /href="\/ordens\/os-1"/);
  assert.match(html, /aria-label="Em execução"/);
  assert.match(html, /class="order-kanban-stack" role="group" aria-label="Cartões: Aberta" tabindex="0"/);
  assert.doesNotMatch(html, /aria-label="Cancelada"/);
  const outOfRange = board(renderOrders("owner", "/ordens?view=kanban&status=open&from=2026-10-11"));
  assert.match(outOfRange, /Nenhuma OS/);
  assert.doesNotMatch(outOfRange, /href="\/ordens\/os-1"/);
  const operator = board(renderOrders("operator", "/ordens?view=kanban&status=all"));
  assert.doesNotMatch(operator, /R\$|aria-label="A receber"/);
});

test("Kanban makes cards draggable only with an available destination and omits the move selector", () => {
  const html = renderOrders("owner", "/ordens?view=kanban&status=open,working");
  assert.match(html, /order-kanban-card"[^>]*draggable="true"/);
  assert.doesNotMatch(html, /Mover para|aria-label="Mover OS/);
  const noDestination = renderOrders("owner", "/ordens?view=kanban&status=open,awaiting_payment");
  assert.match(noDestination, /order-kanban-card"[^>]*draggable="false"/);
});


test("Kanban opens the linked customer's WhatsApp separately from the OS details", () => {
  const path = "/ordens?view=kanban&status=open";
  const html = renderOrders("owner", path, "+55 (43) 99999-0000 / (43) 3333-0000");
  assert.match(html, /href="\/ordens\/os-1"[^>]*>.*?<\/a><a[^>]*href="https:\/\/wa\.me\/5543999990000"/);
  assert.doesNotMatch(renderOrders("operator", path, "(43) 99999-0000"), /wa\.me/);
  assert.doesNotMatch(renderOrders("owner", path, "123"), /wa\.me/);
});

test("filtro de não aprovados funciona na lista e no Kanban e mantém os outros filtros", () => {
  const rejected = order({ id: "rejected", customer_name: "Cliente recusou", items: [{ id: "item", kind: "service", name: "Reparo", not_approved: 1 }] });
  const restored = order({ id: "restored", customer_name: "Cliente autorizou", items: [{ id: "item", kind: "service", name: "Reparo", not_approved: 0 }] });
  for (const view of ["list", "kanban"]) {
    const html = renderOrders("owner", `/ordens?status=open&view=${view}&notApproved=1`, undefined, [rejected, restored]);
    assert.match(html, /Cliente recusou/);
    assert.doesNotMatch(html, /Cliente autorizou/);
    assert.match(html, /2 filtros aplicados/);
  }
});
