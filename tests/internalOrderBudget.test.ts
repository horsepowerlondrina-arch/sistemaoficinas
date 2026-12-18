import test from "node:test";
import assert from "node:assert/strict";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { InternalOrderBudgetSheet } from "../src/components/InternalOrderBudget";
import { workshopIdentity } from "../shared/workshopIdentity";

test("internal budget prints only identification, complaints and blank manual inspection rows", () => {
  const props = {
    shop: workshopIdentity({ name: "Oficina Fictícia" }),
    number: 1001,
    customer: "Cliente Fictício",
    vehicle: "Honda Civic",
    plate: "TST0A01",
    years: "2020 / 2021",
    mileage: "85.420 km",
    enteredOn: "17/12/2026",
    problem: "Ruído ao frear\nLuz do motor acesa <verificar>",
    prism: "07",
  };
  const html = renderToStaticMarkup(createElement(InternalOrderBudgetSheet, props));
  for (const value of ["Oficina Fictícia", "#1001", "Cliente Fictício", "Honda Civic", "TST0A01", "2020 / 2021", "85.420 km", "17/12/2026", "Prisma", "07", "Ruído ao frear", "Luz do motor acesa &lt;verificar&gt;"]) {
    assert.ok(html.includes(value), value);
  }
  assert.equal((html.match(/class="internal-budget-checkbox"/g) || []).length, 14);
  assert.equal((html.match(/<tr><td><\/td><\/tr>/g) || []).length, 7);
  assert.equal((html.match(/<tr><td><\/td><td><\/td><td><\/td><\/tr>/g) || []).length, 8);
  assert.doesNotMatch(html, /R\$|Valor total|link público/);
  const noPrism = renderToStaticMarkup(createElement(InternalOrderBudgetSheet, { ...props, prism: undefined }));
  assert.doesNotMatch(noPrism, /Prisma/);
});
