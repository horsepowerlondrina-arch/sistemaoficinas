import express from "express";
import { timingSafeEqual } from "node:crypto";
import { verifyWhatsAppWebhook } from "./services/whatsappWebhook.js";

interface WhatsAppWebhookOptions {
  appSecret: string;
  verifyToken: string;
  /** Resolve only after the event has been durably accepted. */
  acceptEvent: (event: Record<string, unknown>) => Promise<void>;
}

export function whatsappWebhookRoutes(options: WhatsAppWebhookOptions) {
  if (!options.appSecret || !options.verifyToken) {
    throw new Error("Missing WhatsApp webhook configuration.");
  }
  const router = express.Router();
  const path = "/api/whatsapp/webhook";

  router.get(path, (req, res) => {
    const { "hub.mode": mode, "hub.verify_token": token, "hub.challenge": challenge } = req.query;
    const expected = Buffer.from(options.verifyToken);
    const actual = typeof token === "string" ? Buffer.from(token) : null;
    if (mode !== "subscribe" || typeof challenge !== "string" ||
        !actual || actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
      res.sendStatus(403);
      return;
    }
    res.type("text/plain").send(challenge);
  });

  router.post(path, express.raw({ type: "application/json", limit: "1mb", inflate: false }), async (req, res) => {
    if (!Buffer.isBuffer(req.body) ||
        !verifyWhatsAppWebhook(req.body, req.get("X-Hub-Signature-256"), options.appSecret)) {
      res.sendStatus(401);
      return;
    }
    let event: Record<string, unknown>;
    try {
      event = JSON.parse(req.body.toString("utf8"));
    } catch {
      res.sendStatus(400);
      return;
    }
    if (!event || event.object !== "whatsapp_business_account" || !Array.isArray(event.entry)) {
      res.sendStatus(400);
      return;
    }
    try {
      await options.acceptEvent(event);
    } catch {
      res.sendStatus(503);
      return;
    }
    res.sendStatus(200);
  });

  return router;
}
