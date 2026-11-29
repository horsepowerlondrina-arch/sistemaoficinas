# Política de Privacidade do OSDrive — minuta

**Versão de trabalho, não vigente.** Antes de publicar, revise os campos **[A CONFIRMAR]** e confira as finalidades, os prazos e os fornecedores efetivos. Este documento não é a política da Horse Power nem do seu conector de navegador.

## 1. Quem trata os dados e como entrar em contato

O OSDrive é operado por **[A CONFIRMAR: nome completo ou razão social, identificação e contato do responsável pelo tratamento]**. O canal de privacidade registrado para receber solicitações é [privacidade@osdrive.com.br](mailto:privacidade@osdrive.com.br). **[A CONFIRMAR: responsável operacional pelo canal, encarregado ou hipótese de dispensa aplicável e forma de encaminhar solicitações às oficinas.]**

O OSDrive decide sobre o tratamento necessário à gestão de contas e assinaturas, à segurança e ao suporte do próprio serviço. Em relação aos registros inseridos para os atendimentos da oficina, ela decide quais dados coletar e por que usá-los. Quando trata esses registros conforme as instruções da oficina para disponibilizar as funcionalidades contratadas, o OSDrive atua como operador. Esses papéis dependem de quem toma as decisões sobre cada tratamento.

## 2. Quais dados tratamos e por quê

| Dados e origem | Para que são usados |
| --- | --- |
| Informações do responsável, da oficina e dos usuários, como nome, contatos, identificação quando solicitada, perfil e vínculo | Criar a oficina, convidar a equipe, confirmar e recuperar contas e aplicar permissões. |
| Credenciais protegidas, identificadores de sessão e registros de acesso, tentativas ou auditoria | Autenticar usuários, manter a sessão, prevenir uso indevido e investigar incidentes. |
| Registros que a oficina insere: clientes, placas e veículos, equipe, fornecedores, checklists, fotos e assinaturas, orçamentos, ordens de serviço e registros financeiros da operação | Permitir que a oficina gerencie seus atendimentos, emita documentos, consulte o histórico e, quando disponível, exporte seus registros. |
| Plano e referências de pagamento, valores, período coberto, identificação de assinatura e contato de faturamento | Oferecer a assinatura, processar, conciliar e auditar cobranças e prestar suporte relacionado. |
| Informações que o usuário inclui em chamado ou envia pelo canal de privacidade | Receber, analisar e responder solicitações. |
| Dados enviados sob demanda a integrações, como placa para consulta de veículo | Executar a funcionalidade solicitada quando habilitada. |

Para os tratamentos que controla, o OSDrive usa a base legal adequada a cada finalidade: por exemplo, execução do contrato quando aplicável ao titular, cumprimento de obrigação legal e, quando justificado, legítimo interesse para segurança e prevenção de abuso, respeitados os direitos do titular. A oficina determina as bases legais dos seus próprios atendimentos. Quando o consentimento for a base necessária, será solicitado separadamente; a aceitação dos Termos não constitui consentimento geral. **[A CONFIRMAR: matriz de bases, finalidades, categorias dos titulares e tratamentos opcionais.]**

No fluxo de checkout hospedado documentado, os dados completos do cartão são informados na Stripe. O OSDrive recebe as referências e os resultados necessários à cobrança, não o número completo do cartão ou seu código de segurança. **[A CONFIRMAR: aderência de todos os meios de pagamento oferecidos.]**

## 3. Sessões, links compartilhados e acesso

O serviço usa cookies necessários para autenticação e para manter a sessão. **[A CONFIRMAR: inventário efetivo de cookies e tecnologias semelhantes no site, aplicativo e etapas externas; incluir aviso e controles específicos se houver tecnologias não necessárias.]**

Os registros operacionais ficam disponíveis à oficina e às pessoas que ela autoriza. A equipe do OSDrive pode acessar apenas as informações necessárias para funções autorizadas, como suporte, segurança ou recuperação, conforme as permissões aplicáveis. Quando a oficina emite um link de documento, qualquer pessoa com o endereço pode consultá-lo enquanto estiver válido. A oficina pode impedir novos acessos revogando o link, mas essa ação não retira cópias feitas anteriormente.

## 4. Prestadores e transferências internacionais

Os prestadores devem receber apenas os dados necessários à função desempenhada. A lista abaixo é um **inventário de revisão**, não uma afirmação de que todas as integrações estão ativas ou de que todos os prestadores têm o mesmo papel jurídico.

| Fluxo | Prestador identificado ou a confirmar |
| --- | --- |
| Hospedagem web e funções de servidor | Vercel. |
| Banco e armazenamento de fotos | Supabase e Supabase Storage. |
| E-mails de ativação, recuperação e outros avisos transacionais | Resend, conforme a funcionalidade efetivamente habilitada. |
| Contratação e cobrança | Stripe, para o fluxo de assinatura documentado. |
| Consulta veicular sob demanda | FipePlaca, se a integração estiver habilitada para a oficina. |
| Recebimento de solicitações de privacidade | Roteamento ImprovMX para a caixa Gmail do OSDrive, conforme o teste de recebimento registrado. |
| Guarda externa de cópia de segurança | Google Drive na rotina comercial documentada; confirmar uso recorrente e acesso atual. |

**[A CONFIRMAR: nomes jurídicos, papéis, categorias compartilhadas, regiões e países de processamento e suporte, transferências posteriores, prazos, contratos e mecanismos aplicáveis.]** Se houver transferência internacional, a versão pública explicará, conforme aplicável, destino, finalidade, duração, responsabilidades, salvaguardas e direitos dos titulares, em linguagem acessível. Não se deve presumir localização exclusivamente brasileira pela região de uma única infraestrutura.

## 5. Conservação, encerramento e segurança

Os registros da oficina são mantidos para prestação do serviço e, quando aplicável, pelo período de consulta e exportação comunicado no encerramento. Dados de conta, cobrança, segurança, suporte e auditoria podem ter prazos distintos, conforme finalidade e obrigações aplicáveis. Os registros que precisem ser conservados após o encerramento devem se limitar ao necessário e manter acesso restrito.

A cópia temporária de recuperação após o encerramento, prevista por até 15 dias após a exclusão operacional **se o fluxo estiver ativo**, é distinta do backup de continuidade da plataforma. A existência de uma cópia de segurança não garante recuperação individual a pedido. **[A CONFIRMAR: prazos por categoria, condição em produção da política de 90 dias, retenção dos backups de continuidade, exceções legais e procedimento de descarte.]**

O OSDrive aplica controle de acesso e separação dos dados por oficina. As fotos da operação destinadas ao armazenamento privado não são disponibilizadas como arquivos de acesso público, e a cópia externa registrada é criptografada. **[A CONFIRMAR: controles vigentes, escopo das cópias, procedimentos de incidentes e recuperação.]** Em caso de incidente, o OSDrive adotará providências de contenção e comunicação conforme seu papel e a legislação aplicável.

## 6. Direitos e solicitações

Nos termos da LGPD, o titular pode pedir confirmação de tratamento, acesso, correção, anonimização, bloqueio ou eliminação de dados desnecessários ou tratados irregularmente e portabilidade, conforme a regulamentação aplicável. Também pode pedir informações sobre compartilhamento, sobre a possibilidade de negar consentimento e suas consequências, revogar consentimento e solicitar a eliminação de dados tratados com essa base, respeitadas as exceções legais. A oposição a tratamento irregular e a revisão de decisões unicamente automatizadas aplicam-se quando cabíveis. A LGPD também prevê o direito de peticionar à ANPD.

Envie seu pedido a [privacidade@osdrive.com.br](mailto:privacidade@osdrive.com.br). Podemos solicitar apenas as informações necessárias para confirmar sua identidade. Não envie senhas, tokens de acesso ou dados completos de cartão. Quando a solicitação disser respeito ao atendimento realizado por uma oficina, orientaremos o contato com a oficina responsável ou encaminharemos a solicitação quando apropriado. O OSDrive responderá pelos tratamentos que controla, observados os prazos aplicáveis.

## 7. Alterações e vigência

O OSDrive deve manter a versão vigente acessível e comunicar alterações relevantes nas finalidades, nos compartilhamentos ou na conservação dos dados. **[A CONFIRMAR: versão, vigência, URL pública correta e forma de comunicação.]**
