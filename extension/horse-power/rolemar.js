(() => {
  if (window.__HP_ROLEMAR) return;
  window.__HP_ROLEMAR = true;
  const normalize = value => String(value || "").replace(/\s+/g, " ").trim();
  const lines = element => (element.innerText || "").split(/\n/).map(normalize).filter(Boolean);
  const cents = value => Math.round(Number(value.replace(/\./g, "").replace(",", ".")) * 100);
  const money = /R\$\s*([\d.]+,\d{2})/g;
  const identity = /^([\w./-]+)\s*\|\s*([\w .&/-]+)(?:\s+SIMILARES)?$/i;

  function quantity(element) {
    const inputs = [...element.querySelectorAll("input")].filter(input => /^\d+$/.test(input.value));
    if (inputs.length === 1) return Number(inputs[0].value);
    const matches = lines(element).filter(line => /^\d+$/.test(line));
    return matches.length === 1 ? Number(matches[0]) : null;
  }

  function extract(element, cart) {
    const values = lines(element);
    const entries = values.map((line, index) => ({ index, match: line.replace(/\s+SIMILARES$/i, "").match(identity) })).filter(row => row.match);
    if (entries.length !== 1) return null;
    const { index, match } = entries[0];
    const code = cart ? match[2] : match[1];
    const brand = cart ? match[1] : match[2];
    const name = values.slice(index + 1).find(line => !/^SIMILARES$/i.test(line));
    const qty = quantity(element);
    if (!name || name.length < 3 || !qty || qty > 1000 || !/^[\w./-]+$/.test(code) || /\.\.\.|…/.test(brand)) return null;
    const prices = [...element.innerText.matchAll(money)].map(row => cents(row[1]));
    // Search cards show base, ST and final cost; the cart shows the line total.
    if (cart ? prices.length !== 1 || !/\bTOTAL\b/i.test(element.innerText) : prices.length !== 3 || prices[0] + prices[1] !== prices[2]) return null;
    const cost = cart ? Math.round(prices[0] / qty) : prices[2];
    if (!cost || cost > 100000000) return null;
    return { source: "rolemar", name, code: normalize(code), brand: normalize(brand), quantity: qty, cost, price: 0, vehicle: {} };
  }

  function findCards(root, cart) {
    const found = new Map();
    const candidates = root.querySelectorAll("button,a,div,span");
    for (const candidate of candidates) {
      const text = normalize(candidate.innerText);
      if (cart ? text !== "TOTAL" : text !== "Adicionar") continue;
      for (let node = candidate.parentElement; node && node !== root; node = node.parentElement) {
        if (node.id === "hp-sky-float") break;
        const item = extract(node, cart);
        if (item) { found.set(node, item); break; }
      }
    }
    return found;
  }

  const panel = document.createElement("div");
  panel.id = "hp-sky-float";
  panel.setAttribute("aria-label", "Captura Rolemar Horse Power");
  const status = document.createElement("strong");
  const sendCart = document.createElement("button");
  sendCart.type = "button";
  sendCart.textContent = "Enviar carrinho à Horse Power";
  const open = document.createElement("button");
  open.type = "button";
  open.textContent = "Abrir OS";
  open.onclick = () => window.hpOpenQuote();
  panel.append(status, sendCart, open);
  document.body.append(panel);
  window.hpMinimizePanel(panel);

  async function send(item) {
    return window.hpSendCapture({ ...item, capture_id: crypto.randomUUID() });
  }

  function cartRoot() {
    const title = [...document.querySelectorAll("h1,h2,h3,h4,div,span")].find(node =>
      normalize(node.innerText) === "VISUALIZAÇÃO DO CARRINHO" && node.getClientRects().length);
    for (let node = title; node && node !== document.body; node = node.parentElement) {
      if (/Finalizar pedido/i.test(node.innerText)) return node;
    }
    return null;
  }

  let sendingCart = false;
  async function sendAllCart(event) {
    event?.preventDefault();
    event?.stopPropagation();
    if (sendingCart) return;
    sendingCart = true;
    const cartButton = document.querySelector(".hp-rolemar-cart-send");
    sendCart.disabled = true;
    if (cartButton) cartButton.disabled = true;
    const report = message => {
      status.textContent = message;
      const result = document.querySelector(".hp-rolemar-cart-result");
      if (result) result.textContent = message;
    };
    try {
      const root = cartRoot();
      if (!root) throw Error("Abra o carrinho da Rolemar primeiro.");
      const items = [...findCards(root, true).values()];
      if (!items.length) throw Error("Nenhum item completo identificado. Confira o carrinho.");
      const totalLabels = lines(root).filter(line => line === "TOTAL").length;
      if (totalLabels !== items.length) throw Error("Não foi possível conferir todos os itens do carrinho.");
      let count = 0;
      for (const item of items) { await send(item); count++; report(count + " item(ns) enviado(s)."); }
    } catch (error) { report(error.message); }
    finally { sendingCart = false; sendCart.disabled = false; if (cartButton) cartButton.disabled = false; }
  }
  sendCart.onclick = sendAllCart;

  function scan() {
    const root = cartRoot();
    if (root && !root.querySelector(".hp-rolemar-cart-send")) {
      const actions = [...root.querySelectorAll("button,a,input[type=button],input[type=submit]")]
        .find(node => normalize(node.innerText || node.value) === "Finalizar pedido");
      const button = document.createElement("button");
      button.type = "button";
      button.className = "hp-sky-btn hp-rolemar-cart-send";
      button.textContent = "Enviar todos à Horse Power";
      button.onclick = sendAllCart;
      const result = document.createElement("div");
      result.className = "hp-rolemar-cart-result";
      result.setAttribute("role", "status");
      const group = document.createElement("div");
      group.className = "hp-rolemar-cart-actions";
      group.append(button, result);
      if (actions?.parentElement && actions.parentElement !== root) actions.parentElement.before(group);
      else root.append(group);
    }
    for (const [card] of findCards(document.body, false)) {
      if (card.querySelector(".hp-rolemar-send")) continue;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "hp-sky-btn hp-rolemar-send";
      button.textContent = "Enviar à Horse Power";
      button.onclick = async event => {
        event.preventDefault(); event.stopPropagation(); button.disabled = true;
        try {
          const item = extract(card, false);
          if (!item) throw Error("Confira código, marca, quantidade e custo final.");
          const result = await send(item);
          status.textContent = result.duplicate ? "Peça já enviada." : "Peça enviada para revisão.";
        } catch (error) { status.textContent = error.message; }
        finally { button.disabled = false; }
      };
      card.append(button);
    }
  }
  let timer;
  new MutationObserver(() => { clearTimeout(timer); timer = setTimeout(scan, 300); })
    .observe(document.body, { childList:true, subtree:true });
  scan();
  window.hpCaptureStatus().then(value => status.textContent = value).catch(error => status.textContent = error.message);
})();
