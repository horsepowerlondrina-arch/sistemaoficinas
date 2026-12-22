import { expect } from "@playwright/test";

async function verifyPlatePhoto(page, scope, expected, printed) {
  const field = page.locator("input.vehicle-plate-number-input");
  await expect(field).toHaveCount(1);
  const original = await field.inputValue();
  await scope.getByRole("button", { name: "Ler placa por foto", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Identificar placa por foto", exact: true });
  await expect(dialog.getByRole("button", { name: "Usar placa", exact: true })).toBeDisabled();
  const png = await page.evaluate(text => {
    const canvas = document.createElement("canvas");
    canvas.width = 840;
    canvas.height = 220;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = "#111111";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = "bold 126px monospace";
    ctx.fillText(text, canvas.width / 2, canvas.height / 2);
    return canvas.toDataURL("image/png").split(",")[1];
  }, printed);
  await dialog.locator('input[aria-label="Imagem da placa para leitura"]').setInputFiles({
    name: "placa-ficticia.png", mimeType: "image/png", buffer: Buffer.from(png, "base64"),
  });
  await expect(dialog.getByRole("textbox", { name: "Placa identificada", exact: true })).toHaveValue(expected, { timeout: 65000 });
  await expect(field).toHaveValue(original);
  await dialog.getByRole("button", { name: "Usar placa", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(field).toHaveValue(expected);
  console.log(`OCR local confirmou ${expected} pela captura ${printed}.`);
}

export async function captureCad005(page, entry) {
  if (!entry.id.startsWith("cad005-")) return;
  const register = entry.id.includes("register"), review = entry.id.includes("review");
  if (register) await page.getByRole("button", { name: "Novo veículo", exact: true }).click();
  if (review) await page.getByRole("button", { name: "Editar CAD0A05", exact: true }).click();
  if (entry.id === "cad005-checklist-desktop") await verifyPlatePhoto(page, page, "ABC1234", "ABC-1234");
  if (entry.id === "cad005-register-mobile") {
    const vehicleDialog = page.getByRole("dialog", { name: "Novo veículo", exact: true });
    await verifyPlatePhoto(page, vehicleDialog, "ABC1D23", "ABC1D23");
    await vehicleDialog.getByRole("textbox", { name: "Placa", exact: true }).fill("");
  }
  if (entry.id.includes("checklist")) {
    await page.getByRole("textbox", { name: "Placa", exact: true }).fill("CAD0B06");
    await page.getByRole("button", { name: "Consultar placa" }).click();
    await page.getByText("Veículo ainda não cadastrado", { exact: true }).waitFor();
  }
  const scope = register || review ? page.getByRole("dialog") : page;
  if (register || review) {
    if (register) {
      await scope.getByRole("textbox", { name: /^Marca/ }).fill("Marca Fictícia");
      await scope.getByRole("combobox", { name: /^Modelo/ }).fill("Modelo Fictício");
      await scope.getByRole("listbox", { name: "Modelos do veículo" }).getByRole("option").first().click();
      await expect(scope.getByRole("listbox", { name: "Modelos do veículo" })).toHaveCount(0);
      await scope.getByRole("combobox", { name: /^Modelo/ }).click();
      await expect(scope.getByRole("listbox", { name: "Modelos do veículo" })).toBeVisible();
      await scope.getByRole("combobox", { name: /^Modelo/ }).press("Escape");
      await expect(scope.getByRole("listbox", { name: "Modelos do veículo" })).toHaveCount(0);
      await scope.getByRole("spinbutton", { name: /^Ano de fabricação/ }).fill("2020");
      await scope.getByRole("spinbutton", { name: "Ano do modelo", exact: true }).fill("2021");
      await scope.getByRole("textbox", { name: "Combustível", exact: true }).fill("Flex");
    }
    await expect(scope.getByRole("combobox", { name: /^Modelo/ })).toBeVisible();
    if (entry.id.includes("review-catalog")) {
      await scope.getByRole("textbox", { name: "Código FIPE" }).fill("999999-9");
      await scope.getByRole("combobox", { name: /^Modelo/ }).fill("Modelo Fictício");
      const firstOption = scope.getByRole("listbox", { name: "Modelos do veículo" }).getByRole("option").first();
      await expect(firstOption).toBeVisible();
      await firstOption.click();
      await expect(scope.getByRole("listbox", { name: "Modelos do veículo" })).toHaveCount(0);
      await expect(scope.getByRole("textbox", { name: "Código FIPE" })).toHaveValue("999999-9");
      await scope.getByRole("button", { name: "Salvar cadastro", exact: true }).click();
      await expect(scope).toHaveCount(0);
      await page.getByRole("button", { name: "Editar CAD0A05", exact: true }).click();
      await expect(scope.getByRole("textbox", { name: "Código FIPE" })).toHaveValue("999999-9");
      await expect(scope.getByRole("combobox", { name: /^Modelo/ })).toHaveValue("Modelo Fictício");
      await expect(page.getByText("Cadastro salvo com sucesso.", { exact: true })).toHaveCount(0, { timeout: 10000 });
    }
    if (entry.id.includes("-footer-")) await scope.evaluate(element => { element.scrollTop = element.scrollHeight; });
    else if (!entry.id.includes("review-catalog")) await scope.evaluate(element => { element.scrollTop = 0; });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy();
    return;
  }
  if (!review && !entry.id.includes("switch")) {
    await scope.getByRole("textbox", { name: /^Marca/ }).fill("Marca Fictícia");
    await scope.getByRole("combobox", { name: /^Modelo/ }).fill("Modelo FIPE Fictício 1.0 Flex");
    await scope.getByRole("button", { name: /Usar modelo informado/ }).click();
    await scope.getByRole("spinbutton", { name: /^Ano de fabricação/ }).fill("2020");
    await scope.getByRole("spinbutton", { name: "Ano do modelo", exact: true }).fill("2021");
    await scope.getByRole("textbox", { name: "Combustível", exact: true }).fill("Flex");
  }
  if (entry.id === "cad005-order-desktop") {
    await scope.getByRole("button", { name: "Salvar atendimento", exact: true }).click();
    await scope.getByRole("button", { name: "Editar atendimento", exact: true }).click();
    const model = scope.getByRole("combobox", { name: /^Modelo/ });
    await expect(model).toHaveValue("Modelo FIPE Fictício 1.0 Flex");
    await model.fill("Modelo Fictício Revisado");
    await scope.getByRole("button", { name: /Usar modelo informado/ }).click();
    await scope.getByRole("button", { name: "Salvar atendimento", exact: true }).click();
    await scope.getByRole("button", { name: "Editar atendimento", exact: true }).click();
    await expect(model).toHaveValue("Modelo Fictício Revisado");
    return;
  }
  await expect(scope.getByText("Associação ao Catálogo Técnico", { exact: true })).toHaveCount(0);
  if (!entry.id.includes("switch")) {
    await expect(scope.getByRole("combobox", { name: /^Modelo/ })).toHaveValue("Modelo FIPE Fictício 1.0 Flex");
    await expect(scope.getByRole("listbox", { name: "Modelos do veículo" })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy();
    return;
  }
  if (entry.id.includes("switch")) {
    const linkedPlate = page.locator(".field").filter({ hasText: "Placa do veículo vinculado" }).getByRole("img");
    const currentPlate = await linkedPlate.getAttribute("aria-label");
    await page.getByPlaceholder("Placa, modelo ou proprietário...").fill("CAD0A05");
    const alternate = page.locator(".order-vehicle-card").filter({ hasText: "CAD0A05" });
    page.once("dialog", dialog => dialog.dismiss());
    await alternate.click();
    await expect(linkedPlate).toHaveAttribute("aria-label", currentPlate);
    page.once("dialog", dialog => dialog.accept());
    await alternate.click();
    await expect(linkedPlate).toHaveAttribute("aria-label", "Placa do veículo CAD0A05");
    await expect(page.getByRole("textbox", { name: "Relato do cliente / problema" })).toHaveValue("Relato fictício preservado");
    await page.getByPlaceholder("Placa, modelo ou proprietário...").fill("");
  }
  await expect(scope.getByRole("textbox", { name: /^Modelo(?: FIPE)?/ })).toHaveValue("Modelo FIPE Fictício 1.0 Flex");
  if (entry.id.includes("-footer-")) await scope.evaluate(element => { element.scrollTop = element.scrollHeight; });
  else if (register || review) await scope.evaluate(element => { element.scrollTop = 0; });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1);
  if (overflow) throw new Error(`Horizontal overflow in ${entry.id}`);
}
