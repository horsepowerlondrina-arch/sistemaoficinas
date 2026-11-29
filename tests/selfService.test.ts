import test from "node:test";
import assert from "node:assert/strict";
import express from "express";
import { once } from "node:events";
import type { Pool } from "pg";
import { selfServiceRoutes } from "../server/selfServiceRoutes.js";
import { selfServiceLegalTesting, selfServiceTestEmails, testOrigin } from "../server/services/selfServicePolicy.js";

import { workshopLegalVersions } from "../shared/workshopLegal.js";

const acceptedLegal = { ...workshopLegalVersions, terms_accepted: true, privacy_acknowledged: true };

test("self service refuses production, historical deployment and addresses outside explicit test recipients", () => {
  const e = { SELF_SERVICE_TEST_ENABLED: "true", SELF_SERVICE_TEST_EMAILS: "basic@testes.osdrive.com.br", APP_ENV: "development", EXPECTED_DATABASE_PROJECT: "vnclahdnirqlcbamodqy", VERCEL: "1", NODE_ENV: "production" };
  const tests = { ...e, VERCEL_PROJECT_ID: "prj_rLVsFKBpMXQFtfm1kgYHFQObr4Jc", VERCEL_ENV: "production" };
  assert.equal(selfServiceLegalTesting(tests), true);
  for (const extra of [{ VERCEL_ENV: "preview" }, { VERCEL_PROJECT_ID: "other" }, { EXPECTED_DATABASE_PROJECT: "other" }, { APP_ENV: "horse_power" }, { SELF_SERVICE_TEST_ENABLED: "false" }])
    assert.equal(selfServiceLegalTesting({ ...tests, ...extra }), false);
  assert.equal(selfServiceLegalTesting({ APP_ENV: "development", LOCAL_HOMOLOGATION: "true", SELF_SERVICE_TEST_ENABLED: "true", SELF_SERVICE_TEST_EMAILS: e.SELF_SERVICE_TEST_EMAILS }), false);
  assert.deepEqual(selfServiceTestEmails(e), []);
  assert.deepEqual(selfServiceTestEmails({ ...e, VERCEL_PROJECT_ID: "another" }), []);
  assert.deepEqual(selfServiceTestEmails({ ...e, VERCEL_PROJECT_ID: "prj_rLVsFKBpMXQFtfm1kgYHFQObr4Jc", APP_ENV: "horse_power" }), []);
  assert.deepEqual(selfServiceTestEmails({ ...e, VERCEL_PROJECT_ID: "prj_rLVsFKBpMXQFtfm1kgYHFQObr4Jc" }), [e.SELF_SERVICE_TEST_EMAILS]);
  assert.deepEqual(selfServiceTestEmails({ ...e, SELF_SERVICE_TEST_EMAILS: "user@real.test" }), []);
});

test("self service enforces origins, avoids email enumeration and never returns activation secrets", async () => {
  const previous = { ...process.env };
  process.env.SELF_SERVICE_TEST_ENABLED = "true";
  process.env.SELF_SERVICE_TEST_EMAILS = "basic@testes.osdrive.com.br";
  delete process.env.VERCEL;
  let registered = 0, sent = 0, duplicate = false, count = 1, failAudit = false, committed = false, expectedInvite = "";
  const queries: string[] = [];
  const query = async (sql: string, args: unknown[] = []) => {
    if (sql.startsWith("INSERT INTO platform_admin.login_attempts")) { queries.push("limit"); return { rows: [{ count }] }; }
    if (sql === "BEGIN") { queries.push(sql); committed = false; }
    if (sql === "ROLLBACK") { queries.push(sql); committed = false; }
    if (sql.includes("create_workshop_self_service")) {
      queries.push("create");
      if (duplicate) throw Object.assign(new Error(), { code: "23505" });
      registered++; expectedInvite = String(args[7]); assert.match(String(args[8]), /^[a-f0-9]{64}$/);
    }
    if (sql.includes("INSERT INTO platform_admin.audit_events")) {
      queries.push("audit");
      if (failAudit) throw new Error("test audit failure");
      assert.equal(args[4], "", "E-mail já está no evento de cadastro; não duplicar PII");
      assert.equal(args[5], "workshop.self_service.legal_acknowledged");
      const context = JSON.parse(String(args[7]));
      for (const [key, value] of Object.entries(acceptedLegal)) assert.equal(context[key], value);
      assert.equal(context.registration_event_id, expectedInvite);
      for (const key of ["terms_sha256", "privacy_sha256"]) assert.match(context[key], /^[0-9a-f]{64}$/);
    }
    if (sql === "COMMIT") { queries.push(sql); committed = true; }
    return { rows: [] };
  };
  const pool = { query, async connect() { return { query, release() {} }; } } as unknown as Pool;
  const app = express(); app.use(express.json()); app.use(selfServiceRoutes(pool, async i => {
    assert.equal(committed, true); sent++; assert.match(i.token, /^[a-f0-9]{64}$/); return { tokenHash: "" };
  }));
  app.use((_err: Error, _req: express.Request, res: express.Response, _next: express.NextFunction) => { res.status(500).json({ error: "Operação não concluída." }); });
  const server = app.listen(0, "127.0.0.1"); await once(server, "listening");
  const address = server.address(); assert.ok(address && typeof address !== "string");
  const url = `http://127.0.0.1:${address.port}/admin-api/workshop-registration`;
  const body = { workshop: { name: "Oficina Fictícia", responsible_name: "Master Fictício", responsible_email: process.env.SELF_SERVICE_TEST_EMAILS }, plan_code: "basic", legal: acceptedLegal };
  const post = (data: unknown, origin: string | null = testOrigin) => fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...(origin ? { Origin: origin } : {}) }, body: JSON.stringify(data) });
  try {
    assert.deepEqual(await (await fetch(url)).json(), { enabled: true, legal: workshopLegalVersions });
    assert.equal((await post(body, "https://attacker.test")).status, 403);
    assert.equal((await post(body, null)).status, 403);
    assert.equal((await post({ ...body, role: "owner" })).status, 400);
    for (const legal of [undefined, { ...acceptedLegal, terms_accepted: false }, { ...acceptedLegal, privacy_acknowledged: false }, { ...acceptedLegal, claimed_time: "untrusted" }]) {
      assert.equal((await post({ ...body, legal })).status, 400);
    }
    for (const outdated of [{ terms_version: "obsolete" }, { privacy_version: "obsolete" }]) {
      const response = await post({ ...body, legal: { ...acceptedLegal, ...outdated } });
      assert.equal(response.status, 409);
      assert.equal((await response.json()).code, "legal_version_outdated");
    }
    assert.deepEqual(queries, []);
    const accepted = await post(body); assert.equal(accepted.status, 202);
    const publicBody = await accepted.json(); assert.deepEqual(Object.keys(publicBody), ["message"]);
    duplicate = true;
    assert.deepEqual(await (await post(body)).json(), publicBody);
    assert.deepEqual(await (await post({ ...body, workshop: { ...body.workshop, responsible_email: "other@testes.osdrive.com.br" } })).json(), publicBody);
    assert.equal(registered, 1); assert.equal(sent, 1);
    assert.deepEqual(queries, ["limit", "BEGIN", "create", "audit", "COMMIT", "limit", "BEGIN", "create", "ROLLBACK"]);
    duplicate = false; failAudit = true;
    assert.equal((await post(body)).status, 500);
    assert.deepEqual(queries.slice(-5), ["limit", "BEGIN", "create", "audit", "ROLLBACK"]);
    assert.equal(sent, 1);
    assert.equal(committed, false);
    count = 13; assert.equal((await post(body)).status, 429);
    process.env.SELF_SERVICE_TEST_ENABLED = "false";
    assert.equal((await post(body)).status, 404);
  } finally {
    await new Promise<void>(resolve => server.close(() => resolve()));
    for (const key of Object.keys(process.env)) if (!(key in previous)) delete process.env[key];
    Object.assign(process.env, previous);
  }
});

test("piloto comercial só habilita a caixa autorizada em Production do projeto comercial", () => {
  const env = { VERCEL_PROJECT_ID: "prj_2VoHx0Sja7OSsWAzhMA1Ww3ZLrza", VERCEL_ENV: "production", APP_ORIGIN: "https://osdrive.com.br", OSDRIVE_SELF_SERVICE_TEST: "true", OSDRIVE_TEST_INVITE_KEY: "fake" };
  assert.deepEqual(selfServiceTestEmails(env), ["autocadastro-comercial@testes.osdrive.com.br"]);
  assert.equal(selfServiceLegalTesting(env), false);
  for (const change of [{ VERCEL_ENV: "preview" }, { APP_ORIGIN: testOrigin }, { OSDRIVE_SELF_SERVICE_TEST: "false" }, { OSDRIVE_TEST_INVITE_KEY: "" }, { VERCEL_PROJECT_ID: "other" }])
    assert.deepEqual(selfServiceTestEmails({...env, ...change}), []);
});
