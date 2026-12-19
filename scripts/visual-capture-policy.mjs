// Dedicated fixtures must not be opened as generic URLs in the shared seed.
export const dedicatedDrivers = new Set([
  "third-party-payables-interface",
  "supplier-order-details-interface",
  "order-report-reconciliation-interface",
  "internal-order-budget-interface",
  "os-direct-item-tabs-interface",
  "kanban-whatsapp-interface",
  "order-keyword-search-interface",
  "csp-enforcement-interface", "monthly-expenses-interface", "stripe-interface", "financial-interface",
  "cash-entries-interface", "receipt-reversal-interface", "operational-reports-interface", "self-service-interface", "admin-interface",
  "ops004-interface", "checklist-photo-interface", "agenda-interface", "people-register-interface", "audit-followup-interface",
]);
export function isGenericCapture(entry) {
  if (entry.driver) {
    if (!dedicatedDrivers.has(entry.driver)) throw new Error("Driver visual não registrado: " + entry.driver);
    return false;
  }
  return Boolean(entry.image && entry.route.startsWith("/") && entry.id !== "login-painel-central");
}
export const invalidPageTexts = [
  "Página não encontrada", "Checklist não encontrado", "Ordem não encontrada",
  "Nenhum valor a receber", "Não foi possível carregar a oficina", "Rota indisponível.",
];
export function expectedCaptureHeading(entry, afterInteraction = false) {
  if (afterInteraction && entry.id.startsWith("ops002-receipt")) return /^Receber OS #/;
  if (afterInteraction && entry.id === "cad005-order-desktop") return /^Ordem de Serviço #/i;
  const url = new URL(entry.route, "http://127.0.0.1");
  const path = url.pathname;
  if (path === "/") return /^Entre na sua oficina$/;
  if (path === "/inicio") return /^Por onde vamos começar\?$/;
  if (path === "/dashboard") return /^Tudo pronto,/;
  if (path === "/cadastros") return url.searchParams.get("aba") === "veiculos" ? /^Veículos$/ : /^Clientes$/;
  if (path === "/checklists") return /^Checklists$/;
  if (path === "/checklists/novo") return /^Novo checklist$/;
  if (path === "/ordens") return /^Ordens de Serviço$/i;
  if (path === "/ordens/nova") return /^Nova Ordem de Serviço$/i;
  if (/^\/ordens\/[^/]+\/editar$/.test(path)) return /^Ordem de Serviço #/i;
  const headings = {
    "/financeiro": "Contas a pagar", "/financeiro/receber": "Contas a receber",
    "/financeiro/caixa": "Controle de caixa", "/financeiro/caixa/historico": "Caixa da oficina",
    "/financeiro/pecas": "Lucro das peças", "/financeiro/servicos": "Lucro dos serviços",
    "/financeiro/ganhos": "Ganhos por período", "/catalogo": "Produtos", "/servicos": "Serviços",
    "/profissionais": "Profissionais", "/estoque": "Estoque", "/fornecedores": "Fornecedores", "/parceiros": "Parceiros",
    "/configuracoes": "Configurações", "/agenda": "Agenda",
  };
  if (!(path in headings)) throw new Error("Captura sem expectativa de tela: " + entry.id);
  return new RegExp("^" + headings[path] + "$", "i");
}
export async function assertCapturePage(page, entry, expect, afterInteraction = false) {
  const heading = page.locator("h1").filter({ hasText: expectedCaptureHeading(entry, afterInteraction) }).first();
  await expect(heading, "Tela esperada: " + entry.id).toBeVisible({ timeout: 15000 });
  for (const message of invalidPageTexts) {
    await expect(page.getByText(message, { exact: true }), "Erro inesperado em " + entry.id).toHaveCount(0);
  }
  if (afterInteraction && entry.viewport === "mobile") {
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1),
      { message: "Página ultrapassa a largura do celular: " + entry.id }).toBe(true);
  }
}
