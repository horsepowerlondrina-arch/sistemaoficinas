import { HORSE_POWER_EXTENSION_TENANT_ID } from "../shared/horsePowerExtension";
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { createDatabase } from "../server/db/database";
import {
  captureSchema,
  beginCapture,
  captureState,
  discardCapture,
  discardExtensionCapture,
  importCapture,
  finishCapture,
  suggestedPrice,
  updateCaptureFreight,
  updateStagedCaptureItem,
} from "../server/services/extension";
import { digest } from "../server/auth/session";
import { saveOrder } from "../server/services/workshop";
import { createShare, readShare } from "../server/services/sharing";
import { createApp } from "../server/app";
const ctx = { tenantId: HORSE_POWER_EXTENSION_TENANT_ID, userId: "u", role: "owner" };
test("extension capture accepts Sky and rejects removed external sources", () => {
  const parsed = captureSchema.parse({
    capture_id: randomUUID(), source: "sky", name: "Peça fictícia", code: "CF1", brand: "Marca teste", cost: 1000,
  });
  assert.deepEqual(parsed.vehicle, { plate: "", make: "", model: "", year: "", engine: "" });
  assert.throws(() => captureSchema.parse({ capture_id: randomUUID(), source: "tempario", name: "Serviço removido" }));
});
function fixture() {
  const db = createDatabase(":memory:");
  db.exec(`INSERT INTO tenants(id,name) VALUES('${HORSE_POWER_EXTENSION_TENANT_ID}','A'),('b','B'); INSERT INTO users VALUES('u','Test','test@example.com','unused'); INSERT INTO memberships VALUES('u','${HORSE_POWER_EXTENSION_TENANT_ID}','owner');
INSERT INTO orders(id,tenant_id,number,kind,status,guest_plate,entered_on,due_on,km,total) VALUES('o','${HORSE_POWER_EXTENSION_TENANT_ID}',1,'quote','quote','ABC1D23','2026-10-03','2026-10-03',0,0),('other','b',1,'quote','quote','','2026-10-03','2026-10-03',0,0);`);
  db.prepare("INSERT INTO sessions VALUES(?,?,?,?)").run(
    digest("session"),
    "u",
    HORSE_POWER_EXTENSION_TENANT_ID,
    Date.now() + 3600000,
  );
  return db;
}
const product = () => ({
  capture_id: randomUUID(),
  source: "sky",
  name: "Correia dentada",
  code: "CT100",
  brand: "Marca A",
  cost: 10000,
  quantity: 2,
});
test("Sky capture is unavailable to another workshop with its own order", async () => {
  const db = fixture();
  try {
    await assert.rejects(
      beginCapture(db, { tenantId: "b", userId: "u", role: "owner" }, "other", "session"),
      /somente para a Horse Power/,
    );
  } finally {
    db.close();
  }
});
test("capture connection uses the registered vehicle or a normalized guest plate", async () => {
  const db = fixture();
  try {
    assert.equal(
      (await beginCapture(db, ctx, "o", "session")).plate,
      "ABC1D23",
    );
    db.exec("UPDATE orders SET guest_plate='abc-1234' WHERE id='o'");
    assert.equal(
      (await beginCapture(db, ctx, "o", "session")).plate,
      "ABC1234",
    );
    db.exec(`INSERT INTO customers(id,tenant_id,name) VALUES('customer','${HORSE_POWER_EXTENSION_TENANT_ID}','Cliente');
      INSERT INTO vehicles(id,tenant_id,customer_id,plate,brand,model,year) VALUES('vehicle','${HORSE_POWER_EXTENSION_TENANT_ID}','customer','def-2a34','Fiat','Uno',2020);
      UPDATE orders SET customer_id='customer',vehicle_id='vehicle' WHERE id='o';`);
    assert.equal(
      (await beginCapture(db, ctx, "o", "session")).plate,
      "DEF2A34",
    );
    db.exec(
      "UPDATE orders SET vehicle_id=NULL,guest_plate='SEM PLACA' WHERE id='o'",
    );
    assert.equal((await beginCapture(db, ctx, "o", "session")).plate, "");
  } finally {
    db.close();
  }
});
test("expired Sky capture can reconnect, retry a pending item once and keep cleanup tenant-scoped", async () => {
  const db = fixture();
  try {
    const batchId = randomUUID();
    const first = await beginCapture(db, ctx, "o", "session", 0, batchId);
    const pendingItem = { ...product(), capture_id: randomUUID() };
    db.prepare("UPDATE capture_sessions SET expires_at=? WHERE token_hash=?")
      .run(Date.now() - 1000, digest(first.token));
    await assert.rejects(importCapture(db, first.token, pendingItem), /expirada/);

    db.exec(`INSERT INTO users VALUES('user-b','Test B','test-b@example.com','unused');
      INSERT INTO memberships VALUES('user-b','b','owner');`);
    db.prepare("INSERT INTO sessions VALUES(?,?,?,?)").run(
      digest("session-b"), "user-b", "b", Date.now() + 3600000,
    );
    db.prepare(`INSERT INTO capture_sessions(token_hash,tenant_id,user_id,session_hash,order_id,expires_at,batch_id,freight_total)
      VALUES(?,?,?,?,?,?,?,0)`).run(
      digest("expired-session-b"), "b", "user-b", digest("session-b"), "other",
      Date.now() - 2000, randomUUID(),
    );

    const reconnected = await beginCapture(db, ctx, "o", "session", 0, batchId);
    assert.notEqual(reconnected.token, first.token);
    await assert.rejects(importCapture(db, first.token, pendingItem), /expirada/);
    assert.equal(
      Number(db.prepare("SELECT count(*) n FROM capture_sessions WHERE tenant_id='b'").get()!.n),
      1,
      "reconnecting in one workshop must not delete another workshop's expired session",
    );

    assert.equal((await importCapture(db, reconnected.token, pendingItem)).duplicate, false);
    assert.equal((await importCapture(db, reconnected.token, pendingItem)).duplicate, true);
    assert.equal((await captureState(db, ctx, "o")).staged_items.length, 1);
    assert.equal(Number(db.prepare("SELECT count(*) n FROM order_items WHERE order_id='o'").get()!.n), 0);
    await finishCapture(db, ctx, "o");
    assert.equal(Number(db.prepare("SELECT count(*) n FROM order_items WHERE order_id='o'").get()!.n), 1);
  } finally {
    db.close();
  }
});
test("Sky freight defaults to one purchase total and is redistributed proportionally", async () => {
  const db = fixture();
  try {
    const batch = randomUUID();
    const started = await beginCapture(db, ctx, "o", "session", 1750, batch);
    assert.equal(started.freight_total, 1750);
    await importCapture(db, started.token, {
      ...product(),
      capture_id: randomUUID(),
      code: "A100",
      name: "Peça A",
      cost: 10000,
      quantity: 1,
    });
    await importCapture(db, started.token, {
      ...product(),
      capture_id: randomUUID(),
      code: "B300",
      name: "Peça B",
      cost: 30000,
      quantity: 1,
    });
    const freightRows = db
      .prepare(
        "SELECT source_cost,freight_total FROM external_captures WHERE source='sky' ORDER BY source_cost",
      )
      .all()
      .map((row) => ({
        source_cost: Number(row.source_cost),
        freight_total: Number(row.freight_total),
      }));
    assert.equal(
      freightRows.reduce((sum, row) => sum + row.freight_total, 0),
      1750,
    );
    // UUID ordering may assign the remainder cent to either item.
    for (const row of freightRows)
      assert.ok(
        Math.abs(row.freight_total - (1750 * row.source_cost) / 40000) <= 0.5,
      );
    assert.equal(db.prepare("SELECT count(*) n FROM order_items").get()!.n, 0);
    assert.deepEqual(
      (await captureState(db, ctx, "o")).staged_items
        .map((r: any) => r.cost)
        .sort((a: number, b: number) => a - b),
      freightRows.map((row) => row.source_cost + row.freight_total),
    );
    await updateCaptureFreight(db, started.token, 2000);
    assert.deepEqual(
      db
        .prepare(
          "SELECT source_cost,freight_total FROM external_captures WHERE source='sky' ORDER BY source_cost",
        )
        .all()
        .map((row) => ({ ...row })),
      [
        { source_cost: 10000, freight_total: 500 },
        { source_cost: 30000, freight_total: 1500 },
      ],
    );
    assert.deepEqual(
      (await captureState(db, ctx, "o")).staged_items
        .map((r: any) => r.cost)
        .sort((a: number, b: number) => a - b),
      [10500, 31500],
    );
    assert.equal(
      db
        .prepare("SELECT freight_total FROM capture_sessions WHERE batch_id=?")
        .get(batch)!.freight_total,
      2000,
    );
  } finally {
    db.close();
  }
});

test("staged Sky items can change quantity, use zero to remove and only enter the order on conclude", async () => {
  const db = fixture();
  try {
    const started = await beginCapture(db, ctx, "o", "session", 0);
    await importCapture(db, started.token, {
      ...product(),
      quantity: 1,
      capture_id: randomUUID(),
    });
    let state = await captureState(db, ctx, "o");
    assert.equal(state.items.length, 0);
    assert.equal(state.staged_items.length, 1);
    const capture = state.staged_items[0];
    state = await updateStagedCaptureItem(db, ctx, "o", capture.id, {
      quantity: 4,
    });
    assert.equal(state.staged_items[0].quantity, 4);
    assert.equal(db.prepare("SELECT count(*) n FROM order_items").get()!.n, 0);

    await finishCapture(db, ctx, "o");
    const saved = db
      .prepare("SELECT quantity FROM order_items WHERE kind='product'")
      .get();
    assert.equal(saved!.quantity, 4);

    const next = await beginCapture(db, ctx, "o", "session", 0);
    await importCapture(db, next.token, {
      ...product(),
      code: "CT200",
      capture_id: randomUUID(),
      quantity: 1,
    });
    state = await captureState(db, ctx, "o");
    const removable = state.staged_items[0];
    state = await updateStagedCaptureItem(db, ctx, "o", removable.id, {
      quantity: 0,
    });
    assert.equal(state.staged_items.length, 0);
  } finally {
    db.close();
  }
});


test("discarding a Sky capture leaves the order untouched", async () => {
  const db = fixture();
  try {
    const started = await beginCapture(db, ctx, "o", "session", 0);
    await importCapture(db, started.token, {
      ...product(),
      capture_id: randomUUID(),
      quantity: 4,
    });
    assert.equal((await captureState(db, ctx, "o")).staged_items.length, 1);
    const discarded = await discardCapture(db, ctx, "o");
    assert.equal(discarded.staged_items.length, 0);
    assert.equal(discarded.items.length, 0);
    assert.equal(db.prepare("SELECT count(*) n FROM order_items").get()!.n, 0);
    assert.equal(
      db.prepare("SELECT count(*) n FROM external_captures").get()!.n,
      0,
    );
    assert.equal(db.prepare("SELECT count(*) n FROM service_times").get()!.n, 0);
  } finally {
    db.close();
  }
});

test("Sky capture stays staged until explicit confirmation and duplicate clicks do not duplicate", async () => {
  const db = fixture();
  try {
    const { token } = await beginCapture(db, ctx, "o", "session", 0);
    const item = { ...product(), quantity: 2 };
    const results = await Promise.all([importCapture(db, token, item), importCapture(db, token, item)]);
    assert.equal(results.filter((r) => r.duplicate).length, 1);
    assert.equal(db.prepare("SELECT count(*) n FROM order_items").get()!.n, 0);
    assert.equal(db.prepare("SELECT count(*) n FROM service_times").get()!.n, 0);
    const state = await finishCapture(db, ctx, "o");
    assert.equal(state.items.length, 1);
    assert.equal(state.items[0].kind, "product");
    assert.equal(state.items[0].quantity, 2);
    assert.equal(db.prepare("SELECT total FROM orders WHERE id=?").get("o")!.total, state.items[0].price * 2);
    assert.equal(db.prepare("SELECT stock FROM catalog WHERE kind='product'").get()!.stock, 0);
    await saveOrder(db, ctx, { status: "quote", guest_plate: "ABC1D23", entered_on: "2026-10-03", due_on: "2026-10-03", km: 0, discount: 0, problem: "", notes: "", items: state.items }, "o");
    assert.equal(db.prepare("SELECT cost FROM order_items WHERE kind='product'").get()!.cost, 10000);
    const share = await createShare(db, ctx, "o");
    const publicData = await readShare(db, share.path.split("/").pop()!);
    assert.ok(!JSON.stringify(publicData).includes("duration_seconds"));
    assert.ok(!JSON.stringify(publicData).includes("cost"));
    await assert.rejects(importCapture(db, token, product()), /expirada/);
  } finally { db.close(); }
});
test("Sky capture keeps existing service links when the OS is saved again", async () => {
  const db = fixture();
  try {
    const serviceId = randomUUID();
    const snapshot = {
      source: "manual",
      workshop_service_id: serviceId,
      service_type: "private",
      name: "Serviço fictício",
      fixed_price: 5000,
      cost: 0,
      execution: "internal",
      minutes: 0,
    };
    db.prepare(
      "INSERT INTO order_items(id,tenant_id,order_id,catalog_id,professional_id,kind,name,quantity,price,cost,service_snapshot) VALUES(?,?,?,NULL,NULL,'service',?,?,?,0,?)",
    ).run(randomUUID(), ctx.tenantId, "o", snapshot.name, 1, 5000, JSON.stringify(snapshot));
    const { token } = await beginCapture(db, ctx, "o", "session", 0);
    await importCapture(db, token, product());
    const state = await finishCapture(db, ctx, "o");
    const service = state.items.find((item) => item.kind === "service");
    assert.equal(service?.workshop_service_id, serviceId);
    assert.equal(service?.service_details?.name, snapshot.name);
    await saveOrder(db, ctx, {
      status: "quote",
      guest_plate: "ABC1D23",
      entered_on: "2026-10-03",
      due_on: "",
      km: 0,
      discount: 0,
      problem: "",
      notes: "",
      items: state.items,
    }, "o");
    assert.equal(db.prepare("SELECT count(*) n FROM order_items WHERE order_id='o'").get()!.n, 2);
    assert.equal(db.prepare("SELECT count(*) n FROM order_items WHERE order_id='o' AND kind='service'").get()!.n, 1);
    const reconnected = await beginCapture(db, ctx, "o", "session", 0);
    assert.notEqual(reconnected.token, token);
    assert.equal((await captureState(db, ctx, "o")).items.length, 2);
  } finally {
    db.close();
  }
});

test("capture rejects foreign tenants/, mechanics, mismatched vehicles, revoked sessions and closed quotes", async () => {
  const db = fixture();
  try {
    await assert.rejects(
      beginCapture(db, { ...ctx, role: "operator" }, "o", "session"),
    );
    await assert.rejects(beginCapture(db, ctx, "other", "session"));
    const { token } = await beginCapture(db, ctx, "o", "session");
    await assert.rejects(
      importCapture(db, token, { ...product(), vehicle: { plate: "ZZZ9Z99" } }),
      /outro veículo/,
    );
    assert.equal(db.prepare("SELECT count(*) n FROM catalog").get()!.n, 0);
    await assert.rejects(importCapture(db, "invalid", product()));
    const item = product();
    await importCapture(db, token, item);
    await assert.rejects(
      importCapture(db, token, { ...item, price: 999 }),
      /já utilizada/,
    );
    db.exec("UPDATE orders SET status='cancelled' WHERE id='o'");
    await assert.rejects(importCapture(db, token, product()), /não aceita/);
    db.exec(
      "UPDATE orders SET status='quote' WHERE id='o'; DELETE FROM sessions",
    );
    await assert.rejects(importCapture(db, token, product()), /expirada/);
  } finally {
    db.close();
  }
});
test("extension bearer endpoint works without cookies, requires scoped token and keeps other origins blocked", async () => {
  const db = fixture();
  const app = createApp(db).listen(0, "127.0.0.1");
  await new Promise<void>((r) => app.once("listening", r));
  const base = `http://127.0.0.1:${(app.address() as any).port}`;
  try {
    const { token } = await beginCapture(db, ctx, "o", "session");
    for (const [origin, auth, expected] of [
      ["chrome-extension://" + "a".repeat(32), "Bearer " + token, 200],
      ["https://evil.example", "Bearer " + token, 403],
      ["chrome-extension://" + "a".repeat(32), "Bearer invalid", 401],
    ] as const) {
      const r = await fetch(base + "/api/extension/import", {
        method: "POST",
        headers: {
          Origin: origin,
          Authorization: auth,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(product()),
      });
      assert.equal(r.status, expected, await r.text());
    }
    const removed = await fetch(base + "/api/extension/import", {
      method: "POST",
      headers: { Origin: "chrome-extension://" + "a".repeat(32), Authorization: "Bearer " + token, "Content-Type": "application/json" },
      body: JSON.stringify({ capture_id: randomUUID(), source: "tempario", name: "Serviço removido" }),
    });
    assert.equal(removed.status, 400);
    const r = await fetch(base + "/api/orders/o/capture-session", {
      method: "POST",
      headers: {
        Origin: "chrome-extension://" + "a".repeat(32),
        "Content-Type": "application/json",
      },
      body: "{}",
    });
    assert.equal(r.status, 403);
  } finally {
    await new Promise<void>((r) => app.close(() => r()));
    db.close();
  }
});
test("original part markup is rounded in cents", () => {
  assert.equal(suggestedPrice(1000), 1800);
  assert.equal(suggestedPrice(500), 1300);
  assert.equal(suggestedPrice(10000), 15000);
  assert.equal(suggestedPrice(15001), 21751);
});

test("extension discard removes staged captures and revokes bearer token", async () => {
  const db = fixture();
  try {
    const target = await beginCapture(db, ctx, "o", "session");
    await importCapture(db, target.token, product());
    assert.equal((await captureState(db, ctx, "o")).staged_items.length, 1);
    await discardExtensionCapture(db, target.token);
    assert.equal((await captureState(db, ctx, "o")).staged_items.length, 0);
    await assert.rejects(
      () => importCapture(db, target.token, product()),
      /expirada/,
    );
    await assert.rejects(
      () => discardExtensionCapture(db, "invalid"),
      /Conecte/,
    );
  } finally {
    db.close();
  }
});

test("one capture freight defaults to zero and is shared by Sky and Rolemar", async () => {
  const db = fixture();
  try {
    const session = await beginCapture(db, ctx, "o", "session");
    assert.equal(session.freight_total, 0);
    await importCapture(db, session.token, { ...product(), source: "rolemar", cost: 3591, quantity: 2 });
    await importCapture(db, session.token, { ...product(), code: "SKY-OTHER", cost: 3591, quantity: 1 });
    const staged = await captureState(db, ctx, "o");
    const rolemar = staged.staged_items.find(item => item.capture_source === "rolemar")!;
    assert.equal(rolemar.cost, 3591);
    assert.equal(rolemar.quantity, 2);
    await updateCaptureFreight(db, session.token, 3000);
    const updated = await captureState(db, ctx, "o");
    assert.ok(updated.staged_items.every(item => item.cost === 4591));
    await updateStagedCaptureItem(db, ctx, "o", rolemar.id, { quantity: 3 });
    const final = await finishCapture(db, ctx, "o");
    const item = final.items.find(item => item.capture_source === "rolemar")!;
    assert.equal(item.quantity, 3);
    assert.equal(item.cost, 4341);
    assert.equal(final.items.find(item => item.capture_source === "sky")!.cost, 4341);
  } finally { db.close(); }
});

test("Sky reuses the original catalog item when recaptured with a brand", async () => {
  const db = fixture();
  try {
    const session = await beginCapture(db, ctx, "o", "session");
    const original = { ...product(), brand: "" };
    await importCapture(db, session.token, original);
    const current = { ...product(), brand: "WEGA" };
    const result = await importCapture(db, session.token, current);
    assert.equal(result.duplicate, true);
    const products = await db.prepare("SELECT id,brand FROM catalog WHERE tenant_id=? AND manufacturer_code=?")
      .all(ctx.tenantId, original.code);
    assert.equal(products.length, 1);
    assert.equal(products[0].brand, "WEGA");
    const aliases = await db.prepare("SELECT external_key,catalog_id FROM external_catalog_links WHERE tenant_id=? AND source=?")
      .all(ctx.tenantId, "sky");
    assert.deepEqual(aliases.map(a => a.external_key).sort(), ["CT100|", "CT100|WEGA"]);
    assert.ok(aliases.every(a => a.catalog_id === products[0].id));

    const differentBrand = await importCapture(db, session.token, { ...product(), brand: "Outra marca" });
    assert.equal(differentBrand.duplicate, false);
    const distinct = await db.prepare("SELECT COUNT(*) AS n FROM catalog WHERE tenant_id=? AND manufacturer_code=?")
      .get(ctx.tenantId, original.code);
    assert.equal(Number(distinct?.n), 2);
  } finally {
    db.close();
  }
});

test("recapture refreshes supplied data and preserves stock and missing fields", async () => {
  const db = fixture();
  try {
    const { token } = await beginCapture(db, ctx, "o", "session");
    await importCapture(db, token, { ...product(), brand: "" });
    await db.prepare(
      "UPDATE catalog SET name=?,category=?,application=?,stock=? WHERE tenant_id=? AND manufacturer_code=?",
    ).run("Nome salvo", "Categoria salva", "Aplicação salva", 7, ctx.tenantId, "CT100");
    const before = await db.prepare("SELECT * FROM catalog WHERE tenant_id=? AND manufacturer_code=?")
      .get(ctx.tenantId, "CT100");
    const result = await importCapture(db, token, {
      ...product(), brand: "WEGA", cost: 15800, name: "Nome do portal", application: "Aplicação do portal",
    });
    const after = await db.prepare("SELECT * FROM catalog WHERE tenant_id=? AND manufacturer_code=?")
      .get(ctx.tenantId, "CT100");
    assert.equal(result.duplicate, true);
    assert.deepEqual({ ...after }, { ...before, name: "Nome do portal", application: "Aplicação do portal", brand: "WEGA", cost: 15800, price: after?.price });
    assert.ok(Number(after?.price) > 15800);
    await finishCapture(db, ctx, "o");
    const finalized = await db.prepare("SELECT cost FROM catalog WHERE tenant_id=? AND manufacturer_code=?")
      .get(ctx.tenantId, "CT100");
    assert.equal(finalized?.cost, 15800);
  } finally {
    db.close();
  }
});

test("capture reuses an existing catalog product across suppliers by code and brand", async () => {
  const db = fixture();
  try {
    const { token } = await beginCapture(db, ctx, "o", "session");
    await db.prepare("INSERT INTO catalog(id,tenant_id,kind,name,sku,manufacturer_code,brand,stock,cost,price) VALUES(?,?,'product',?,'OLD-001',?,?,?,0,0)")
      .run("old-part",ctx.tenantId,"Cadastro manual","HF325J","HIPPER",9);
    await importCapture(db, token, { ...product(), source: "rolemar", code: "HF 325J", brand: "HIPPER", cost: 11908 });
    await finishCapture(db, ctx, "o");
    const rows = await db.prepare("SELECT id,manufacturer_code,stock,cost FROM catalog WHERE tenant_id=?").all(ctx.tenantId);
    assert.deepEqual(rows.map(row => ({ ...row })), [{ id: "old-part", manufacturer_code: "HF 325J", stock: 9, cost: 11908 }]);
  } finally {
    db.close();
  }
});

test("Sky recaptures a part removed from the OS while still guarding live duplicates", async () => {
  const db = fixture();
  try {
    const first = await beginCapture(db, ctx, "o", "session");
    await importCapture(db, first.token, product());
    await finishCapture(db, ctx, "o");

    const second = await beginCapture(db, ctx, "o", "session");
    const refreshed = await importCapture(db, second.token, { ...product(), quantity: 1, cost: 12345 });
    assert.equal(refreshed.duplicate, false);
    assert.equal("updated_existing" in refreshed && refreshed.updated_existing, true);
    assert.match(refreshed.label, /cadastro atualizado/);
    const retained = await captureState(db, ctx, "o");
    assert.equal(retained.items.length, 1);
    assert.equal(retained.items[0].quantity, 2);
    assert.equal(retained.staged_items.length, 0);

    // The historical receipt keeps its item ID after the OS item is deleted.
    await db.prepare("DELETE FROM order_items WHERE tenant_id=? AND order_id=?").run(ctx.tenantId, "o");
    assert.equal((await captureState(db, ctx, "o")).staged_items.length, 0);

    assert.equal((await importCapture(db, second.token, product())).duplicate, false);
    const state = await captureState(db, ctx, "o");
    assert.equal(state.staged_items.length, 1);
    assert.equal((await importCapture(db, second.token, product())).duplicate, true);
    assert.equal((await captureState(db, ctx, "o")).staged_items.length, 1);
    const count = await db.prepare("SELECT COUNT(*) AS n FROM catalog WHERE tenant_id=?").get(ctx.tenantId);
    assert.equal(Number(count?.n), 1);
  } finally {
    db.close();
  }
});

test("Sky updates the catalog row linked to the OS even when a different supplier alias exists", async () => {
  const db = fixture();
  try {
    const first = await beginCapture(db, ctx, "o", "session");
    await importCapture(db, first.token, { ...product(), code: "SK863S", brand: "" });
    await finishCapture(db, ctx, "o");
    const baseline = await captureState(db, ctx, "o");
    const originalCatalogId = baseline.items[0].catalog_id;
    await db.prepare(
      "INSERT INTO catalog(id,tenant_id,kind,name,sku,manufacturer_code,brand,stock,cost,price) VALUES(?,?,'product',?,'HIST-01',?,?,0,0,0)",
    ).run("historical-branded", ctx.tenantId, "Kit teste", "SK863S", "SAMPEL");
    await db.prepare(
      "INSERT INTO external_catalog_links(tenant_id,source,external_key,catalog_id) VALUES(?,?,?,?)",
    ).run(ctx.tenantId, "sky", "SK863S|SAMPEL", "historical-branded");

    const next = await beginCapture(db, ctx, "o", "session");
    const result = await importCapture(db, next.token, { ...product(), code: "SK863S", brand: "SAMPEL", quantity: 1, cost: 17250 });
    assert.equal(result.duplicate, false);
    assert.equal("updated_existing" in result && result.updated_existing, true);
    const updated = await db.prepare("SELECT brand,cost FROM catalog WHERE tenant_id=? AND id=?")
      .get(ctx.tenantId, originalCatalogId);
    assert.deepEqual({ ...updated }, { brand: "SAMPEL", cost: 17250 });
    const alternate = await db.prepare("SELECT cost FROM catalog WHERE tenant_id=? AND id=?")
      .get(ctx.tenantId, "historical-branded");
    assert.equal(alternate?.cost, 0);
    const count = await db.prepare("SELECT COUNT(*) AS n FROM catalog WHERE tenant_id=?").get(ctx.tenantId);
    assert.equal(Number(count?.n), 2);
    const state = await captureState(db, ctx, "o");
    assert.equal(state.staged_items.length, 0);
    assert.equal(state.items.length, 1);
    assert.equal(state.items[0].quantity, 2);
  } finally {
    db.close();
  }
});

test("concluding a capture skips a matching product added to the OS while the capture was open", async () => {
  const db = fixture();
  try {
    const started = await beginCapture(db, ctx, "o", "session");
    await importCapture(db, started.token, { ...product(), code: "SK863S", brand: "SAMPEL" });
    await db.prepare(
      "INSERT INTO catalog(id,tenant_id,kind,name,sku,manufacturer_code,brand,stock,cost,price) VALUES(?,?,'product',?,'MANUAL-01',?,'',0,0,0)",
    ).run("legacy-manual", ctx.tenantId, "Kit manual", "SK 863S");
    await db.prepare(
      "INSERT INTO order_items(id,tenant_id,order_id,catalog_id,kind,name,quantity,price,cost) VALUES(?,?,?,?,'product',?,3,6000,4000)",
    ).run("manual-item", ctx.tenantId, "o", "legacy-manual", "Kit manual");

    const state = await finishCapture(db, ctx, "o");
    assert.equal(state.items.length, 1);
    assert.equal(state.items[0].id, "manual-item");
    assert.equal(state.items[0].quantity, 3);
  } finally {
    db.close();
  }
});
