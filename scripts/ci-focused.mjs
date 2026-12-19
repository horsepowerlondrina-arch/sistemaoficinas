import { execFileSync } from "node:child_process";
import { groups } from "./ci-impact.mjs";

const group = groups[process.env.VALIDATION_MODE];
if (!group?.units?.length || !group.ui.length) throw Error("Perfil de CI inválido");
const run = (cmd, ...args) => {
  console.log(cmd, ...args);
  execFileSync(cmd, args, { stdio: "inherit" });
};
run("node_modules/.bin/tsx", "--test", ...group.units.map(unit => `tests/${unit}.test.ts`));
for (const ui of group.ui) run(process.execPath, `scripts/test-${ui}-ui.mjs`);
