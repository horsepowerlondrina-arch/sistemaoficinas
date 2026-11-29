# AUD-06 a AUD-21 — Escopo e critérios

- AUD-06: rota específica de arquivo histórico antes da rota parametrizada; serviços de leitura e autorização preservados. Transferência continua exclusiva da administração central.
- AUD-07: erros transitórios de rede/servidor preservam a sessão e o rascunho, com aviso e tentativa periódica. Expiração/revogação confirmada encerra a sessão; acesso alterado confirmado sem nova projeção não mantém dados anteriores.
- AUD-08/09: criação de reserva somente em data vigente/futura de atendimento com profissional produtivo ativo; último dia selecionado é dono do resultado da consulta; cancelamento e reservas fora do expediente preservados.
- AUD-10/11: abas financeiras usam a mesma regra do roteador; checklists em consulta e agenda sem permissão de escrita não oferecem operações de alteração. Sem afrouxar controles do servidor.
- AUD-12: a permissão de histórico controla a visão consolidada no cadastro. Ela não amplia ou revoga OS individualmente autorizadas por perfil e atribuição; pesquisa e relatórios continuam sujeitos à projeção e às permissões respectivas.
- AUD-13: mantém o recebimento integral já existente da OS no plano Básico, sem criar integração financeira nova nem duplicar registros. Redirecionamento de links antigos condicionado à permissão do fluxo simples. Validação existente no CI de planos e nos testes de recebimento.
- AUD-14: módulos públicos/admin menos usados carregados sob demanda, e consultas de histórico financeiro/estoque descartadas pela projeção não são executadas. Preserva o contrato da área de trabalho e relatórios completos. Paginação real, cache incremental e medição com volume equivalente à projeção comercial requerem uma evolução de arquitetura separada; não truncar dados para mascarar desempenho.
- AUD-15/21: inventário estrutural e planos representativos no PostgreSQL 17 descartável. Avisos de produção anteriores são sinais para investigação, não prova de falha. Não alterar índices/políticas remotos sem plano revisado e autorização específica. CSP inicialmente em modo relatório, sem bloqueio para preservar câmera, extensão, impressão e links; enforcement somente após validar origens/fluxos reais. Não adicionar políticas permissivas para eliminar avisos.
- AUD-16: contraste de textos pequenos no CSS global revisado; evidência objetiva para cabeçalhos de tabela. Sem promessa de certificação WCAG de todas as telas.
- AUD-17: fast-xml-parser fixado na versão 5.12.1. Testes de leitura, validação, impostos, quantidades, duplicidade e importação preservados.
- AUD-18: Horse Power mantém entrada canônica /sistema e os caminhos operacionais compatíveis; não remover aliases de orçamentos, cadastros e serviços nem links públicos emitidos. Componentes locais de transferência abandonados removidos; administração central permanece. A rota antiga de resultados continua não aplicável, não reativada.
- AUD-19: sessão sinaliza se cobrança comercial se aplica à implantação; aba oculta na Horse Power definitiva sem retirar do OSDrive.
- AUD-20: terminologia de fornecedores, perfil e conta, taxas pt-BR, mensagens de erro e retorno corrigidas; não alterar snapshots/documentos emitidos.

As capturas de regressão são feitas no CI com dados fictícios. Nenhuma operação de teste deve ser realizada na base de produção.

## AUD-21 — encerramento em 29/11/2026

**Concluído.** A Política de Segurança de Conteúdo (CSP) está em modo de bloqueio nos três endereços oficiais. As fontes DM Sans e Manrope são servidas pela própria aplicação. A coleta de relatórios CSP ficou restrita ao OSDrive Testes.

| Ambiente | Etapa e PR integrado | Commit publicado | Deploy Vercel | GitHub Actions |
| --- | --- | --- | --- | --- |
| OSDrive Testes | Coleta em modo relatório · [#270](https://github.com/horsepowerlondrina-arch/sistemaoficinas/pull/270) | [`51477d63ba2165ea5e421b726456e4f762a6abfd`](https://github.com/horsepowerlondrina-arch/sistemaoficinas/commit/51477d63ba2165ea5e421b726456e4f762a6abfd) | `dpl_GYfZZZBUuEnpXew1ScsvWVKqxNPS` | [Aprovado](https://github.com/horsepowerlondrina-arch/sistemaoficinas/actions/runs/46217745470) |
| OSDrive Testes | Fontes locais e bloqueio · [#271](https://github.com/horsepowerlondrina-arch/sistemaoficinas/pull/271) | [`388356b0d3cc1b4636ecd66416577c9ae99c2df8`](https://github.com/horsepowerlondrina-arch/sistemaoficinas/commit/388356b0d3cc1b4636ecd66416577c9ae99c2df8) | `dpl_HmQxi2mkTtKjyJ9tNoKENu5kcEZS` | [Aprovado](https://github.com/horsepowerlondrina-arch/sistemaoficinas/actions/runs/46273927399) |
| OSDrive | Fontes locais e bloqueio · [#272](https://github.com/horsepowerlondrina-arch/sistemaoficinas/pull/272) | [`ff8899d5e70052bf324ebaa08d49adc3958c8d59`](https://github.com/horsepowerlondrina-arch/sistemaoficinas/commit/ff8899d5e70052bf324ebaa08d49adc3958c8d59) | `dpl_G761G3ieSUj5jjfP9c3XTaYw4Cwn` | [Aprovado](https://github.com/horsepowerlondrina-arch/sistemaoficinas/actions/runs/46275695674) |
| Horse Power | Fontes locais, ainda em modo relatório · [#273](https://github.com/horsepowerlondrina-arch/sistemaoficinas/pull/273) | [`d491f1ef1fb3b8b4c39f4411e08fc6f4ab8669d0`](https://github.com/horsepowerlondrina-arch/sistemaoficinas/commit/d491f1ef1fb3b8b4c39f4411e08fc6f4ab8669d0) | `dpl_JD1nHnhn6pr2Gk949kUB8EtCkAvt` | [Aprovado](https://github.com/horsepowerlondrina-arch/sistemaoficinas/actions/runs/46278092110) |
| Horse Power | Bloqueio · [#274](https://github.com/horsepowerlondrina-arch/sistemaoficinas/pull/274) | [`5fbdc7006ef1aa87a970edb35fb86a05db3c35f4`](https://github.com/horsepowerlondrina-arch/sistemaoficinas/commit/5fbdc7006ef1aa87a970edb35fb86a05db3c35f4) | `dpl_5CBZvTz4NkH3njz4dkSQ8x3Qdj6p` | [Aprovado](https://github.com/horsepowerlondrina-arch/sistemaoficinas/actions/runs/46281305867) |

### Validações por ambiente

- **[OSDrive Testes](https://sistema-oficinas-homologacao.vercel.app):** o cabeçalho de bloqueio foi confirmado em `/inicio` e `/admin`. O coletor respondeu HTTP 204 aos formatos de relatório exercitados; após a ativação, o relatório sintético foi identificado como evento de bloqueio no log. O registro é limitado a metadados sanitizados, sem URLs, tokens ou conteúdo da página. O responsável confirmou o uso da câmera do celular e a gravação da foto no rascunho do checklist antes e depois da ativação.
- **[OSDrive](https://osdrive.com.br):** o bloqueio e as fontes locais foram conferidos nas páginas públicas `/inicio`, `/admin` e `/criar-oficina`. A navegação até o checkout foi coberta em navegador isolado, sem cobrança ou envio de e-mail real. A extensão dos fornecedores não faz parte do OSDrive.
- **[Horse Power](https://oficinahorsepower.com.br):** bloqueio confirmado em `/`, `/sistema`, `/contato` e `/privacidade`; login e fontes locais conferidos sem alterar registros. O responsável confirmou captura no Sky Peças e na Rolemar tanto em modo relatório quanto em modo de bloqueio. O CI também exercitou a extensão Chrome MV3 v1.5.2 com provedores simulados. Não foram criadas exceções de script para os fornecedores. O bloqueio específico da Horse Power se aplica ao domínio oficial, não aos previews.

Os testes de regressão com dados fictícios cobriram checklist e fotos, impressão/PDF, link público válido e revogado sem login e bloqueio de script de teste. Na conferência final, os três deploys de bloqueio acima estavam ativos. Não foram encontrados erros de servidor na janela de 30 minutos consultada; isso não comprova ausência de violações no navegador, especialmente no OSDrive e na Horse Power, que não têm coletor de CSP.

Não ficou pendência para o escopo do AUD-21. Este registro é documental: não exige mudança de configuração, migração nem nova publicação da aplicação. Os commits publicados continuam sendo os indicados na tabela.
