// Immutable releases: add a new version instead of editing a document already shown to users.
export const workshopLegalVersions = {
  terms_version: "termos-teste-2026-11-29.1",
  privacy_version: "privacidade-teste-2026-11-29.1",
} as const;

export const workshopLegalDocuments = {
  termos: {
    title: "Termos de Uso do OSDrive",
    version: workshopLegalVersions.terms_version,
    sections: [
      { title: "Ambiente e objeto", paragraphs: [
        "Esta minuta vale apenas para a validação no OSDrive Testes. Use dados fictícios. Não utilize este ambiente para atender clientes, contratar um plano comercial ou fazer pagamentos reais.",
        "O OSDrive oferece ferramentas para cadastros, checklists, agenda, orçamentos, ordens de serviço e gestão de oficinas, de acordo com o plano e as permissões da conta.",
      ] },
      { title: "Conta e responsabilidades", paragraphs: [
        "A pessoa que faz o cadastro deve estar autorizada a representar a oficina. O acesso depende da confirmação do e-mail. A oficina administra seus colaboradores e deve proteger credenciais, revisar permissões e informar usos não autorizados.",
        "A oficina responde pelos dados que insere e pelos documentos que emite. Só deve cadastrar informações necessárias e compartilhar links de atendimento com os destinatários corretos.",
      ] },
      { title: "Teste, planos e contratação", paragraphs: [
        "O período de teste de 14 dias começa após a ativação da conta. Selecionar um plano no cadastro não é autorização para cobrar. No serviço comercial, valor, meio de pagamento, renovação e condições de cancelamento deverão ser apresentados antes de uma contratação separada.",
        "O término do teste ou do período pago pode limitar o acesso a somente leitura conforme as regras do serviço. O procedimento de cancelamento, exportação e encerramento e os prazos de recuperação dependem de confirmação antes do lançamento comercial.",
      ] },
      { title: "Suporte e versão", paragraphs: [
        "Em testes, use o canal de suporte do sistema para comunicar defeitos, sem anexar dados reais. Na edição comercial, a identificação do prestador, seu endereço e os canais de atendimento serão publicados após revisão.",
        "O cadastro registra a versão destes Termos aceita pela pessoa solicitante. Alterações materiais serão comunicadas antes de entrarem em vigor, conforme aplicável, sem apagar o histórico de versões.",
      ] },
    ],
  },
  privacidade: {
    title: "Política de Privacidade do OSDrive",
    version: workshopLegalVersions.privacy_version,
    sections: [
      { title: "Escopo e responsáveis", paragraphs: [
        "Esta é uma minuta exclusiva do OSDrive Testes. Não envie dados pessoais de clientes, documentos reais, fotos de atendimento ou dados de pagamento.",
        "O OSDrive decide como tratar dados necessários à gestão do serviço, como cadastro de contas, segurança, suporte e cobrança. Para os registros de atendimento tratados sob instruções da oficina, a oficina decide as finalidades e o OSDrive opera o serviço conforme essas instruções.",
      ] },
      { title: "Dados e finalidades", paragraphs: [
        "O cadastro usa os dados informados da oficina e do responsável para criar e ativar a conta. Durante a operação, o sistema pode tratar perfis, registros técnicos e de segurança, dados de clientes e veículos, fotos de checklists, serviços, documentos, registros financeiros e chamados, conforme os recursos utilizados.",
        "O acesso ao serviço, a segurança, o suporte e eventual cobrança têm finalidades diferentes. A leitura desta Política não constitui consentimento geral. Se uma atividade exigir consentimento, ele deverá ser solicitado separadamente.",
      ] },
      { title: "Acesso e compartilhamento", paragraphs: [
        "Os registros da oficina são acessíveis conforme o vínculo e as permissões atribuídas. Um link de atendimento que a oficina decidir compartilhar pode ser acessado por quem o tiver enquanto estiver válido. A revogação não apaga cópias já baixadas.",
        "Hospedagem, banco, arquivos, e-mail transacional e cobrança podem envolver prestadores que tratam dados necessários a esses serviços. A relação de prestadores efetivos, os papéis, as transferências internacionais e as salvaguardas da edição comercial precisam ser confirmados antes da publicação.",
      ] },
      { title: "Retenção, direitos e contato", paragraphs: [
        "Dados são conservados conforme a finalidade e obrigações aplicáveis. A edição comercial detalhará os prazos de operação, encerramento, cópias de segurança, auditoria e registros legais. Não há promessa de recuperação de dados inseridos no ambiente de teste.",
        "O canal de privacidade previsto é privacidade@osdrive.com.br. Solicitações relacionadas a um atendimento também podem ser feitas à oficina responsável. A identificação do prestador e o procedimento definitivo de atendimento de direitos serão incluídos após revisão.",
      ] },
    ],
  },
} as const;

export type WorkshopLegalKind = keyof typeof workshopLegalDocuments;
export type WorkshopLegalVersions = typeof workshopLegalVersions;
