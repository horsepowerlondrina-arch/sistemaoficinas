export const workspaceViews = ["full","home","people","agenda","catalog","inventory","settings","orders","order","finance"] as const;
export type WorkspaceView = typeof workspaceViews[number];
export function isWorkspaceView(value: unknown): value is WorkspaceView {
  return typeof value === "string" && (workspaceViews as readonly string[]).includes(value);
}
export function workspaceRequest(path: string) {
  const clean = path.split("?")[0].replace(/\/+$/, "") || "/";
  let view: WorkspaceView = "full", id = "";
  if (["/","/inicio","/suporte","/checklists"].includes(clean)) view="home";
  else if (/^\/(cadastros|clientes|veiculos)(?:\/|$)/.test(clean)) view="people";
  else if (/^\/(agenda|checklists)(?:\/|$)/.test(clean)) view="agenda";
  else if (/^\/(catalogo|servicos|tempos|profissionais|fornecedores)(?:\/|$)/.test(clean)) view="catalog";
  else if (clean==="/estoque") view="inventory";
  else if (clean==="/configuracoes") view="settings";
  else if (clean==="/ordens"||clean==="/orcamentos") view="orders";
  else if (clean==="/ordens/nova"||clean==="/orcamentos/novo") view="order";
  else if (/^\/ordens\/[^/]+(?:\/(editar|receber))?$/.test(clean)) { view="order"; id=clean.split("/")[2]; }
  else if (["/financeiro","/financeiro/receber","/financeiro/caixa","/financeiro/caixa/historico"].includes(clean)) view="finance";
  // Reports/dashboard intentionally use all detail and payment rows.
  return "/workspace?"+new URLSearchParams({view,...(id?{order:id}:{})}).toString();
}
export function workspaceViewPlan(view: WorkspaceView) {
  const full = view==="full";
  return {
    full,
    people:full||["people","agenda","order"].includes(view),
    catalog:full||["catalog","inventory","order"].includes(view),
    staff:full||["catalog","agenda","order"].includes(view),
    orderServices:view==="orders",
    orderDetails:view==="order",
    payments:full||view==="finance"?"full":view==="order"?"selected":view==="orders"?"dates":"summary",
    // Stock history is loaded only on its own tab; full legacy response still includes it.
    movements:full,
  } as const;
}
