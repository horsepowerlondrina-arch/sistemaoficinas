import assert from "node:assert/strict";
import { test } from "node:test";
import { createWhatsAppCloud } from "../server/services/whatsappCloud.js";

const config = { version: "v24.0", phoneNumberId: "12345", accessToken: "fixture-only" };

test("sends an authorized message and returns the ID accepted by Meta", async () => {
  const client = createWhatsAppCloud({ ...config, request: async (url, init) => {
    assert.equal(url, "https://graph.facebook.com/v24.0/12345/messages");
    assert.equal(new Headers(init?.headers).get("authorization"), "Bearer fixture-only");
    assert.deepEqual(JSON.parse(String(init?.body)), {
      messaging_product: "whatsapp", recipient_type: "individual", to: "5543991234567",
      type: "text", text: { body: "Olá!" },
    });
    return Response.json({ messages: [{ id: "wamid.fixture" }] });
  } });
  assert.equal(await client.sendText("5543991234567", "Olá!"), "wamid.fixture");
});

test("does not report success for a rejection or a response without a message ID", async () => {
  const rejected = createWhatsAppCloud({ ...config, request: async () => Response.json({}, { status: 403 }) });
  const incomplete = createWhatsAppCloud({ ...config, request: async () => Response.json({}) });
  await assert.rejects(rejected.sendText("5543991234567", "Olá!"), /403/);
  await assert.rejects(incomplete.sendText("5543991234567", "Olá!"), /identificador/);
});
