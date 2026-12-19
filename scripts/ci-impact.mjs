import { execFileSync } from "node:child_process";

export const groups = {
  photos: {
    pages: ["ChecklistEditor"],
    units: ["checklists", "checklistPhotoCompression", "checklistPhotoStorage"],
    ui: ["checklist-photo"],
  },
  bookings: {
    pages: ["Agenda", "PeopleRegisters"],
    units: ["appointments", "vehicleOwner", "vehicleIdentity"],
    ui: ["audit-03-04"],
  },
  reports: {
    pages: ["ServicesProfit", "GainsReport"],
    units: ["gainReports", "orderReports"],
    ui: ["operational-reports"],
  },
  expenses: {
    pages: ["Expenses"],
    units: ["monthlyExpenses", "cashEntries", "cashControl"],
    ui: ["monthly-expenses", "cash-entries"],
  },
};

export function classify(changes) {
  for (const [name, group] of Object.entries(groups)) {
    const pages = group.pages.map(page => `src/pages/${page}.tsx`);
    const allowed = new Set([...pages, ...group.units.map(unit => `tests/${unit}.test.ts`),
      ...group.ui.map(ui => `scripts/test-${ui}-ui.mjs`)]);
    if (changes.some(([status, path]) => status === "M" && pages.includes(path)) &&
        changes.every(([status, path]) => (status === "M" && allowed.has(path)) ||
          (["M", "A"].includes(status) && /^docs\/mapeamento-visual\/[\w/.-]+$/.test(path)))) return name;
  }
  return "full";
}

const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
const sha = /^[0-9a-f]{40}$/;
export function impact(event, type) {
  const pr = event.pull_request;
  const push = type === "push" && event.ref === "refs/heads/main" && !event.forced && !event.created;
  const pull = type === "pull_request" && pr?.base.ref === "main";
  if (!push && !pull) return "full";
  const base = push ? event.before : pr.base.sha;
  const head = push ? event.after : pr.head.sha;
  if (!sha.test(base) || !sha.test(head)) return "full";
  // Compare the actual merged tree. A push must represent exactly one first-parent step.
  const parents = git("rev-list", "--parents", "-1", "HEAD").trim().split(" ");
  if (parents[1] !== base || (push ? parents[0] !== head : parents.length !== 3 || parents[2] !== head)) return "full";
  const fields = git("diff", "--name-status", "--no-renames", "-z", base, "HEAD").split("\0");
  const changes = [];
  for (let i = 0; i < fields.length - 1; i += 2) changes.push([fields[i], fields[i+1]]);
  return classify(changes);
}
