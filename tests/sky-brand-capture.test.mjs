import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../extension/horse-power/sky.js", import.meta.url), "utf8");
const sent = [];
const parseAndSend = vm.runInNewContext(
  source.slice(0, source.indexOf("  function findCartAction")) +
    "return async card => addItem(extractProduct(card)); })()",
  {
    window: { hpSendCapture: async payload => { sent.push(payload); return { number: 42 }; } },
    crypto: { randomUUID: () => "test" },
    location: { href: "https://cliente.skypecas.com.br/" },
    toast() {},
  },
);

test("Sky sends the manufacturer when it is beside the product name", async () => {
  await parseAndSend({
    innerText: "Cód. Fáb: TEST01\nFILTRO DE TESTE Marca: WEGA\nR$ 17,76/UN\nEstoque: 2",
  });
  assert.equal(sent.at(-1).brand, "WEGA");
  assert.equal(sent.at(-1).name, "FILTRO DE TESTE");
});

test("Sky reads structured brand when the name and brand render on one line", async () => {
  await parseAndSend({
    innerText: "Cód. Fáb: TEST02\nFILTRO DE TESTE WEGA\nR$ 17,76/UN\nEstoque: 2",
    querySelectorAll: () => [{ getAttribute: name => name === "data-brand" ? "WEGA" : null }],
  });
  assert.equal(sent.at(-1).brand, "WEGA");
  assert.equal(sent.at(-1).name, "FILTRO DE TESTE");
});

test("Sky uses the product name and supplier after stock and tax in the real card layout", async () => {
  const name = "FILTRO DE COMBUSTIVEL BLINDADO";
  await parseAndSend({
    innerText: [
      name + " - WEGA", "Cód. Fab.: FCI1660 N/N: 78146Y", "Cód. Fáb: FCI1660",
      "N/N: 78146Y", "Cód. Aux: FFRV7O6L", "R$ 11,82/UN.", "R$ 10,10 + 1,72(Impostos)",
      "Estoque: 428 E.F.", name, "WEGA", "Aplicação Similar Informações", "+ Adicionar no Carrinho",
    ].join("\n"),
    querySelector: selector => ({ innerText: selector === ".nome" ? name : "WEGA" }),
  });
  assert.equal(sent.at(-1).name, name);
  assert.equal(sent.at(-1).brand, "WEGA");
  assert.equal(sent.at(-1).cost, 1182);
});
