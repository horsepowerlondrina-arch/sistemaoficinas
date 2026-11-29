import { commercialPublicSignup } from "./osdriveCommercial.js";
import { Router } from "express";
import { createHash, randomUUID, randomBytes } from "node:crypto";
import type { Pool, PoolClient } from "pg";
import { z } from "zod";
import { digestAdminToken, writeAdminAudit } from "./auth/platformAdmin.js";
import { workshopRegistrationSchema } from "./services/platformWorkshops.js";
import { sendWorkshopActivationEmail } from "./services/workshopActivation.js";
import { commercialRegistrationEnabled, selfServiceLegalTesting, selfServiceTestEmails, testOrigin } from "./services/selfServicePolicy.js";

import { workshopLegalDocuments, workshopLegalVersions } from "../shared/workshopLegal.js";

const legalSchema = z.object({
  terms_accepted: z.literal(true),
  privacy_acknowledged: z.literal(true),
  terms_version: z.string().max(80),
  privacy_version: z.string().max(80),
}).strict();
const schema = z.object({
  workshop: workshopRegistrationSchema,
  plan_code: z.enum(["basic", "professional", "premium"]),
  legal: z.unknown().optional(),
}).strict();
const legalHash = (document: unknown) => createHash("sha256").update(JSON.stringify(document)).digest("hex");
const legalReceipt = {
  ...workshopLegalVersions,
  terms_sha256: legalHash(workshopLegalDocuments.termos),
  privacy_sha256: legalHash(workshopLegalDocuments.privacidade),
  terms_accepted: true,
  privacy_acknowledged: true,
  channel: "self_service_test",
} as const;
const accepted = { message: "Se o cadastro puder prosseguir, você receberá o e-mail de ativação. Confira a caixa de entrada." };
export function selfServiceRoutes(pool: Pool, deliver = sendWorkshopActivationEmail) {
  const router = Router();
  router.get("/admin-api/workshop-registration", (_req, res) => res.json({
    enabled: commercialPublicSignup(process.env) || selfServiceTestEmails().length > 0,
    ...(selfServiceLegalTesting() ? { legal: workshopLegalVersions } : {}),
  }));
  router.post("/admin-api/workshop-registration", async (req, res) => {
    const emails = selfServiceTestEmails();
    const publicSignup = commercialPublicSignup(process.env);
    if (!publicSignup && !emails.length) { res.status(404).json({ error: "Cadastro indisponível." }); return; }
    const local = !process.env.VERCEL && process.env.NODE_ENV !== "production";
    const origin = req.get("origin");
    const allowedOrigin = (publicSignup || commercialRegistrationEnabled()) ? "https://osdrive.com.br" : testOrigin;
    if (origin !== allowedOrigin && !(local && origin === "http://127.0.0.1:5173")) { res.status(403).json({ error: "Origem não autorizada." }); return; }
    const input = schema.safeParse(req.body);
    if (!input.success) { res.status(400).json({ error: "Confira os dados do cadastro." }); return; }
    const requireLegal = selfServiceLegalTesting();
    if (requireLegal) {
      const legal = legalSchema.safeParse(input.data.legal);
      if (!legal.success) { res.status(400).json({ error: "Aceite os Termos de Uso e confirme a leitura da Política de Privacidade." }); return; }
      if (legal.data.terms_version !== workshopLegalVersions.terms_version ||
          legal.data.privacy_version !== workshopLegalVersions.privacy_version) {
        res.status(409).json({ code: "legal_version_outdated", error: "Os documentos foram atualizados. Leia as versões atuais e confirme novamente." });
        return;
      }
    }
    const email = input.data.workshop.responsible_email.toLowerCase();
    const commercialSignup = publicSignup && !email.endsWith("@testes.osdrive.com.br");
    if (!commercialSignup && !emails.includes(email)) { res.status(202).json(accepted); return; }
    // Database-backed limits survive serverless instances. Do not reuse login keys.
    const key = digestAdminToken("self-service:" + (req.ip || "unknown"));
    const limit = await pool.query(`INSERT INTO platform_admin.login_attempts(attempt_key,count,window_started_at) VALUES($1,1,now())
      ON CONFLICT(attempt_key) DO UPDATE SET count=CASE WHEN platform_admin.login_attempts.window_started_at<now()-interval '1 hour' THEN 1 ELSE platform_admin.login_attempts.count+1 END,
      window_started_at=CASE WHEN platform_admin.login_attempts.window_started_at<now()-interval '1 hour' THEN now() ELSE platform_admin.login_attempts.window_started_at END RETURNING count`, [key]);
    if (Number(limit.rows[0].count) > 12) { res.status(429).json({ error: "Aguarde antes de tentar novamente." }); return; }
    const tenant = randomUUID(), inviteId = randomUUID(), token = randomBytes(32).toString("hex");
    const expiresAt = new Date(Date.now() + 48 * 3600000), w = input.data.workshop;
    const register = commercialSignup ? "create_workshop_commercial" : "create_workshop_self_service";
    const sql = `SELECT platform_admin.${register}($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`;
    const args = [tenant, w.name, w.responsible_name, email, w.phone, w.document, input.data.plan_code, inviteId, digestAdminToken(token), expiresAt];
    let client: PoolClient | undefined;
    try {
      if (requireLegal) {
        client = await pool.connect();
        await client.query("BEGIN");
        await client.query(sql, args);
        await writeAdminAudit(client, {
          subjectTenantId: tenant, action: "workshop.self_service.legal_acknowledged", result: "success",
          // Correlate with the immutable registration event (whose id is the invite id).
          // Do not store the e-mail twice, or include the address, IP or invitation token here.
          technical: { ...legalReceipt, registration_event_id: inviteId },
        });
        await client.query("COMMIT");
      } else {
        await pool.query(sql, args);
      }
    } catch (error) {
      if (client) {
        try { await client.query("ROLLBACK"); } catch { client.release(true); client = undefined; }
      }
      if ((error as { code?: string }).code === "23505") { res.status(202).json(accepted); return; }
      throw error;
    } finally {
      client?.release();
    }
    try {
      await deliver({ inviteId, token, email, workshopName: w.name, expiresAt }, { appOrigin: origin });
      await pool.query("UPDATE platform_admin.workshop_activation_invites SET delivery_status='sent',sent_at=now() WHERE id=$1 AND used_at IS NULL", [inviteId]);
    } catch {
      await pool.query("UPDATE platform_admin.workshop_activation_invites SET delivery_status='failed' WHERE id=$1 AND used_at IS NULL", [inviteId]);
    }
    res.status(202).json(accepted);
  });
  return router;
}
