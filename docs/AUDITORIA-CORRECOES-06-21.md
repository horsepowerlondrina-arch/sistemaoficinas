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
