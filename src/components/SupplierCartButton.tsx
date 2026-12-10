import { useState } from "react";
import { extensionMessage } from "../lib/extension";
import { useApp } from "../lib/context";
import type { Entity } from "../lib/types";

export function SupplierCartButton({ item }: { item: Entity }) {
  const { notify } = useApp();
  const [opening, setOpening] = useState(false);
  const source = item.capture_source;
  if (item.kind !== "product" || (source !== "sky" && source !== "rolemar")) return null;

  const supplier = source === "sky" ? "Sky Peças" : "Rolemar";
  const [code, brand = "", extra] = String(item.capture_external_key || "").split("|");
  const quantity = Number(item.quantity);
  const description = source === "sky" && !brand.trim() ? String(item.name || "").trim().slice(0, 250) : "";
  const problem = extra !== undefined || !/^[\w./-]{1,100}$/.test(code)
    ? "A captura precisa do código do fornecedor para localizar a peça."
    : !brand.trim() && !description
      ? "A captura precisa da marca ou da descrição da peça do Sky Peças."
    : !Number.isInteger(quantity) || quantity < 1 || quantity > 1000
      ? "Informe uma quantidade inteira entre 1 e 1.000."
      : "";

  async function openCart() {
    if (problem || opening) return;
    setOpening(true);
    try {
      await extensionMessage("HP_OPEN_SUPPLIER_CART", { cart: { source, code, brand, quantity, description } });
    } catch (error) {
      notify(error instanceof Error ? error.message : "Não foi possível abrir o fornecedor.");
    } finally {
      setOpening(false);
    }
  }

  return (
    <button type="button" className="button no-print"
      disabled={opening} aria-disabled={problem ? true : undefined}
      aria-label={`Fazer Pedido de ${item.name} no ${supplier}`}
      title={problem || `Abrir carrinho do ${supplier}`}
      onClick={problem ? () => notify(problem) : () => void openCart()}>
      {opening ? "Abrindo fornecedor…" : "Fazer Pedido"}
    </button>
  );
}
