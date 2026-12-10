(() => {
  const label = (value) => String(value || "").normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, " ").trim().toUpperCase();
  const visible = (element) => element.getClientRects().length > 0 &&
    getComputedStyle(element).visibility !== "hidden" &&
    !element.matches(":disabled, [aria-disabled=true]");
  const hints = (element) => label([
    element.getAttribute("aria-label"),
    element.getAttribute("title"),
    ...String(element.getAttribute("aria-labelledby") || "").split(/\s+/).filter(Boolean)
      .map(id => document.getElementById(id)?.textContent),
  ].filter(Boolean).join(" "));
  const searchAction = (element) => [
    label(element.innerText), label(element.value), label(element.getAttribute("aria-label")),
    label(element.getAttribute("title")), hints(element),
  ].some(text => /^(BUSCAR|PESQUISAR)( PECAS?| PRODUTOS?)?$/.test(text));

  function setValue(input, value) {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set.call(input, String(value));
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function searchField(job) {
    if (job.source === "sky") {
      const field = document.getElementById("inpCodigo");
      if (field instanceof HTMLInputElement && field.name === "codigo" && !field.readOnly && visible(field)) {
        return field;
      }
    }
    const candidates = [...document.querySelectorAll("input")].flatMap(input => {
      if (!["text", "search"].includes(input.type) || input.readOnly || !visible(input) ||
          input.closest('[inert], [aria-hidden=true], #hp-supplier-cart')) return [];
      const description = label([
        input.id, input.name, input.placeholder, hints(input),
        ...[...(input.labels || [])].map(item => item.textContent),
      ].join(" "));
      if (/PLACA|BARRAS|BARCODE|CEP|SENHA|LOGIN|CPF|CNPJ/.test(description)) return [];
      const code = /CODIGO\s*(DA|DE|DO)?\s*(PECA|PRODUTO|FABRICANTE|FAB\b|ITEM)|COD(?:IGO)?[_-]?(?:FAB|PECA|PRODUTO)|MAKER.?CODE/.test(description);
      const generic = /\b(POR CODIGO|CODIGO|BUSCAR PRODUTOS?|PESQUISAR PRODUTOS?)\b/.test(description);
      return code || (job.source === "rolemar" && generic) ? [{ input, code }] : [];
    });
    const preferred = candidates.filter(candidate => candidate.code);
    const matches = preferred.length ? preferred : candidates;
    return matches.length === 1 ? matches[0].input : null;
  }

  function nearestSearchAction(input) {
    const selector = "button, input[type=submit], input[type=button], a, [role=button]";
    for (let scope = input.parentElement; scope; scope = scope.parentElement) {
      const actions = [...scope.querySelectorAll(selector)]
        .filter(button => visible(button) && searchAction(button) && !button.closest("[inert], [aria-hidden=true]"));
      // Some portals wrap the icon in another element with role=button.
      const controls = actions.filter(action => !actions.some(other => other !== action && other.contains(action)));
      if (controls.length) return controls.length === 1 ? controls[0] : null;
    }
    return null;
  }

  function fillSearch(job, attempt) {
    const input = searchField(job);
    if (!input) {
      if (job.source === "rolemar" && !attempt.openedMode) {
        const codeModes = [...document.querySelectorAll('button,[role=button],[role=tab],a')]
          .filter(element => visible(element) && /^(POR CODIGO|BUSCA POR CODIGO)$/.test(label(element.innerText) || hints(element)));
        if (codeModes.length === 1 && codeModes[0].getAttribute("aria-selected") !== "true") {
          attempt.openedMode = true;
          codeModes[0].click();
        }
      }
      return false;
    }
    if (attempt.input !== input || input.value !== job.code) {
      attempt.input = input;
      setValue(input, job.code);
      return false;
    }
    const nativeSkySearch = input.id === "inpCodigo" && document.getElementById("btnBuscar");
    const button = (nativeSkySearch && visible(nativeSkySearch) ? nativeSkySearch : null) || nearestSearchAction(input);
    if (button) {
      button.click();
      return true;
    }
    if (job.source === "rolemar") {
      for (const type of ["keydown", "keyup"]) {
        input.dispatchEvent(new KeyboardEvent(type, { key: "Enter", code: "Enter", keyCode: 13, which: 13, bubbles: true, cancelable: true }));
      }
      return true;
    }
    return false;
  }

  function productDescription(value, code) {
    const parts = label(value).split(" · ");
    if (parts.length > 1 && parts.at(-1) === label(code)) parts.pop();
    return parts.join(" ").replace(/[^A-Z0-9]+/g, " ").trim();
  }

  function showStatus(job) {
    const panel = document.createElement("aside");
    panel.setAttribute("aria-label", "Carrinho Horse Power");
    const status = document.createElement("p");
    status.setAttribute("role", "status");
    const title = document.createElement("strong");
    title.textContent = "Horse Power · Fazer Pedido";
    const part = document.createElement("p");
    part.textContent = [job.code, job.brand || job.description, "Quantidade: " + job.quantity].filter(Boolean).join(" · ");
    const close = document.createElement("button");
    close.type = "button";
    close.textContent = "Fechar aviso";
    close.onclick = () => panel.remove();
    panel.id = "hp-supplier-cart";
    panel.append(title, part, status, close);
    document.body.append(panel);
    return status;
  }

  async function waitForSkyQuantity(job, quantity) {
    for (let attempt = 0; attempt < 20; attempt++) {
      const entry = window.hpSkyCartLine?.(job.code);
      if (entry?.quantity === quantity) return entry;
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    throw new Error("O Sky Peças não confirmou a quantidade. Confira o carrinho antes de tentar novamente.");
  }

  async function adjustSkyCart(job) {
    let entry = await waitForSkyQuantity(job, 1);
    for (let quantity = 2; quantity <= job.quantity; quantity++) {
      if (!entry.increase?.isConnected || !visible(entry.increase)) {
        throw new Error("A peça entrou no carrinho. O controle de quantidade não está disponível para ajuste automático.");
      }
      entry.increase.click();
      entry = await waitForSkyQuantity(job, quantity);
    }
  }

  async function run() {
    const { job } = await chrome.runtime.sendMessage({ type: "HP_SUPPLIER_CART" }) || {};
    if (!job) return;
    const status = showStatus(job);
    const waitUntil = Math.min(job.expires, Date.now() + 600000);
    let searchStarted = job.source === "rolemar" && location.pathname === "/produtos" &&
      new URLSearchParams(location.search).get("busca") === job.code;
    const attempt = { input: null, openedMode: false };
    let beforeSearch = new Set();
    status.textContent = "Aguardando a busca do portal. Entre na sua conta se necessário.";
    const timer = setInterval(async () => {
      if (Date.now() >= waitUntil) {
        clearInterval(timer);
        status.textContent = "Tempo de busca encerrado. Confira o carrinho ou procure a peça pelo código.";
        return;
      }
      const products = window.hpSupplierCartProducts?.() || [];
      const sameCode = products.filter(part => label(part.code) === label(job.code));
      const needsDescription = job.source === "sky" && !label(job.brand);
      if (needsDescription && !searchStarted) {
        beforeSearch = new Set(sameCode.map(part => part.item));
        searchStarted = fillSearch(job, attempt);
        status.textContent = searchStarted
          ? "Procurando a peça pelo código e pela descrição."
          : "Aguardando o campo de código do Sky Peças.";
        return;
      }
      if (needsDescription && sameCode.some(part => beforeSearch.has(part.item))) return;
      const matches = needsDescription
        ? sameCode
        : sameCode.filter(part => label(part.brand) === label(job.brand));
      if (matches.length !== 1) {
        if (!searchStarted && !matches.length) searchStarted = fillSearch(job, attempt);
        if (matches.length > 1) status.textContent = "Há mais de um resultado com este código e marca. Confira a peça no portal.";
        else if (searchStarted) status.textContent = needsDescription
          ? "Procurando a peça pelo código e pela descrição."
          : "Procurando resultado exato por código e marca.";
        else if (attempt.input) status.textContent = "Código preenchido. Aguardando o controle de busca do portal.";
        return;
      }
      if (needsDescription) {
        const expected = productDescription(job.description, job.code);
        if (!expected || productDescription(matches[0].description, job.code) !== expected) {
          status.textContent = "A descrição retornada pelo Sky Peças precisa ser conferida antes de adicionar.";
          return;
        }
      }
      const { item, action, quantityInput, defaultQuantity } = matches[0];
      const adjustInSkyCart = job.source === "sky" && !quantityInput && defaultQuantity === 1 &&
        job.quantity > 1 && window.hpSkyCartLine?.(job.code)?.quantity === 0;
      if (!action || !visible(action) || (!quantityInput && defaultQuantity !== job.quantity && !adjustInSkyCart)) {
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
        if (adjustInSkyCart && window.hpSkyCartLine?.(job.code)?.quantity !== 0) {
          throw new Error("O carrinho mudou durante a operação. Confira a quantidade antes de adicionar.");
        }
        action.click();
        if (adjustInSkyCart) {
          status.textContent = "Ajustando a quantidade no carrinho do Sky Peças.";
          await adjustSkyCart(job);
          status.textContent = "Quantidade conferida no carrinho. Revise antes de finalizar.";
        } else {
          status.textContent = "Envio ao carrinho solicitado. Confira o produto e a quantidade antes de finalizar.";
        }
      } catch (error) {
        status.textContent = error.message || "Confira o carrinho antes de tentar novamente.";
      }
    }, 700);
  }
  void run().catch(() => {});
})();
