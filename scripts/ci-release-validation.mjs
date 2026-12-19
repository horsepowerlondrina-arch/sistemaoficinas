import { impact } from "./ci-impact.mjs";
import { execFileSync } from "node:child_process";
import { appendFileSync, readFileSync } from "node:fs";

const targets = new Set(["feat/hp-definitivo-sistema", "release/osdrive-cadastro-cobranca-real"]);
const sha = /^[a-f0-9]{40}$/;
const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();
const diff = (base, head) => git("diff", "--raw", "--no-abbrev", "--no-renames", base, head);
const pathList = (base, head) => git("diff", "--name-only", "--no-renames", base, head).split("\n").filter(Boolean);
const isEligible = (path) =>
  /^src\/(?:pages|components)\/[\w/.-]+\.tsx$/.test(path) ||
  path === "src/styles.css" ||
  /^tests\/[\w.-]+\.test\.ts$/.test(path) ||
  /^scripts\/test-[\w-]+\.mjs$/.test(path) ||
  /^docs\/mapeamento-visual\/[\w/.-]+$/.test(path);
const checklistFiles = new Set([
  "src/pages/ChecklistEditor.tsx",
  "src/components/ChecklistPhotos.tsx",
  "scripts/test-checklist-photo-ui.mjs",
]);

async function validationMode(event) {
  const pr = event.pull_request;
  if (pr?.base.ref === "main" || event.ref === "refs/heads/main") {
    return impact(event, process.env.GITHUB_EVENT_NAME);
  }
  if (process.env.GITHUB_EVENT_NAME !== "pull_request" || !pr || !targets.has(pr.base.ref) ||
      pr.head.repo?.full_name !== process.env.GITHUB_REPOSITORY) return "full";

  // The production PR identifies the exact commit validated on the main branch.
  const body = pr.body || "";
  const sources = [...body.matchAll(/^Validação OSDrive Testes: ([a-f0-9]{40})\r?$/gm)];
  if (sources.length !== 1 || !sha.test(pr.base.sha) || !sha.test(pr.head.sha)) return "full";
  const source = sources[0][1];
  git("merge-base", "--is-ancestor", source, "refs/remotes/origin/main");
  const sourceBase = git("rev-parse", `${source}^1`);
  const targetBase = git("merge-base", pr.base.sha, pr.head.sha);
  const sourcePaths = pathList(sourceBase, source);
  const targetPaths = pathList(targetBase, pr.head.sha);
  const paths = [...new Set([...sourcePaths, ...targetPaths])];
  if (!targetPaths.length || !paths.every(isEligible)) return "full";

  // Also inspect the actual PR merge result to catch target changes since the branch split.
  const mergePatch = diff(pr.base.sha, "HEAD");
  const identical = mergePatch === diff(sourceBase, source) &&
    diff(targetBase, pr.head.sha) === mergePatch;
  const requestedChecklist = /^Teste de produção: checklist-fotos\r?$/m.test(body);
  const onlyChecklist = targetPaths.includes("src/pages/ChecklistEditor.tsx") &&
    paths.every(path => checklistFiles.has(path) || path.startsWith("docs/mapeamento-visual/"));
  if ((!identical || requestedChecklist) && !onlyChecklist) return "full";

  const api = `${process.env.GITHUB_API_URL}/repos/${process.env.GITHUB_REPOSITORY}`;
  const response = await fetch(`${api}/actions/workflows/ci-postgres.yml/runs?branch=main&event=push&head_sha=${source}&status=success&per_page=1`, {
    headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}`, Accept: "application/vnd.github+json" },
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) return "full";
  const { workflow_runs: runs } = await response.json();
  if (!runs?.some(run => run.head_sha === source && run.head_branch === "main" &&
      run.event === "push" && run.conclusion === "success")) return "full";

  return identical && !requestedChecklist ? "build" : "checklist";
}

let mode = "full";
try {
  mode = await validationMode(JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8")));
} catch (error) {
  console.log("Validação completa será executada. Evidência de homologação indisponível:", error.message);
}
console.log("Modo de validação:", mode);
appendFileSync(process.env.GITHUB_OUTPUT, `mode=${mode}\n`);
