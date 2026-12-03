# Auditoria de requisitos — Fórmula 1 World

**Escopo:** revisão documental da especificação V1.0 (8 páginas), `PROJETO.md` e `DECISOES_PENDENTES.md`. Sem aplicação implementada; nenhum teste de software executado. Esta matriz define verificações futuras, não certifica viabilidade financeira.

## Conclusão
A base técnica mapeia os fluxos centrais e vários critérios de aceite, mas ainda não está pronta para implementação financeira de produção: D05 (ordem/qualificação), D06 (centavos), D08 (incerteza/estornos) e política de calendário precisam de decisão. A própria especificação declara não detalhadas a origem da receita e a viabilidade. Manter isso como bloqueio para aprovação financeira, sem inferir que a operação é viável ou inviável.

## Matriz verificável

| Área / requisito confirmado | Cenário de aceite futuro | Resultado esperado | Situação / observação |
|---|---|---|---|
| Pacotes, taxas e tetos | Criar uma instância de cada pacote e apurar um dia | Valores e tetos coincidem com catálogo; cálculo usa valor integral | Regras explícitas, implementar teste parametrizado |
| Teto bruto de 200% | Capital + rendimentos + bônus atingem limite; aplicar saque/taxa/recompra depois | Nunca exceder 2× valor integral; saque, taxa e recompra não restauram capacidade | Confirmado; testar ledger e concorrência |
| Dividendo próprio | Capacidade restante menor que dividendo diário; coexistem outras instâncias | Creditar apenas saldo restante naquela instância; excesso perdido, sem migração | Confirmado |
| Rede / pacotes elegíveis | Comissão maior que capacidade do pacote menor e existe outro ativo | Alocar em ordem crescente; excedente segue; sem capacidade, perde | Regra funcional clara; desempate entre mesmo valor é sugestão D04, não decisão |
| Qualificação no instante | Instância do recebedor atinge teto no mesmo instante que bônus é avaliado | Só qualifica conforme ordem temporal aprovada | D05 bloqueia expectativa determinística; obter decisão antes de codificar |
| Concorrência em tetos | Dois eventos simultâneos tentam consumir a mesma capacidade | Serialização/controle transacional impede alocação acima do teto; soma auditável | Arquitetura prevê transação, cenário ainda precisa de teste concorrente |
| Ciclos por aquisição | Comprar dois pacotes em horários distintos; liberar no marco de 5 dias e após encerramento | Cada ciclo conta da ativação daquela aquisição; saldo libera no prazo; término não antecipa | Confirmado em conceito; definir inclusividade do instante e calendário operacional |
| Início de rendimento | Verificar imediatamente antes/depois de 24h, incluindo fim de semana | Primeiro crédito não ocorre antes de 24h; processamento diário contínuo | Confirmado; definir fuso, precisão do instante e retentativa |
| Pix idempotente | Repetir webhook e entregar eventos fora de ordem | Uma ativação, um depósito/compra e uma apuração de comissão por cobrança; evento duplicado não duplica efeito | Idempotência indicada; ciclo de vida e estorno D08 pendentes |
| Compra e carteira | Tentar combinar carteiras; duas compras concorrentes com mesmo saldo; saldo bloqueado | Não combina; débito atômico; saldo bloqueado não pode gastar; falha não deixa débito parcial | Confirmado; testar isolamento e rollback |
| Códigos sob concorrência | Última vaga reclamada por múltiplas contas; mesma conta resgata repetidamente | Limite global respeitado; no máximo um resgate por conta/código; crédito e reserva atômicos | Confirmado; definir reserva/expiração de tentativa e validade inclusiva |
| Saques e reserva | Pedidos simultâneos, rejeição definitiva, timeout e resultado incerto | Reservar bruto atomicamente; rejeição libera apenas após definitividade; incerto permanece reservado | Regras de reversão D08 pendentes; timeout não pode duplicar payout |
| Taxas e arredondamento | Calcular 7%/5%, líquido e comissão com fração menor que centavo | Regra reproduzível sem ponto flutuante, soma contábil reconciliável | D06 precisa decidir arredondamento, resíduo e momento da aplicação |
| Bônus direto/unilevel | Aquisição com saldo e compra Pix; recebedor sem pacote elegível; comissão em seis níveis | Compra confirmada, inclusive com saldo, gera apuração única; sem qualificação, perde; taxas 10/8/6/4/2/1 sobre dividendo efetivamente contabilizado | Confirmado; simultaneidade depende de D05 |
| Preço/desconto e histórico | Alterar produto/desconto e consultar compra antiga e nova | Registrar preço integral, desconto e pago; rendimento/teto/bônus/qualificação usam integral | Confirmado. Preservar versão histórica é sugestão D07 a aprovar |
| Indicadores, árvore e privacidade | Atravessar profundidade >6 e consultar visões autorizadas/não autorizadas | Árvore exibe toda profundidade; pagamento limita a seis níveis; nomes/telefones somente conforme permissão | Profundidade confirmada; política de permissões pendente |
| Janela de saque | Pedidos às 11:59, 12:00, 18:00 e 18:01 Brasília | Respeitar janela operacional definida | Limites inclusivos pendentes; mínimo bruto R$25 e prazo de até 36h confirmados |

## Pendências que afetam aceite

1. **D05 — ordem dos eventos e qualificação:** decidir ordem entre dividendo, bônus direto/unilevel e encerramento; estabelecer instante de qualificação e desempate determinístico. A proposta registrada é sugestão, não regra aprovada.
2. **D06 — precisão:** escolher política monetária de arredondamento, tratamento de frações e destino do resíduo na liquidação; definir em qual etapa arredondar cada crédito.
3. **D08 — Pix/saques:** definir estados finais, pagamentos tardios, devoluções, rejeições, falhas e como reverter bônus já distribuídos sem editar ledger.
4. **Códigos e concorrência:** especificar se reservar vaga durante operação e quando expirar; validade/liberação e limite em timezone definido.
5. **Calendário:** definir inclusão de 18:00, dias corridos vs. datas locais nos ciclos e regra para horário de verão/relógio, usando Brasília conforme escopo.
6. **Outras decisões:** cadastro sem indicador e recuperação, descontos por método, base dos volumes exibidos, desempate de pacotes iguais, permissões de dados da rede e efeito de alterações administrativas.
7. **Viabilidade:** origem de receita e validação financeira não constam; requer análise responsável independente antes de operação real.

## Recomendação
Antes de implementação financeira, obter decisões documentadas para itens 1–6 e transformá-las em exemplos de entrada/saída aceitos pelo negócio. Depois, executar testes unitários, integração e concorrência sobre ledger, idempotência Pix, reservas e limites. Até lá: status documental **AJUSTES** para prontidão de produção; não é aprovação nem reprovação financeira.
