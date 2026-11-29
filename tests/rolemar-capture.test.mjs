import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const script = readFileSync(new URL("../extension/horse-power/rolemar.js", import.meta.url), "utf8");
const parser = vm.runInNewContext(script.slice(0, script.indexOf("  const panel =")) + "return extract; })()", { window: {} });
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
  assert.equal(parser(card("TDI1003 | PERFE...\nTERMINAL DE DIRECAO LD\nR$ 30,70\nR$ 5,21\nR$ 35,91", 1), false), null);
  assert.equal(parser(card("TDI1003 | PERFECT\nTERMINAL DE DIRECAO LD\nR$ 30,70\nR$ 5,21\nR$ 30,70", 1), false), null);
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
  cardNode.innerText = "TDI1003 | PERFECT\\nSIMILARES\\nTERMINAL DE DIRECAO LD\\nR$ 30,70\\nST\\nR$ 5,21\\nR$ 35,91\\nAdicionar";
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
