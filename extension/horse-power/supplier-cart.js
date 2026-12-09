(() => {
  const label = (value) => String(value || "").normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toUpperCase();
  const visible = (element) => element.getClientRects().length > 0 &&
    getComputedStyle(element).visibility !== "hidden" &&
    !element.matches(":disabled, [aria-disabled=true]");
  const actionLabel = (element) => label(element.innerText || element.value || element.getAttribute("aria-label"));

  function setValue(input, value) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, String(value));
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function search(job) {
    const selectors = "input:not([type]),input[type=text],input[type=search]";
    const inputs = [...document.querySelectorAll(selectors)].filter(input => {
      const text = label([input.placeholder, input.getAttribute("aria-label"), input.title,
        ...[...input.labels || []].map(item => item.innerText)].join(" "));
      return visible(input) && (job.source === "sky"
        ? /CODIGO (DA PECA|DO PRODUTO|FABRICANTE)/.test(text)
        : /CODIGO|BUSCAR PRODUTO|PESQUISAR PRODUTO/.test(text) && !/PLACA|BARRAS|CEP/.test(text));
    });
    if (inputs.length !== 1) return false;
    const input = inputs[0];
    const buttonsIn = (root) => [...root.querySelectorAll("button,input[type=submit],a[role=button]")]
      .filter(button => visible(button) && /^(BUSCAR|PESQUISAR)$/.test(actionLabel(button)));
    const scope = input.closest("form") || document;
    const buttons = buttonsIn(scope);
    setValue(input, job.code);
    if (buttons.length === 1) {
      buttons[0].click();
      return true;
    }
    return false;
  }

  function showStatus(job) {
    const panel = document.createElement("aside");
    panel.setAttribute("aria-label", "Carrinho Horse Power");
    const status = document.createElement("p");
    status.setAttribute("role", "status");
    const title = document.createElement("strong");
    title.textContent = "Horse Power · Fazer Pedido";
    const part = document.createElement("p");
    part.textContent = job.code + " · " + job.brand + " · Quantidade: " + job.quantity;
    const close = document.createElement("button");
    close.type = "button";
    close.textContent = "Fechar aviso";
    close.onclick = () => panel.remove();
    panel.id = "hp-supplier-cart";
    panel.append(title, part, status, close);
    document.body.append(panel);
    return status;
  }

  async function run() {
    const { job } = await chrome.runtime.sendMessage({ type: "HP_SUPPLIER_CART" }) || {};
    if (!job) return;
    const status = showStatus(job);
    const waitUntil = Math.min(job.expires, Date.now() + 600000);
    let searchStarted = false;
    status.textContent = "Aguardando a busca do portal. Entre na sua conta se necessário.";
    const timer = setInterval(async () => {
      if (Date.now() >= waitUntil) {
        clearInterval(timer);
        status.textContent = "Tempo de busca encerrado. Confira o carrinho ou procure a peça pelo código.";
        return;
      }
      const products = window.hpSupplierCartProducts?.() || [];
      const matches = products.filter(part => label(part.code) === label(job.code) && label(part.brand) === label(job.brand));
      if (matches.length !== 1) {
        if (!searchStarted && !matches.length) searchStarted = search(job);
        if (matches.length > 1) status.textContent = "Há mais de um resultado com este código e marca. Confira a peça no portal.";
        else if (searchStarted) status.textContent = "Procurando resultado exato por código e marca.";
        return;
      }
      const { item, action, quantityInput, defaultQuantity } = matches[0];
      if (!action || !visible(action) || (!quantityInput && defaultQuantity !== job.quantity)) {
        status.textContent = "Confira a disponibilidade e ajuste a quantidade diretamente no portal.";
        return;
      }
      clearInterval(timer);
      try {
        if (quantityInput) {
          setValue(quantityInput, job.quantity);
          if (Number(quantityInput.value) !== job.quantity || !quantityInput.checkValidity()) {
            throw new Error("O portal não aceitou a quantidade da OS. Ajuste no próprio carrinho.");
          }
        }
        if (!item.isConnected || !action.isConnected || !visible(action)) {
          throw new Error("O portal atualizou o produto. Confira a quantidade e adicione pelo próprio portal.");
        }
        const claimed = await chrome.runtime.sendMessage({ type: "HP_CLAIM_SUPPLIER_CART" });
        if (!claimed?.job) return;
        if (!action.isConnected || !visible(action) || (quantityInput && Number(quantityInput.value) !== job.quantity)) {
          throw new Error("O portal alterou o produto ou a quantidade. Confira antes de adicionar.");
        }
        action.click();
        status.textContent = "Envio ao carrinho solicitado. Confira o produto e a quantidade antes de finalizar.";
      } catch (error) {
        status.textContent = error.message || "Confira o carrinho antes de tentar novamente.";
      }
    }, 700);
  }
  void run().catch(() => {});
})();
