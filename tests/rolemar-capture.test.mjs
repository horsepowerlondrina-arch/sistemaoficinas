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

test("Rolemar cart converts line total into unit cost", () => {
  const item = parser(card("PERFECT | TDI1003\nTERMINAL DE DIRECAO LD\nTOTAL\nR$ 71,82", 2), true);
  assert.equal(item.code, "TDI1003");
  assert.equal(item.cost, 3591);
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
