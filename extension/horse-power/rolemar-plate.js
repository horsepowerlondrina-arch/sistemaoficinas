(() => {
  if (window.__HP_ROLEMAR_PLATE_V1) return;
  window.__HP_ROLEMAR_PLATE_V1 = true;

  const plateKey = (value) =>
    String(value || "")
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, "");
  const validPlate = (value) => /^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(value);
  let context = null;
  let requesting = false;
  let applying = false;
  let scheduled;
  const handled = new WeakMap();
  const edited = new WeakSet();

  function candidateInputs() {
    return [...document.querySelectorAll("input")].filter((input) => {
      if (
        !["text", "search", "tel"].includes(input.type) ||
        input.disabled ||
        input.readOnly ||
        !input.getClientRects().length ||
        getComputedStyle(input).visibility !== "visible" ||
        input.closest("[inert],#hp-sky-float")
      )
        return false;
      return true;
    });
  }

  function inputHints(input) {
    const labelledBy = (input.getAttribute("aria-labelledby") || "")
      .split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent || "")
      .join(" ");
    return [
      input.id,
      input.name,
      input.placeholder,
      input.getAttribute("aria-label"),
      input.getAttribute("title"),
      labelledBy,
      ...[...(input.labels || [])].map((label) => label.textContent),
    ].join(" ");
  }

  function plateFields() {
    return candidateInputs().filter(input => /\bplaca\b/i.test(inputHints(input)));
  }

  function setNativeValue(input, value) {
    const setter = Object.getOwnPropertyDescriptor(
      HTMLInputElement.prototype,
      "value",
    )?.set;
    if (setter) setter.call(input, value);
    else input.value = value;
    input.dispatchEvent(new Event("input", { bubbles: true }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function fill(force = false) {
    if (!context?.connected || context.expires <= Date.now())
      return "Conecte uma OS na Horse Power para enviar a placa.";
    if (!validPlate(context.plate))
      return "A OS ainda não tem uma placa válida.";

    const fields = plateFields();
    if (fields.length !== 1)
      return fields.length
        ? "Há mais de um campo de placa visível no Rolemar. Deixe somente a consulta desejada aberta."
        : "Abra a consulta de veículo por placa no Rolemar. O preenchimento será automático.";

    const input = fields[0];
    const key = context.connectionId + ":" + context.plate;
    const previous = handled.get(input);
    if (!force && edited.has(input))
      return "Placa em edição. Use Preencher placa para reaplicar a da OS.";
    if (!force && previous?.key === key) return previous.message;

    let message = "Placa preenchida. Faça a consulta no Rolemar.";
    if (plateKey(input.value) !== context.plate) {
      applying = true;
      try {
        setNativeValue(input, context.plate);
      } finally {
        applying = false;
      }
      if (plateKey(input.value) !== context.plate)
        message = "O Rolemar não aceitou o preenchimento automático. Digite a placa manualmente.";
    }
    edited.delete(input);
    handled.set(input, { key, message });
    return message;
  }

  function render(force = false) {
    const message = fill(force);
    const host = document.getElementById("hp-sky-float");
    if (!host) return;

    let panel = document.getElementById("hp-rolemar-plate");
    if (!panel) {
      panel = document.createElement("div");
      panel.id = "hp-rolemar-plate";
      const label = document.createElement("strong");
      const status = document.createElement("span");
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = "Preencher placa";
      button.onclick = async () => {
        await refresh(true);
      };
      panel.append(label, status, button);
      host.appendChild(panel);
    }

    const active = context?.connected && context.expires > Date.now();
    const label =
      active && context.plate
        ? "Placa da OS: " + context.plate
        : "Placa do veículo";
    if (panel.children[0].textContent !== label)
      panel.children[0].textContent = label;
    if (panel.children[1].textContent !== message)
      panel.children[1].textContent = message;
    const disabled = !active || !validPlate(context.plate);
    if (panel.children[2].disabled !== disabled)
      panel.children[2].disabled = disabled;
  }

  async function refresh(force = false) {
    if (requesting) return;
    requesting = true;
    try {
      const response = await chrome.runtime.sendMessage({ type: "HP_VEHICLE" });
      context = response?.ok ? response : null;
    } catch {
      context = null;
    } finally {
      requesting = false;
      render(force);
    }
  }

  function schedule() {
    clearTimeout(scheduled);
    scheduled = setTimeout(() => render(), 150);
  }

  document.addEventListener(
    "input",
    (event) => {
      if (!applying && event.target instanceof HTMLInputElement) {
        edited.add(event.target);
        schedule();
      }
    },
    true,
  );
  document.addEventListener("focusout", schedule);

  new MutationObserver(schedule).observe(document.documentElement, {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: [
      "disabled",
      "readonly",
      "hidden",
      "aria-label",
      "placeholder",
      "style",
      "class",
    ],
  });
  window.addEventListener("focus", () => void refresh());
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden) void refresh();
  });

  void refresh();
  setInterval(() => void refresh(), 2500);
})();
