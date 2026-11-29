# AUD-14 — Carregamento progressivo

- Contrato antigo GET /api/workspace, sem parâmetro, permanece completo e compatível.
- A interface solicita uma visão explícita por tela. Listas e pesquisa global mantêm metadados leves de todas as OS; abrir atendimento hidrata somente seus itens completos. Identidades, catálogo e profissionais completos são solicitados quando o fluxo usa esses dados.
- Relatórios, painel e exportações mantêm dados completos e a mesma seleção/totais. No botão de relatório da lista de OS, o histórico detalhado é solicitado apenas ao abrir o relatório; fechar libera a referência.
- Checklists e movimentações utilizam páginas de 50 resultados no servidor, com busca sobre todo o histórico, ordem estável, filtro por OS quando necessário e contagem completa. Estoque consulta movimentações somente ao abrir a respectiva aba.
- Listas de OS, cadastros, saldos, contas e históricos do cadastro renderizam 50 linhas por página, preservando pesquisa, ordenação, edição e totais completos. O catálogo de seleção e o histórico analítico completo não são truncados. Metadados resumidos das listas de OS/catálogo/clientes permanecem na sessão para busca global e avisos; não equivale a paginar cada consulta de identidade no servidor.
- As rotas operacionais pesadas são módulos assíncronos. O App não renderiza o formulário de um atendimento até a resposta da visão correspondente. Respostas obsoletas são ignoradas. A sessão transitória continua preservada.
- Os testes medem respostas JSON de 2.000 OS e 24.000 itens fictícios, conferem equivalência da API antiga, integridade dos itens/totais e páginas 1 a 3. A validação do PostgreSQL em CI usa somente o banco descartável. Tempo individual é indicativo, não previsão de latência móvel/produção.
- Não foram criados índices ou alterado o schema remoto nesta tarefa.
