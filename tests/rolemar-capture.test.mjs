import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const script = readFileSync(new URL("../extension/horse-power/rolemar.js", import.meta.url), "utf8");
const parser = vm.runInNewContext(script.slice(0, script.indexOf("  const panel =")) + "return extract; })()", { window: {}, getComputedStyle: node => node.style ?? { color: "rgb(0, 0, 0)", textDecorationLine: "none" } });
const card = (innerText, qty) => ({ innerText, querySelectorAll: () => qty ? [{ value: String(qty) }] : [] });

test("Rolemar search captures the final price with ST", () => {
  const item = parser(card("TDI1003 | PERFECT\nSIMILARES\nTERMINAL DE DIRECAO LD\nR$ 30,70\nST\nR$ 5,21\nR$ 35,91\nAdicionar", 2), false);
  assert.equal(item.code, "TDI1003");
  assert.equal(item.brand, "PERFECT");
  assert.equal(item.cost, 3591);
  assert.equal(item.quantity, 2);
});

test("Rolemar cart rows are not captured after removing bulk send", () => {
  assert.equal(parser(card("PERFECT | TDI1003\nTERMINAL DE DIRECAO LD\nTOTAL\nR$ 71,82", 2)), null);
  assert.ok(!script.includes("sendAllCart"));
});

test("Rolemar rejects uncertain totals and truncated data", () => {
  assert.equal(parser(card("TDI1003 | PERFE...\nTERMINAL DE DIRECAO LD\nR$ 30,70\nR$ 5,21\nR$ 35,91\nAdicionar", 1), false), null);
  assert.equal(parser(card("TDI1003 | PERFECT\nTERMINAL DE DIRECAO LD\nR$ 30,70\nR$ 5,21\nR$ 30,70\nAdicionar", 1), false), null);
});

test("Rolemar plate filling targets the visible POR PLACA field only", () => {
  const source = readFileSync(new URL("../extension/horse-power/rolemar-plate.js", import.meta.url), "utf8");
  const makeInput = (placeholder, visible = true) => ({
    type: "text", placeholder, getClientRects: () => visible ? [1] : [],
    getAttribute: () => "", closest: () => null, value: "",
    dispatchEvent() {},
  });
  const plate = makeInput("POR PLACA");
  const search = makeInput("Pesquisar produtos");
  const hidden = makeInput("Placa", false);
  const extract = vm.runInNewContext(
    source.slice(0, source.indexOf("  function render(")) + "context = { connected: true, expires: Date.now()+60000, plate:'ABC1D23', connectionId:'test' }; return fill; })()",
    { window: {}, document: { querySelectorAll: () => [plate, search, hidden], getElementById: () => null },
      getComputedStyle: () => ({ visibility: "visible" }), HTMLInputElement: function(){}, Event: function(){} }
  );
  assert.match(extract(), /Placa preenchida/);
  assert.equal(plate.value, "ABC1D23");
  assert.equal(search.value, "");
  assert.equal(hidden.value, "");
});

test("Rolemar shows the Sky notice for success, duplicates and errors", async () => {
  const timers = [];
  const nodes = [];
  const makeNode = () => ({
    id: "", textContent: "", children: [],
    classList: { values: new Set(), add(name) { this.values.add(name); }, remove(name) { this.values.delete(name); }, contains(name) { return this.values.has(name); } },
    setAttribute() {}, append(...items) { this.children.push(...items); },
  });
  const cardNode = makeNode();
  cardNode.innerText = "TDI1003 | PERFECT\nSIMILARES\nTERMINAL DE DIRECAO LD\nR$ 30,70\nST\nR$ 5,21\nR$ 35,91\nAdicionar";
  cardNode.querySelectorAll = selector => selector === "input" ? [{ value: "2" }] : [];
  cardNode.querySelector = () => null;
  const add = makeNode();
  add.innerText = "Adicionar";
  add.parentElement = cardNode;
  cardNode.parentElement = null;
  const document = {
    body: { append(node) { nodes.push(node); }, querySelectorAll(selector) { return selector === "button,a,div,span" ? [add] : []; } },
    createElement: () => makeNode(),
  };
  const results = [{ label: "OS #42", number: 42 }, { duplicate: true, number: 42 }, new Error("Conexão expirada.")];
  const window = {
    hpMinimizePanel() {}, hpOpenQuote() {},
    hpSendCapture: async () => { const result = results.shift(); if (result instanceof Error) throw result; return result; },
    hpCaptureStatus: async () => "Conectada",
  };
  vm.runInNewContext(script, {
    window, document, MutationObserver: class { observe() {} },
    crypto: { randomUUID: () => "capture-test" },
    setTimeout: fn => (timers.push(fn), timers.length),
    clearTimeout() {},
  });
  const panel = nodes[0];
  const notice = nodes[1];
  const button = cardNode.children[0];
  assert.equal(notice.id, "hp-sky-toast");
  await button.onclick({ preventDefault() {}, stopPropagation() {} });
  assert.equal(notice.textContent, "Peça salva: OS #42");
  assert.ok(notice.classList.contains("show"));
  assert.equal(button.textContent, "✓ Enviado");
  assert.ok(button.classList.contains("hp-added"));
  await button.onclick({ preventDefault() {}, stopPropagation() {} });
  assert.equal(notice.textContent, "Peça já enviada. Ajuste a quantidade na Horse Power.");
  assert.equal(panel.children[0].textContent, notice.textContent);
  timers.at(-1)();
  assert.equal(button.textContent, "Enviar à Horse Power");
  assert.ok(!button.classList.contains("hp-added"));
  await button.onclick({ preventDefault() {}, stopPropagation() {} });
  assert.equal(notice.textContent, "Conexão expirada.");
  assert.equal(button.textContent, "Enviar à Horse Power");
  assert.ok(!button.classList.contains("hp-added"));
});


test("Rolemar prefers the green price over a crossed-out price and ST", () => {
  const element = card("TEST01 | WEGA\nFILTRO\nR$ 47,00\nR$ 15,18\nR$ 2,58\nR$ 17,76\nAdicionar", 1);
  const price = (innerText, color, textDecorationLine = "none") => ({
    innerText, style: { color, textDecorationLine }, getClientRects: () => [1], children: [], parentElement: element,
  });
  const amounts = [
    price("R$ 47,00", "rgb(164, 193, 26)", "line-through"),
    price("R$ 15,18", "rgb(0, 0, 0)"),
    price("R$ 2,58", "rgb(0, 0, 0)"),
    price("R$ 17,76", "rgb(164, 193, 26)"),
  ];
  element.querySelectorAll = selector => selector === "*" ? amounts : [{ value: "1" }];
  assert.equal(parser(element).cost, 1776);
});

test("Rolemar captures a single price with full identity from the tooltip", () => {
  const element = card("TEST/01... SIMILARES\nÓLEO SINTÉTICO\nR$ 43,73\nAdicionar", 12);
  element.querySelectorAll = selector => selector === "[title], [aria-label]"
    ? [{ getAttribute: key => key === "title" ? "TEST/01ABC | MAXON" : null }]
    : selector === "input" ? [{ value: "12" }] : [];
  const result = parser(element);
  assert.equal(result.code, "TEST/01ABC");
  assert.equal(result.brand, "MAXON");
  assert.equal(result.cost, 4373);
  assert.equal(result.quantity, 12);
  element.innerText = element.innerText.replace("Adicionar", "Sem Estoque\nSolicitar Reposição");
  assert.equal(parser(element), null);
});

test("Rolemar uses the portal's final-price field for the four available search cards", () => {
  const products = [
    ["JFO0H00 | WEGA", "17,76", 1776],
    ["MX0344/LAMOAT2368 | MAXON OIL", "43,73", 4373],
    ["85400 | INDISA", "1.506,60", 150660],
    ["26739 | FLORIO", "26,80", 2680],
  ];
  for (const [id, finalPrice, expected] of products) {
    const element = card(id + "\nPRODUTO\nR$ 99,99\nR$ " + finalPrice + "\nAdicionar", 1);
    element.querySelectorAll = selector => selector === ".final-price"
      ? [{ innerText: "R$ " + finalPrice, getClientRects: () => [1] }]
      : selector === "input" ? [{ value: "1" }] : [];
    assert.equal(parser(element).cost, expected);
  }
});

test("Rolemar captures spaced manufacturer codes such as the HIPPER disc", () => {
  const item = parser(card("HF 325J | HIPPER\nDISCO DE FREIO DIANTEIRO VENTILADO\nR$ 101,81\nST\nR$ 17,27\nR$ 119,08\nAdicionar", 2));
  assert.equal(item.code, "HF 325J");
  assert.equal(item.brand, "HIPPER");
  assert.equal(item.cost, 11908);
  assert.equal(item.quantity, 2);
});
