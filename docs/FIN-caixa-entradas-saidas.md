# Entradas e saídas avulsas e contas vinculadas à OS

## Fluxo

O Caixa oferece Registrar entrada e Registrar saída. Entradas exigem conta ativa, data efetiva, valor em centavos, categoria, descrição e forma de pagamento; contraparte e observações são opcionais. Categorias: Receita avulsa, Reembolso recebido, Aporte de sócio, Empréstimo recebido e Outras entradas. São movimentos de dinheiro, sem criar OS ou receita realizada nos relatórios de OS.

Saídas permitem pagar uma conta existente ou registrar uma nova despesa já paga. O primeiro caminho baixa a própria conta a pagar do fornecedor (`payables`), sem criar outro. Se o valor ainda não foi informado, seu preenchimento e pagamento ocorrem na mesma transação. O segundo cria uma única conta paga e o movimento correspondente, atomicamente. Falha de conta, data, permissão ou auditoria reverte toda a operação. Contas previstas continuam sem efeito no saldo até o pagamento.

Categorias sugeridas compartilhadas com Contas a pagar: Aluguel e estrutura; Água, energia, telefone e internet; Peças, materiais e consumíveis; Serviços de terceiros; Pessoal; Sistemas e assinaturas; Manutenção e equipamentos; Tarifas bancárias e juros; Outras despesas. Categorias históricas, incluindo Fixo/Variável, não são reclassificadas. Contas a pagar mantém categorias personalizadas existentes. O formulário avulso alerta sobre valor e descrição/fornecedor semelhantes, inclusive contas já pagas; contas em aberto podem ser selecionadas no próprio aviso. Coincidências não bloqueiam despesas legítimas diferentes.

## Serviços de terceiros

Uma conta pode ser vinculada a uma OS da mesma oficina. A categoria Serviços de terceiros oferece a seleção da OS. A tela da OS oferece Contas de terceiros, abrindo Contas a pagar filtrada por aquela OS, sem limitar o mês e incluindo contas pagas. Nova conta nesse contexto já vem com o vínculo e a categoria preenchidos. O vínculo também aparece na lista de contas, no extrato e nas exportações do Caixa.

Criar conta, pagar fornecedor e finalizar OS são ações independentes. É possível pagar antes ou depois da finalização; finalizar, reabrir ou cancelar a OS não baixa automaticamente o fornecedor. O pagamento não modifica itens, custo registrado, preço, total, estoque ou resultado da OS. O custo técnico continua registrado na própria OS e não é deduzido uma segunda vez pelo pagamento. Os valores da obrigação com o fornecedor são informados explicitamente; não há sincronização automática que reescreva custos ou contas já existentes.

## Integridade e permissões

Entradas usam a permissão existente finance.receive; saídas e contas, finance.expenses. O novo endpoint exige módulo financeiro ativo e recusa escopo restrito a OS atribuídas. O servidor deriva a oficina da sessão; vínculos com contas e OS são validados no servidor. Consultas e gravações permanecem sob RLS. Nenhuma nova permissão ou grant é introduzida.

Chaves idempotentes protegem as novas entradas e criação de despesas. A unicidade já existente dos movimentos `(tenant_id,origin,source_id)` impede duas saídas para a mesma conta a pagar. Repetição do pagamento com a mesma conta, data, forma e valor retorna sucesso sem novo movimento; dados divergentes são recusados. A trava transacional por oficina serializa criação, pagamentos e ajustes.

Entradas avulsas reutilizam cash_movements com origem receipt e source_id prefixado por manual-entry:, distinguindo-as de parcelas de OS. O payload preserva categoria, contraparte, observações e pedido; há evento de auditoria com autoria. Não são incluídas em cash_entries de OS. Saídas preservam o vínculo com payables. O histórico financeiro geral inclui entradas avulsas sem duplicar pagamentos. Relatórios de caixa e Excel identificam categoria e OS. A transferência/importação preserva o vínculo de payables com a OS, inclusive quando IDs precisam ser remapeados.

## Migração e publicação

Migração remota gerada pelo CLI: `20261218020714_cash_manual_entries_payable_order.sql`. Acrescenta somente `horse_power.payables.order_id` anulável, uma chave estrangeira composta por oficina/OS e índice. Não altera valores, status ou pagamentos históricos. As políticas e permissões existentes da tabela são preservadas. Código antigo continua compatível com a coluna adicional. SQLite recebe migração 41 com referência e validação de oficina; PostgreSQL descartável recebe 053-payable-order.sql.

Aplicar a expansão antes de publicar o código. A execução em Supabase persistente exige autorização específica: OSDrive Testes vnclahdnirqlcbamodqy, OSDrive fbsydwogucicfjwwbtts e Horse Power rvlovjpquozbrsszsxwe. Não aplicar automaticamente migração remota ou criar lançamentos reais durante os testes. Código de produção deve ser conciliado por PR na linha própria de cada instalação e validado em CI.

Reversão de código pode preservar a coluna adicional; não remover a coluna nem contas vinculadas durante rollback. Transferências entre contas e retiradas dos sócios continuam fora desta etapa. Correção de recebimentos de OS usa o estorno existente; novos lançamentos manuais não recebem edição silenciosa de histórico.

## Validação

Testes de centavos, categorias, pagamento variável, repetição, concorrência, rollback, isolamento e permissões; pagamento antes/depois da finalização; ausência de baixa automática; manutenção do custo da OS. Integração usa PostgreSQL 17 temporário do CI. Interface real em Chromium, desktop e celular, com API e dados fictícios: entrada, aviso de duplicidade, seleção de conta existente e terceiros vinculados à OS. Capturas privadas em docs/mapeamento-visual, módulo 08-financeiro.
