import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync, writeFileSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { classify, impact, groups } from "./ci-impact.mjs";

const editor = "src/pages/ChecklistEditor.tsx";
for (const [name, group] of Object.entries(groups)) {
  test(name, () => {
    const paths = [...group.pages.map(p => `src/pages/${p}.tsx`),
      ...group.units.map(u => `tests/${u}.test.ts`), ...group.ui.map(u => `scripts/test-${u}-ui.mjs`)];
    for (const path of paths) assert.ok(existsSync(path), path);
    assert.equal(classify([...paths.map(p => ["M", p]), ["A", "docs/mapeamento-visual/foto.png"]]), name);
  });
}
test("unknown, mixed, deleted and infrastructure changes require full validation", () => {
  assert.equal(classify([]), "full");
  for (const entry of [["M","src/pages/Agenda.tsx"],["M","src/styles.css"],["M","server/auth.ts"],
    ["M","src/lib/context.ts"],["M","scripts/ci-impact.mjs"],["M","package.json"],["D",editor],
    ["M","db/migration.sql"],["M","src/pages/Other.tsx"],["M","src/pages/Agenda.tsx\n"]]) {
    assert.equal(classify([["M",editor],entry]), "full");
  }
});
test("merge tree, first parent, forced pushes and manual runs", () => {
  const cwd = process.cwd();
  const dir = mkdtempSync(join(tmpdir(), "ci-impact-"));
  const git = (...args) => execFileSync("git", args, {encoding:"utf8"}).trim();
  try {
    process.chdir(dir);
    git("init","-q","-b","main");
    git("config","user.name","CI");
    git("config","user.email","ci@example.invalid");
    mkdirSync("src/pages",{recursive:true});
    writeFileSync(editor,"base");
    git("add",".");
    git("commit","-qm","base");
    const before = git("rev-parse","HEAD");
    git("checkout","-qb","change");
    writeFileSync(editor,"updated");
    git("commit","-qam","change");
    const sha = git("rev-parse","HEAD");
    git("checkout","-q","main");
    git("merge","--no-ff","-qm","merge","change");
    const push = {ref:"refs/heads/main",before,after:git("rev-parse","HEAD")};
    assert.equal(impact(push,"push"),"photos");
    assert.equal(impact({pull_request:{base:{ref:"main",sha:before},head:{sha}}},"pull_request"),"photos");
    assert.equal(impact(push,"workflow_dispatch"),"full");
    assert.equal(impact({...push,forced:true},"push"),"full");
    assert.equal(impact({...push,before:sha},"push"),"full");
    git("commit","--allow-empty","-qm","extra");
    assert.equal(impact({...push,after:git("rev-parse","HEAD")},"push"),"full");
  } finally {
    process.chdir(cwd);
    rmSync(dir,{recursive:true,force:true});
  }
});
