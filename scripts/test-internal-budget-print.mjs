import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, writeFileSync, rmSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { chromium, expect } from "@playwright/test";

if (process.env.VERCEL || process.env.NODE_ENV === "production") throw Error("ISOLATED_ONLY");
const files = ["internal-budget-print-fixture.html", "internal-budget-print-fixture.tsx"];
if (files.some(existsSync)) throw Error("FIXTURE_ALREADY_EXISTS");
writeFileSync(files[0], '<div id="root"></div><script type="module" src="/internal-budget-print-fixture.tsx"></script>');
writeFileSync(files[1], `
import React from "react";
import { createRoot } from "react-dom/client";
import { InternalOrderBudgetPrint } from "./src/components/InternalOrderBudget";
import { workshopIdentity } from "./shared/workshopIdentity";
import "./src/styles.css";
const paragraph = "Ruído ao frear. Verificar suspensão dianteira, iluminação e vazamentos. ";
const reports = [
  "Ruído ao frear.",
  paragraph.repeat(9).slice(0, 500),
  Array.from({length: 40}, (_, i) => "Item " + (i + 1) + ": ruído").join("\\n").slice(0, 500),
  paragraph.repeat(80),
];
const problem = reports[Number(new URLSearchParams(location.search).get("case"))];
createRoot(document.getElementById("root")!).render(
  <InternalOrderBudgetPrint
    shop={workshopIdentity({name: "Oficina Fictícia"})}
    number={1001} customer="Cliente Fictício"
    vehicle="Honda Civic 2.0" plate="TST0A01" years="2020 / 2021"
    mileage="85.420 km" enteredOn="17/12/2026" problem={problem} prism="07"
  />
);`);
const server = spawn(process.execPath, ["node_modules/vite/bin/vite.js", "--host", "127.0.0.1", "--port", "5194", "--strictPort"], { stdio: "ignore" });
let browser;
try {
  const url = "http://127.0.0.1:5194/" + files[0];
  let ready = false;
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(url)).ok) { ready = true; break; }
    } catch {}
    await delay(250);
  }
  if (!ready) throw Error("FIXTURE_SERVER_UNAVAILABLE");
  browser = await chromium.launch({ executablePath: process.env.BUDGET_CHROMIUM });
  for (const index of [0, 1, 2, 3]) {
    const page = await browser.newPage({ viewport: { width: 1366, height: 768 } });
    await page.route("**/*", route => new URL(route.request().url()).hostname === "127.0.0.1" ? route.continue() : route.abort());
    await page.addInitScript(() => { window.print = () => { window.printed = true; }; });
    await page.goto(url + "?case=" + index);
    await page.getByRole("button", { name: "Imprimir orçamento interno" }).click();
    await page.waitForFunction(() => window.printed === true);
    await page.emulateMedia({ media: "print" });
    const sheet = page.locator(".internal-order-budget");
    await expect(sheet).toBeVisible();
    await expect(sheet.locator(".internal-budget-checkbox")).toHaveCount(14);
    await expect(sheet.locator(".internal-budget-items").first().locator("tbody tr")).toHaveCount(7);
    await expect(sheet.locator(".internal-budget-items.parts tbody tr")).toHaveCount(8);
    const pdf = await page.pdf({ preferCSSPageSize: true, printBackground: false });
    assert.equal((pdf.toString("latin1").match(/\/Type\s*\/Page\b/g) || []).length, 1, "A4 case " + index);
    await page.close();
  }
  console.log("Orçamento interno: casos curto, longo, multilinha e histórico cabem em uma folha A4.");
} finally {
  await browser?.close();
  server.kill("SIGTERM");
  for (const file of files) rmSync(file, { force: true });
}
