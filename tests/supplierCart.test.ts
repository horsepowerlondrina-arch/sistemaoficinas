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
    document: { body, createElement: node, querySelectorAll: () => [], getElementById: () => null },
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

function portalSearchFixture(source: "sky" | "rolemar") {
  const clicks: string[] = [];
  const events: string[] = [];
  class Input {
    type = "text";
    value = "";
    id = "part";
    name = "";
    placeholder = source === "sky" ? "Código da Peça" : "Por código";
    labels = [];
    readOnly = false;
    parentElement: object | null = null;
    getAttribute() { return null; }
    getClientRects() { return [1]; }
    matches() { return false; }
    closest() { return null; }
    dispatchEvent(event: { type: string; key?: string }) { events.push(event.key || event.type); }
  }
  // Simulate the browser prototype setter used by React and other controlled forms.
  Object.defineProperty(Input.prototype, "value", {
    set(value: string) { Object.defineProperty(this, "value", { value, writable: true, configurable: true }); },
  });
  const field = new Input();
  const unrelated = Object.assign(new Input(), { placeholder: "Código de barras" });
  const action = (name: string) => ({
    innerText: "", getAttribute: (attr: string) => attr === "title" || attr === "aria-label" ? "Buscar" : null,
    getClientRects: () => [1], matches: () => false, closest: () => null, contains: () => false,
    click: () => clicks.push(name),
  });
  const global = action("busca distante");
  const local = action("busca da peça");
  const root = { parentElement: null, querySelectorAll: () => source === "sky" ? [local, global] : [] };
  field.parentElement = { parentElement: root, querySelectorAll: () => source === "sky" ? [local] : [] };
  const fill = vm.runInNewContext(script.slice(0, script.indexOf("  function showStatus")) + "return fillSearch; })()", {
    HTMLInputElement: Input,
    Event,
    KeyboardEvent: class { key: string; constructor(readonly type: string, init: { key: string }) { this.key = init.key; } },
    document: { querySelectorAll: () => [field, unrelated], getElementById: () => null },
    getComputedStyle: () => ({ visibility: "visible" }),
  });
  const job = { source, code: "FIC-01" };
  const attempt = { input: null, openedMode: false };
  return { start: () => fill(job, attempt), field, unrelated, clicks, events };
}

test("Sky uses the icon next to the code field instead of a distant search control", () => {
  const page = portalSearchFixture("sky");
  assert.equal(page.start(), false);
  assert.equal(page.field.value, "FIC-01");
  assert.equal(page.unrelated.value, "");
  assert.equal(page.start(), true);
  assert.deepEqual(page.clicks, ["busca da peça"]);
});

test("Rolemar can submit a code field whose search is handled by Enter", () => {
  const page = portalSearchFixture("rolemar");
  assert.equal(page.start(), false);
  assert.equal(page.start(), true);
  assert.deepEqual(page.events, ["input", "change", "Enter", "Enter"]);
  assert.deepEqual(page.clicks, []);
});

test("Sky checks the description of a brandless capture and strips only its matching code suffix", () => {
  const describe = vm.runInNewContext(
    script.slice(0, script.indexOf("  function showStatus")) + "return productDescription; })()",
  );
  assert.equal(describe("Kit de distribuição · FIC-01", "FIC-01"), "KIT DE DISTRIBUICAO");
  assert.equal(describe("KIT DE DISTRIBUIÇÃO", "FIC-01"), "KIT DE DISTRIBUICAO");
  assert.notEqual(describe("Kit de distribuição · FIC-02", "FIC-01"), "KIT DE DISTRIBUICAO");
  assert.notEqual(describe("Correia de distribuição", "FIC-01"), "KIT DE DISTRIBUICAO");
});
