import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const script = readFileSync(new URL("../extension/horse-power/supplier-cart.js", import.meta.url), "utf8");

async function fixture({
  brand = "Marca fictícia", copies = 1, requested = 3, fixedQuantity = 0, allowClaim = true,
} = {}) {
  const job = { source: "sky", code: "FIC-01", brand: "Marca fictícia", quantity: requested, expires: Date.now() + 10000 };
  let tick: () => Promise<void> = async () => {};
  let clicks = 0;
  let claims = 0;
  let stopped = false;
  const node = () => ({ children: [] as object[], textContent: "", setAttribute() {}, append(...children: object[]) { this.children.push(...children); } });
  const body = node();
  class Quantity {
    get value() { return this.current; }
    set value(value: string) { this.current = value; }
    current = "1";
    dispatchEvent() {}
    checkValidity() { return true; }
  }
  const quantity = new Quantity();
  const action = { isConnected: true, getClientRects: () => [1], matches: () => false, click() { clicks++; } };
  vm.runInNewContext(script, {
    document: { body, createElement: node, querySelectorAll: () => [] },
    Date,
    HTMLInputElement: Quantity,
    Event,
    getComputedStyle: () => ({ visibility: "visible" }),
    setInterval: (callback: typeof tick) => { tick = callback; return 1; },
    clearInterval: () => { stopped = true; },
    window: { hpSupplierCartProducts: () => Array.from({ length: copies }, () => ({
      code: job.code, brand, item: { isConnected: true }, action,
      quantityInput: fixedQuantity ? null : quantity, defaultQuantity: fixedQuantity || null,
    })) },
    chrome: { runtime: { sendMessage: async ({ type }: { type: string }) => {
      if (type === "HP_SUPPLIER_CART") return { job };
      claims++;
      return allowClaim ? { job } : {};
    } } },
  });
  await new Promise<void>(resolve => setImmediate(resolve));
  await tick();
  if (!stopped) await tick();
  return { clicks, claims, quantity: quantity.value };
}

test("supplier cart requests the exact product and OS quantity once", async () => {
  assert.deepEqual(await fixture(), { clicks: 1, claims: 1, quantity: "3" });
});

test("supplier cart pauses on variant mismatch, ambiguity or unspecified quantity", async () => {
  for (const input of [{ brand: "Outra marca" }, { copies: 2 }, { fixedQuantity: 1 }]) {
    assert.equal((await fixture(input)).clicks, 0);
  }
});

test("supplier cart skips a request already claimed in the tab", async () => {
  const result = await fixture({ allowClaim: false });
  assert.equal(result.claims, 1);
  assert.equal(result.clicks, 0);
});
