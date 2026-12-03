import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { test } from "node:test";
import { readWhatsAppInboundTexts, verifyWhatsAppWebhook } from "../server/services/whatsappWebhook.js";

test("accepts the signed Meta payload and rejects modified bytes and invalid signatures", () => {
  const secret = "fixture-only";
  const body = Buffer.from('{ "object": "whatsapp_business_account" }');
  const signature = "sha256=" + createHmac("sha256", secret).update(body).digest("hex");

  assert.equal(verifyWhatsAppWebhook(body, signature, secret), true);
  assert.equal(verifyWhatsAppWebhook(Buffer.from(JSON.stringify(JSON.parse(body.toString()))), signature, secret), false);
  assert.equal(verifyWhatsAppWebhook(body, signature, "different-fixture"), false);
  assert.equal(verifyWhatsAppWebhook(body, signature, ""), false);
  assert.equal(verifyWhatsAppWebhook(body, undefined, secret), false);
  assert.equal(verifyWhatsAppWebhook(body, "sha256=00", secret), false);
});

test("normalizes inbound text without taking the number ID from message content", () => {
  const message = { id: "wamid.fixture", from: "5511999999999", timestamp: "1760000000", type: "text", text: { body: "Olá" } };
  const change = { field: "messages", value: {
    messaging_product: "whatsapp",
    metadata: { phone_number_id: "200" },
    messages: [message, { ...message, timestamp: "invalid" }, null],
  } };
  assert.deepEqual(readWhatsAppInboundTexts({
    object: "whatsapp_business_account",
    entry: [{ id: "100", changes: [change] }, { changes: [change] }],
  }), [{ accountId: "100", phoneNumberId: "200", messageId: "wamid.fixture", sender: "5511999999999", timestamp: 1760000000, text: "Olá" }]);
});
