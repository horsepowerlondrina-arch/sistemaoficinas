import express, { type Express } from "express";

const host = "sistema-oficinas-homologacao.vercel.app";
const project = "prj_rLVsFKBpMXQFtfm1kgYHFQObr4Jc";
const directives = new Set([
  "base-uri", "connect-src", "default-src", "font-src", "form-action",
  "frame-ancestors", "frame-src", "img-src", "media-src", "object-src",
  "script-src", "script-src-attr", "script-src-elem", "style-src",
  "style-src-attr", "style-src-elem", "worker-src",
]);

function sourceType(source: unknown) {
  if (typeof source !== "string") return "unknown";
  if (source === "inline" || source === "eval") return source;
  try {
    const url = new URL(source);
    if (url.hostname === host) return "same-origin";
    if (url.protocol === "data:" || url.protocol === "blob:") return url.protocol.slice(0, -1);
    if (url.protocol === "chrome-extension:" || url.protocol === "moz-extension:") return "extension";
    return "external";
  } catch {
    return "unknown";
  }
}

function object(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? value as Record<string, unknown> : {};
}

export function summarizeCspReports(payload: unknown) {
  const reports = Array.isArray(payload)
    ? payload.slice(0, 10).filter(item => object(item).type === "csp-violation").map(item => object(item).body)
    : [object(payload)["csp-report"]];
  return reports.flatMap(value => {
    const body = object(value);
    const directive = body.effectiveDirective ?? body["effective-directive"];
    const disposition = body.disposition;
    if (typeof directive !== "string" || !directives.has(directive) ||
        (disposition !== "report" && disposition !== "enforce")) return [];
    return [{ directive, resource: sourceType(body.blockedURL ?? body["blocked-uri"]), disposition }];
  });
}

export function mountCspReports(app: Express) {
  let windowStart = 0;
  let accepted = 0;
  app.post("/api/csp-reports",
    (req, res, next) => {
      res.set("Cache-Control", "no-store");
      if (req.headers.host !== host || process.env.VERCEL_PROJECT_ID !== project ||
          process.env.VERCEL_ENV !== "production" || process.env.EXPECTED_DATABASE_PROJECT !== "vnclahdnirqlcbamodqy") {
        res.sendStatus(404);
        return;
      }
      if (!req.is(["application/csp-report", "application/reports+json"])) {
        res.sendStatus(415);
        return;
      }
      next();
    },
    express.json({ type: ["application/csp-report", "application/reports+json"], limit: "8kb", inflate: false }),
    (req, res) => {
      const now = Date.now();
      if (now - windowStart >= 60_000) {
        windowStart = now;
        accepted = 0;
      }
      const reports = summarizeCspReports(req.body).slice(0, Math.max(0, 60 - accepted));
      accepted += reports.length;
      for (const report of reports) console.info(JSON.stringify({ event: "csp.report", ...report }));
      res.status(204).end();
    },
  );
}
