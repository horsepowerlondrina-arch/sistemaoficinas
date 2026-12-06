import { writeFile } from "node:fs/promises";

const appId = process.env.WHATSAPP_META_APP_ID ?? "";
const configId = process.env.WHATSAPP_EMBEDDED_SIGNUP_CONFIG_ID ?? "";
const validId = value => /^\d{1,32}$/.test(value);
const configuration = validId(appId) && validId(configId) ? { appId, configId } : null;
await writeFile("dist/assets/whatsapp-connect.js", `
const configuration = ${JSON.stringify(configuration)};
const status = document.getElementById("status");
const connect = document.getElementById("connect");

if (location.hostname !== "sistema-oficinas-homologacao.vercel.app" || !configuration) {
  status.textContent = "Conexão de teste indisponível neste ambiente.";
} else {
  window.fbAsyncInit = () => {
    FB.init({ appId: configuration.appId, version: "v27.0", xfbml: false, autoLogAppEvents: false });
    status.textContent = "Pronto para abrir a autorização da Meta.";
    connect.disabled = false;
  };

  connect.addEventListener("click", () => {
    connect.disabled = true;
    status.textContent = "Aguardando autorização na Meta…";
    try {
      FB.login(response => {
        connect.disabled = false;
        status.textContent = response?.authResponse?.code
          ? "A Meta retornou a autorização de teste. Nenhum número foi vinculado ao OSDrive."
          : "A autorização não foi concluída. Você pode tentar novamente.";
      }, {
        config_id: configuration.configId,
        response_type: "code",
        override_default_response_type: true,
        extras: {
          setup: {},
          featureType: "whatsapp_business_app_onboarding",
          sessionInfoVersion: "3",
        },
      });
    } catch {
      connect.disabled = false;
      status.textContent = "Não foi possível abrir a autorização da Meta.";
    }
  });

  const sdk = document.createElement("script");
  sdk.src = "https://connect.facebook.net/en_US/sdk.js";
  sdk.async = true;
  sdk.crossOrigin = "anonymous";
  sdk.onerror = () => { status.textContent = "Não foi possível carregar a Meta. Recarregue a página."; };
  document.head.append(sdk);
}
`);
