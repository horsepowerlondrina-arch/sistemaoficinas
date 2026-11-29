import test from "node:test";
import assert from "node:assert/strict";
import { summarizeCspReports } from "../server/cspReports.js";

test("summarizes reported and enforced CSP violations without logging URLs, samples or other fields", () => {
  assert.deepEqual(summarizeCspReports({
    "csp-report": { "effective-directive": "script-src-elem", "blocked-uri": "inline",
      "document-uri": "https://example.test/p/private-token", "script-sample": "private", disposition: "report" },
  }), [{ directive: "script-src-elem", resource: "inline", disposition: "report" }]);
  assert.deepEqual(summarizeCspReports([
    { type: "csp-violation", body: { effectiveDirective: "img-src", blockedURL: "blob:https://example.test/secret", disposition: "report" } },
    { type: "csp-violation", body: { effectiveDirective: "script-src", blockedURL: "https://external.example/path?secret", disposition: "enforce" } },
    { type: "csp-violation", body: { effectiveDirective: "arbitrary text", disposition: "report" } },
    { type: "csp-violation", body: { effectiveDirective: "img-src", disposition: "private-or-unknown" } },
    { type: "network-error", body: { effectiveDirective: "script-src", disposition: "report" } },
  ]), [
    { directive: "img-src", resource: "blob", disposition: "report" },
    { directive: "script-src", resource: "external", disposition: "enforce" },
  ]);
});
