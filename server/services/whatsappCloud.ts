interface WhatsAppCloudOptions {
  version: string;
  phoneNumberId: string;
  accessToken: string;
  request?: typeof fetch;
}

export function createWhatsAppCloud(options: WhatsAppCloudOptions) {
  const { version, phoneNumberId, accessToken, request = fetch } = options;
  if (!/^v[0-9]+\.0$/.test(version) || !/^[0-9]{1,32}$/.test(phoneNumberId) || !accessToken) {
    throw new Error("Configuração inválida do WhatsApp.");
  }
  const endpoint = `https://graph.facebook.com/${version}/${phoneNumberId}/messages`;

  return {
    async sendText(recipient: string, message: string): Promise<string> {
      const body = message.trim();
      if (!/^[0-9]{7,15}$/.test(recipient) || !body || body.length > 4096) {
        throw new Error("Confira o destinatário e o texto da mensagem.");
      }

      const response = await request(endpoint, {
        method: "POST",
        redirect: "error",
        signal: AbortSignal.timeout(15000),
        headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: recipient,
          type: "text",
          text: { body },
        }),
      });
      if (!response.ok) throw new Error(`A Meta recusou o envio (HTTP ${response.status}).`);
      const result = await response.json();
      const id = result?.messages?.[0]?.id;
      if (typeof id !== "string" || !id) throw new Error("A Meta não retornou o identificador da mensagem.");
      return id;
    },
  };
}
