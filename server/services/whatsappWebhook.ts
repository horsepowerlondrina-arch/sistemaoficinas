import { createHmac, timingSafeEqual } from "node:crypto";

/** Verify the Meta signature against the original HTTP body, before decoding JSON. */
export function verifyWhatsAppWebhook(
  body: Uint8Array,
  signature: string | undefined,
  appSecret: string,
): boolean {
  if (!appSecret || !signature || !/^sha256=[a-f0-9]{64}$/.test(signature)) {
    return false;
  }

  const received = Buffer.from(signature.slice("sha256=".length), "hex");
  const expected = createHmac("sha256", appSecret).update(body).digest();
  return timingSafeEqual(received, expected);
}

export interface WhatsAppInboundText {
  accountId: string;
  phoneNumberId: string;
  messageId: string;
  sender: string;
  timestamp: number;
  text: string;
}

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value)
    ? value as Record<string, unknown>
    : {};
}

function array(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Keep Meta's account and number identifiers together for tenant routing. */
export function readWhatsAppInboundTexts(payload: unknown): WhatsAppInboundText[] {
  const event = object(payload);
  if (event.object !== "whatsapp_business_account") return [];
  const items: WhatsAppInboundText[] = [];

  for (const rawEntry of array(event.entry)) {
    const entry = object(rawEntry);
    const accountId = entry.id;
    if (typeof accountId !== "string" || !/^\d{1,32}$/.test(accountId)) continue;

    for (const rawChange of array(entry.changes)) {
      const change = object(rawChange);
      if (change.field !== "messages") continue;
      const value = object(change.value);
      const phoneNumberId = object(value.metadata).phone_number_id;
      if (value.messaging_product !== "whatsapp" ||
          typeof phoneNumberId !== "string" || !/^\d{1,32}$/.test(phoneNumberId)) continue;

      for (const rawMessage of array(value.messages)) {
        const message = object(rawMessage);
        const { id, from, timestamp } = message;
        const body = object(message.text).body;
        if (message.type !== "text" || typeof id !== "string" || !id || id.length > 512 ||
            typeof from !== "string" || !/^\d{7,15}$/.test(from) ||
            typeof timestamp !== "string" || !/^\d{1,10}$/.test(timestamp) ||
            typeof body !== "string" || !body.trim() || body.length > 16384) continue;
        items.push({ accountId, phoneNumberId, messageId: id, sender: from, timestamp: Number(timestamp), text: body });
      }
    }
  }
  return items;
}
