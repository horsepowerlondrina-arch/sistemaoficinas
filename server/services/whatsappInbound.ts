import { transaction, type DB } from "../db/transactions.js";
import { matchWhatsAppCustomer } from "./whatsappCustomerMatch.js";
import { readWhatsAppInboundTexts } from "./whatsappWebhook.js";

interface PilotChannel {
  tenantId: string;
  accountId: string;
  phoneNumberId: string;
}

export function acceptWhatsAppInbound(db: DB, channel: PilotChannel) {
  return async (event: Record<string, unknown>): Promise<void> => {
    const messages = readWhatsAppInboundTexts(event).filter(message =>
      message.accountId === channel.accountId && message.phoneNumberId === channel.phoneNumberId);
    if (messages.length === 0) return;

    if (!db.withRequestContext) throw new Error("Contexto PostgreSQL indisponível.");
    await db.withRequestContext({ "app.tenant_id": channel.tenantId }, async () => {
      await transaction(db, async () => {
        const linked = await db.prepare(
          "SELECT 1 FROM horse_power.whatsapp_channels WHERE tenant_id = ? AND phone_number_id = ? AND account_id = ?",
        ).get(channel.tenantId, channel.phoneNumberId, channel.accountId);
        if (!linked) throw new Error("Canal de WhatsApp não cadastrado.");
        const customers = await db.prepare(
          "SELECT id, phone FROM horse_power.customers WHERE tenant_id = ? AND active = 1 AND phone <> ''",
        ).all(channel.tenantId);
        for (const message of messages) {
          const match = matchWhatsAppCustomer(message.sender, customers.map(row => ({
            id: String(row.id), phone: String(row.phone),
          })));
          await db.prepare(
            `INSERT INTO horse_power.whatsapp_conversations (tenant_id, phone_number_id, contact_phone, customer_id)
             VALUES (?, ?, ?, ?) ON CONFLICT (tenant_id, phone_number_id, contact_phone) DO NOTHING`,
          ).run(channel.tenantId, channel.phoneNumberId, message.sender, match.kind === "matched" ? match.customerId : null);
          await db.prepare(
            `INSERT INTO horse_power.whatsapp_inbound_texts (tenant_id, phone_number_id, contact_phone, message_id, received_at, body)
             VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT (tenant_id, phone_number_id, message_id) DO NOTHING`,
          ).run(channel.tenantId, channel.phoneNumberId, message.sender, message.messageId,
            new Date(message.timestamp * 1000).toISOString(), message.text);
        }
      });
    });
  };
}
