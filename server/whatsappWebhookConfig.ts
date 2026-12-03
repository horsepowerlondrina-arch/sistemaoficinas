import express from "express";
import type { DB } from "./db/transactions.js";
import { acceptWhatsAppInbound } from "./services/whatsappInbound.js";
import { whatsappWebhookRoutes } from "./whatsappWebhookRoutes.js";

/** Incomplete configuration disables only this integration, never workshop login. */
export function configuredWhatsAppWebhook(db: DB, env: Record<string, string | undefined>) {
  const router = express.Router();
  const tenantId = env.WHATSAPP_TENANT_ID || "";
  const accountId = env.WHATSAPP_BUSINESS_ACCOUNT_ID || "";
  const phoneNumberId = env.WHATSAPP_PHONE_NUMBER_ID || "";
  const appSecret = env.WHATSAPP_APP_SECRET || "";
  const verifyToken = env.WHATSAPP_VERIFY_TOKEN || "";
  if (env.WHATSAPP_WEBHOOK_ENABLED !== "true" || !tenantId ||
      !/^\d{1,32}$/.test(accountId) || !/^\d{1,32}$/.test(phoneNumberId) ||
      !appSecret || !verifyToken || !db.withRequestContext) {
    router.all("/api/whatsapp/webhook", (_req, res) => {
      res.status(503).json({ error: "Recebimento do WhatsApp ainda não configurado." });
    });
    return router;
  }
  return whatsappWebhookRoutes({ appSecret, verifyToken,
    acceptEvent: acceptWhatsAppInbound(db, { tenantId, accountId, phoneNumberId }),
  });
}
