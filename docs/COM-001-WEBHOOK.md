# COM-001 — Recebimento WhatsApp

Rota: `/api/whatsapp/webhook`, pública antes do parser JSON e da autenticação de usuários.
GET valida `hub.verify_token`; POST valida HMAC SHA256 dos bytes originais com o segredo do app Meta.
A resposta 200 a mensagens de texto aceitas ocorre somente depois do commit. Falha de gravação retorna 503 para nova tentativa da Meta.

## Ativação do piloto

Configurar no servidor, nunca em variáveis VITE ou no chat:
- `WHATSAPP_WEBHOOK_ENABLED=true`
- `WHATSAPP_APP_SECRET`: segredo do aplicativo Meta.
- `WHATSAPP_VERIFY_TOKEN`: valor aleatório exclusivo para confirmação do callback.
- `WHATSAPP_TENANT_ID`: oficina confirmada no banco deste ambiente.
- `WHATSAPP_BUSINESS_ACCOUNT_ID`: conta empresarial autorizada.
- `WHATSAPP_PHONE_NUMBER_ID`: identificador do número autorizado.

Os três identificadores devem coincidir com uma linha em `horse_power.whatsapp_channels`.
A oficina vem da configuração confiável do servidor, nunca do corpo HTTP.
A tabela de canais não pode ser alterada pelo papel operacional.

Antes de habilitar, aplicar com autorização específica `ops/whatsapp/horse-power-inbox.sql`
no banco definitivo Horse Power, cadastrar somente o canal aprovado e configurar segredos na Vercel.
O arquivo é aditivo e não altera clientes nem históricos. Não executar migrações locais contra banco remoto.
A migração local equivalente é validada exclusivamente no PostgreSQL 17 descartável.

Depois, publicar e confirmar o GET de challenge na Meta para
`https://oficinahorsepower.com.br/api/whatsapp/webhook`, assinar o campo `messages`
e validar o recebimento usando contato de teste autorizado. Não mudar o número comercial nesta etapa.

## Escopo e limites

Esta entrega recebe textos, deduplica por oficina/número/ID Meta e associa cliente existente quando seu telefone é inequívoco.
Números de outros canais são ignorados. Eventos de status e mídia ainda não são persistidos;
não anunciar suporte a áudios, imagens, confirmação de entrega ou histórico importado.
A tela demonstrativa de atendimento continua com dados fictícios: ainda necessita integração com leitura e envio reais.
Sem configuração completa a rota retorna 503, sem bloquear o restante da aplicação.
Nenhum token de envio é necessário para receber webhooks. O serviço de envio permanece não conectado a rotas operacionais.
A migração local inclui as novas tabelas no suplemento de recuperação e na ordem de retenção.
A ativação remota nesta entrega limita-se à Horse Power; outros ambientes exigem migração própria validada.

## Validações

`npm test` inclui challenge, HMAC, indisponibilidade e roteamento público.
`npm run test:postgres` inclui concorrência, duplicação, isolamento, vínculo ao cliente, rollback e canal revogado.
