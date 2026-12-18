# Estorno de recebimentos da OS

Correção do bloqueio após recebimento parcial ou integral. Na tela de recebimento, o usuário com a permissão existente `finance.reverse` escolhe **Estornar recebimentos**, informa um motivo de 10 a 500 caracteres e confirma. Isso estorna todos os recebimentos confirmados da OS; o restante do plano é descartado e pode ser configurado novamente. A OS permanece finalizada até o usuário optar por reabri-la pelo fluxo habitual.

## Histórico e caixa

Reutiliza o mecanismo de arquivamento detalhado de `audit_events.metadata` já usado no recebimento Básico. O evento `payment.receipt_reversed`, vinculado à OS e ao autor, guarda motivo, chave idempotente, recebível, todas as parcelas, entradas originais e movimentos de caixa completos. Antes de remover o plano operacional ativo, exige confirmação de que esse arquivo foi persistido; falha da auditoria ou inconsistência reverte a transação inteira. O histórico da OS sobrevive à reabertura e a um novo recebível.

Os movimentos originais de `cash_movements` são preservados. Cada movimento confirmado recebe uma compensação negativa, na conta original, identificada por origem, pedido e movimento anterior. Liquidação de cartão ainda futura é compensada na mesma data futura, evitando retirar dinheiro do saldo de hoje. Sem movimento histórico associado, não fabrica saída em uma conta escolhida agora. O histórico geral sem conta usa somente recebimentos ativos; o arquivo auditável preserva os dados do recebimento retirado desse controle operacional.

Após o estorno, zera a configuração do plano, libera desconto/forma de pagamento e invalida links/revisões públicas correntes. Valores da OS, itens, descontos e estoque não são modificados pelo estorno; a reabertura usa o fluxo existente de estoque. A ação corrige os registros internos; não chama banco, adquirente, Pix nem serviço de devolução de dinheiro.

## Segurança e compatibilidade

Sem migração de banco e sem novas permissões ou grants. APIs escopadas pela oficina e visibilidade da OS; proprietários legados preservam a compatibilidade. Configuração de plano, desconto, recebimento, estorno, reabertura e ajuste de saldo usam a mesma trava transacional por oficina. O pedido repetido não gera segunda compensação. Partes, recebimentos agregados de cartão e valores em centavos são conciliados antes de modificar o estado. O fluxo Básico existente permanece independente.

## Verificação e publicação

Testes gravadores somente com dados fictícios em SQLite temporário ou PostgreSQL 17 descartável do CI. Cenários: parcial, integral/misto, taxas, juros, centavos, liquidação futura, chave repetida, pedidos concorrentes, auditoria ausente, valores inconsistentes, permissões, isolamento, nova forma de pagamento e reabertura com estoque. Interface desktop/mobile com motivo obrigatório e histórico; capturas na biblioteca privada.

Publicação segue docs/PUBLICACAO.md: OSDrive Testes, OSDrive e Horse Power, preparando candidatos e promovendo o mesmo deployment após as verificações disponíveis. Nenhum recebimento real é estornado durante a entrega. Reversão de código não desfaz estornos que o usuário efetuar posteriormente; os snapshots e movimentos compensatórios permanecem no banco.
