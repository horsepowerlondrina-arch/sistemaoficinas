import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import express from "express";
import { whatsappWebhookRoutes } from "../server/whatsappWebhookRoutes.js";
import { createApp } from "../server/app.js";
import type { DB } from "../server/db/transactions.js";

async function serve(app: ReturnType<typeof express>, run: (url: string) => Promise<void>) {
  const server = app.listen(0, "127.0.0.1");
  await new Promise<void>(resolve => server.once("listening", resolve));
  const addr = server.address() as { port: number };
  try { await run(`http://127.0.0.1:${addr.port}/api/whatsapp/webhook`); }
  finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
}

test("public webhook verifies challenge and raw signature; failure is retriable", async () => {
  const accepted: unknown[] = [];
  let fail = false;
  const app = express();
  app.use(whatsappWebhookRoutes({ appSecret: "fixture", verifyToken: "verify-fixture", async acceptEvent(event) {
    if (fail) throw new Error("fixture database unavailable");
    accepted.push(event);
  }}));
  app.use(express.json());
  app.use((_req, res) => { res.sendStatus(401); });
  await serve(app, async url => {
    const valid = await fetch(url + "?hub.mode=subscribe&hub.verify_token=verify-fixture&hub.challenge=012345");
    assert.equal(valid.status, 200); assert.equal(await valid.text(), "012345");
    assert.equal((await fetch(url + "?hub.mode=subscribe&hub.verify_token=wrong&hub.challenge=1")).status, 403);
    const body = '{ "object":"whatsapp_business_account", "entry":[] }';
    const signature = "sha256=" + createHmac("sha256", "fixture").update(body).digest("hex");
    const post = (raw: string, sig = signature) => fetch(url, {method: "POST", body: raw,
      headers: {"content-type":"application/json", "x-hub-signature-256":sig}});
    assert.equal((await post(body)).status, 200);
    assert.equal(accepted.length, 1);
    assert.equal((await post(body + " ")).status, 401);
    assert.equal(accepted.length, 1);
    fail = true; assert.equal((await post(body)).status, 503);
    const invalid = "null";
    assert.equal((await post(invalid, "sha256=" + createHmac("sha256", "fixture").update(invalid).digest("hex"))).status, 400);
  });
});

test("real application mounts disabled webhook before authentication", async () => {
  await serve(createApp({} as DB), async url => {
    assert.equal((await fetch(url)).status, 503);
    assert.equal((await fetch(url, {method:"POST"})).status, 503);
  });
});
