(() => {
  if (window.__HP_ROLEMAR) return;
  window.__HP_ROLEMAR = true;
  const normalize = value => String(value || "").replace(/\s+/g, " ").trim();
  const lines = element => (element.innerText || "").split(/\n/).map(normalize).filter(Boolean);
  const cents = value => Math.round(Number(value.replace(/\./g, "").replace(",", ".")) * 100);
  const money = /R\$\s*([\d.]+,\d{2})/g;
  const identity = /^([\w./-]+(?:\s+[\w./-]+)*)\s*\|\s*([\p{L}\p{N} .&/()+-]+)(?:\s+SIMILARES)?$/iu;

  function quantity(element) {
    const inputs = [...element.querySelectorAll("input")].filter(input => /^\d+$/.test(input.value));
    if (inputs.length === 1) return Number(inputs[0].value);
    const matches = lines(element).filter(line => /^\d+$/.test(line));
    return matches.length === 1 ? Number(matches[0]) : null;
  }

  function finalPrice(element) {
    const finalPrices = [...element.querySelectorAll(".final-price")]
      .filter(node => node.getClientRects?.().length)
      .map(node => normalize(node.innerText).match(/^R\$\s*([\d.]+,\d{2})$/))
      .filter(Boolean)
      .map(match => cents(match[1]));
    if (finalPrices.length) return Math.max(...finalPrices);
    const greenPrices = [];
    const visiblePrices = [];
    for (const node of element.querySelectorAll("*")) {
      const label = normalize(node.innerText);
      const match = label.match(/^R\$\s*([\d.]+,\d{2})$/);
      if (!match || !node.getClientRects?.().length) continue;
      // Read the innermost price so its own color is used.
      if ([...node.children].some(child => normalize(child.innerText) === label)) continue;
      let struck = false;
      for (let ancestor = node; ancestor; ancestor = ancestor.parentElement) {
        if (/^(DEL|S|STRIKE)$/.test(ancestor.tagName) ||
            getComputedStyle(ancestor).textDecorationLine.includes("line-through")) {
          struck = true;
          break;
        }
        if (ancestor === element) break;
      }
      if (struck) continue;
      const cost = cents(match[1]);
      visiblePrices.push(cost);
      const [red, green, blue] = (getComputedStyle(node).color.match(/[\d.]+/g) || []).map(Number);
      if (green > blue + 20 && green >= red * 0.9) greenPrices.push(cost);
    }
    if (greenPrices.length) return Math.max(...greenPrices);
    if (visiblePrices.length === 1) return visiblePrices[0];
    // Preserve the older cards that explicitly expose base, ST and their total.
    const prices = visiblePrices.length ? visiblePrices : [...element.innerText.matchAll(money)].map(row => cents(row[1]));
    if (prices.length === 1) return prices[0];
    return prices.length === 3 && prices[0] + prices[1] === prices[2] ? prices[2] : 0;
  }

  function productIdentity(element, label) {
    const clean = normalize(label).replace(/\s+SIMILARES$/i, "");
    const direct = clean.match(identity);
    if (direct && !/\.{3}|…/.test(clean)) return direct;
    if (!/\.{3}|…/.test(clean)) return null;
    const prefix = clean.split(/\.{3}|…/, 1)[0].trim();
    const full = new Set([...element.querySelectorAll("[title], [aria-label]")].flatMap(node => [
      node.getAttribute?.("title"), node.getAttribute?.("aria-label"),
    ]).map(normalize).filter(value => value.startsWith(prefix) && !/\.{3}|…/.test(value) && identity.test(value)));
    return full.size === 1 ? [...full][0].match(identity) : null;
  }

  function extract(element) {
    const values = lines(element);
    if (!values.includes("Adicionar") || values.some(line => /^Sem estoque$/i.test(line))) return null;
    const entries = values.map((line, index) => ({ index, match: productIdentity(element, line) })).filter(row => row.match);
    if (entries.length !== 1) return null;
    const { index, match } = entries[0];
    const code = match[1];
    const brand = match[2];
    const name = values.slice(index + 1).find(line => !/^SIMILARES$/i.test(line));
    const qty = quantity(element);
    if (!name || name.length < 3 || !qty || qty > 1000 || !/^[\w./-]+(?:\s+[\w./-]+)*$/.test(code) || /\.\.\.|…/.test(brand)) return null;
    const cost = finalPrice(element);
    if (!cost || cost > 100000000) return null;
    return { source: "rolemar", name, code: normalize(code), brand: normalize(brand), quantity: qty, cost, price: 0, vehicle: {} };
  }

  function findCards(root) {
    const found = new Map();
    const candidates = root.querySelectorAll("button,a,div,span");
    for (const candidate of candidates) {
      const text = normalize(candidate.innerText);
      if (text !== "Adicionar") continue;
      const action = candidate.closest?.("button, a, [role=button]") || candidate;
      if (action.matches?.(':disabled, [aria-disabled="true"]') ||
          (action.getClientRects && !action.getClientRects().length)) continue;
      for (let node = candidate.parentElement; node && node !== root; node = node.parentElement) {
        if (node.id === "hp-sky-float") break;
        const item = extract(node);
        if (item) { found.set(node, item); break; }
      }
    }
    return found;
  }

  window.hpSupplierCartProducts = () => [...findCards(document.body)].map(([item, product]) => {
    const inputs = [...item.querySelectorAll("input")].filter(input =>
      /^\d+$/.test(input.value) && !input.disabled && !input.readOnly && input.getClientRects().length);
    const actions = [...item.querySelectorAll("button, a, [role=button]")]
      .filter(action => normalize(action.innerText) === "Adicionar" && action.getClientRects().length);
    return { item, code: product.code, brand: product.brand, action: actions.length === 1 ? actions[0] : null,
      quantityInput: inputs.length === 1 ? inputs[0] : null, defaultQuantity: inputs.length ? null : product.quantity };
  });

  const panel = document.createElement("div");
  panel.id = "hp-sky-float";
  panel.setAttribute("aria-label", "Captura Rolemar Horse Power");
  const status = document.createElement("strong");
  const open = document.createElement("button");
  open.type = "button";
  open.textContent = "Abrir OS";
  open.onclick = () => window.hpOpenQuote();
  panel.append(status, open);
  document.body.append(panel);
  window.hpMinimizePanel(panel);

  const notice = document.createElement("div");
  notice.id = "hp-sky-toast";
  notice.setAttribute("role", "status");
  notice.setAttribute("aria-live", "polite");
  document.body.append(notice);
  let noticeTimer;
  function toast(message) {
    notice.textContent = message;
    notice.classList.add("show");
    clearTimeout(noticeTimer);
    noticeTimer = setTimeout(() => notice.classList.remove("show"), 1800);
  }

  async function send(item) {
    return window.hpSendCapture({ ...item, capture_id: crypto.randomUUID() });
  }

  function scan() {
    for (const [card] of findCards(document.body)) {
      if (card.querySelector(".hp-rolemar-send")) continue;
      const button = document.createElement("button");
      button.type = "button";
      button.className = "hp-sky-btn hp-rolemar-send";
      button.textContent = "Enviar à Horse Power";
      button.onclick = async event => {
        event.preventDefault(); event.stopPropagation(); button.disabled = true;
        try {
          const item = extract(card);
          if (!item) throw Error("Confira código, marca, quantidade e custo final.");
          const result = await send(item);
          const message = result.duplicate
            ? "Peça já enviada. Ajuste a quantidade na Horse Power."
            : `Peça salva: ${result.label || `OS #${result.number}`}`;
          status.textContent = message;
          toast(message);
          button.textContent = "✓ Enviado";
          button.classList.add("hp-added");
          setTimeout(() => {
            button.textContent = "Enviar à Horse Power";
            button.classList.remove("hp-added");
          }, 6000);
        } catch (error) {
          status.textContent = error.message;
          toast(error.message);
        } finally { button.disabled = false; }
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

