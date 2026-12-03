# F?rmula 1 World ? base do projeto

Status: planejamento t?cnico inicial. N?o h? aplica??o implementada ou integra??o financeira configurada.
Fonte: Formula_1_World_Especificacao_TI.pdf, V1.0, oito p?ginas.
Data: 05/11/2026. Prazo, or?amento, respons?vel pelo neg?cio e provedor Pix ainda n?o informados.

## Objetivo e entreg?veis
Construir uma aplica??o web responsiva com ?rea do participante e administra??o, seguindo a especifica??o. Entreg?veis propostos: interface, API, banco de dados, motor financeiro, processamento agendado, integra??o Pix, painel administrativo e documenta??o operacional.

## Regras confirmadas

| Pacote | Valor integral | Taxa di?ria | Dividendo di?rio | Teto total |
|---|---:|---:|---:|---:|
| Alpine | R$ 40 | 2,6% | R$ 1,04 | R$ 80 |
| Audi | R$ 80 | 2,8% | R$ 2,24 | R$ 160 |
| Williams | R$ 160 | 3,0% | R$ 4,80 | R$ 320 |
| Aston Martin | R$ 320 | 3,2% | R$ 10,24 | R$ 640 |
| Red Bull Racing | R$ 640 | 3,4% | R$ 21,76 | R$ 1.280 |
| Mercedes | R$ 1.280 | 3,6% | R$ 46,08 | R$ 2.560 |
| McLaren | R$ 2.560 | 3,8% | R$ 97,28 | R$ 5.120 |
| Ferrari | R$ 5.120 | 4,0% | R$ 204,80 | R$ 10.240 |

- Cadastro: nome, e-mail, telefone, senha e v?nculo de indica??o. Link individual por usu?rio.
- Cada aquisi??o ? independente. V?rios pacotes s?o permitidos. Sem capitaliza??o autom?tica.
- Teto de 200% inclui capital, dividendos, b?nus direto e unilevel brutos; n?o h? devolu??o extra do capital. Saques, taxas e recompras n?o restauram teto.
- Dividendos come?am ap?s 24 horas, inclusive fins de semana. ?ltimo cr?dito limitado ao teto restante; excesso pr?prio ? perdido.
- Cada aquisi??o libera dividendos em ciclos de cinco dias a partir da ativa??o. Encerramento antecipado n?o antecipa a libera??o. Saldo liberado permanece dispon?vel.
- Carteira Compra: dep?sitos Pix e c?digos, uso somente em compras. Carteira Dividendos: rendimentos pr?prios, compras e saques apenas com saldo liberado. Carteira Equipe: b?nus direto e unilevel, saldo dispon?vel diariamente.
- Cada compra usa uma ?nica carteira suficiente ou Pix direto; n?o combinar carteiras.
- Dep?sito n?o ativa pacote nem gera comiss?o. Aquisi??o confirmada ativa pacote e gera apura??o ?nica de b?nus direto.
- Desconto administrado por produto; registrar pre?o integral, desconto e valor pago. Rendimento, teto, b?nus e qualifica??o usam o valor integral.
- B?nus direto: 10% do valor integral de cada aquisi??o do indicado, inclusive recompras com saldo.
- Unilevel: seis n?veis, respectivamente 10%, 8%, 6%, 4%, 2% e 1%, sobre o dividendo efetivamente contabilizado por aquisi??o. Cr?dito di?rio em Equipe.
- Para ambos os b?nus, o recebedor deve ter, no momento do evento, um pacote ativo individual de valor integral igual ou maior que o gerador. N?o somar menores. Sem qualifica??o, perder comiss?o sem recupera??o.
- Ganho de rede consome tetos ativos do menor pacote para o maior, ap?s qualifica??o. Excedente sem capacidade ? perdido. Ao atingir o teto, o pacote encerra e deixa de qualificar.
- Saques de Dividendos e Equipe: m?nimo bruto R$ 25, das 12h ?s 18h de Bras?lia, Pix em at? 36 horas ap?s o pedido. Taxas de 7% e 5%, respectivamente. Reserva do bruto na solicita??o. Compra n?o permite saque.
- Chave Pix exclusivamente CPF, cadastrado no primeiro saque. Altera??o posterior por ticket. Equipe permite solicita??es ilimitadas com saldo; Dividendos sem limite espec?fico definido.
- C?digos concedem valor fixo em Compra, uma vez por conta/c?digo, com validade, libera??o e limite global de pessoas, inclusive sob concorr?ncia.
- Indicadores e ?rvore abrangem toda a profundidade. Pagamento unilevel limitado a seis n?veis. Ativo significa ao menos um pacote abaixo do teto. Exibir nomes e telefones conforme escopo e permiss?es a definir.
- Painel: tr?s carteiras, bloqueados/liberados, cadastros/ativos, compras de hoje/ontem, aquisi??es, tetos, pr?ximas libera??es e atalhos.
- Admin: usu?rios, redefini??o de senha, vis?o de conta, produtos/promo??es, carteiras, tetos, compras, dep?sitos, saques, rede, c?digos e tickets; auditoria com respons?vel e data.

## Arquitetura proposta ? ainda n?o aprovada
- Aplica??o Next.js/TypeScript para participante e administra??o; API com regras executadas no servidor.
- PostgreSQL para usu?rios, rede, transa??es e registros financeiros; worker separado para vencimentos, libera??es e concilia??o Pix.
- Adaptador Pix desacoplado do provedor. Simulador local claramente identificado at? escolher e habilitar o provedor real.
- Hor?rios persistidos em UTC; janelas e dias operacionais calculados em America/Sao_Paulo.
- Livro de lan?amentos imut?vel com partidas balanceadas; ajustes por lan?amentos compensat?rios, sem editar o hist?rico.
- Valores monet?rios sem ponto flutuante; precis?o e arredondamento final dependem da decis?o D06.
- Transa??es de banco, bloqueio de registros e chaves ?nicas de idempot?ncia impedem duplica??o e gastos simult?neos.
- Senhas com hash, controle de pap?is, sess?es protegidas e trilha administrativa. Opera??es da vis?o de conta devem identificar o administrador real.

## Modelo de dados proposto
| Entidade | Responsabilidade |
|---|---|
| users / referral_links | Cadastro, v?nculo de indica??o e hierarquia sem ciclos |
| products / product_versions / promotions | Cat?logo, condi??es e descontos versionados |
| purchases / package_instances | Compra e c?pia das condi??es vigentes na aquisi??o |
| ledger_transactions / ledger_entries | Movimenta??es, origem, reservas e rastreabilidade |
| package_cap_allocations | Consumo bruto do teto por evento e aquisi??o |
| dividend_accruals / release_cycles | Compet?ncias de 24h, bloqueios e libera??es |
| commission_events / commission_allocations | Qualifica??o, n?vel, valores pagos e perdas com motivo |
| pix_charges / provider_events | Cobran?as, confirma??es e concilia??o |
| withdrawals / payout_attempts | Reserva, taxa, l?quido, tentativas e resultado |
| promo_codes / promo_redemptions | Limites, validade e unicidade por conta |
| support_tickets / audit_events | Atendimento e hist?rico administrativo |

## Fluxos cr?ticos
1. Compra: confirmar Pix ou debitar carteira atomicamente; registrar aquisi??o e condi??es; ativar uma ?nica vez; apurar b?nus direto e registrar consumo dos tetos.
2. Compet?ncia di?ria: localizar vencimentos; apurar dividendo limitado; registrar bloqueio e teto; apurar at? seis comiss?es sobre o valor efetivo; encerrar os pacotes esgotados. Ordem entre eventos depende de D05.
3. Libera??o: ao fechar ciclo individual, mover o valor bloqueado para dispon?vel, mesmo se o pacote j? encerrou. Retentativas n?o repetem cr?dito.
4. Saque: verificar janela, m?nimo e saldo; calcular bruto/taxa/l?quido; reservar atomicamente; acompanhar pagamento. Rejei??o e estorno dependem de D08.
5. C?digo: validar condi??es e limite, reservar uso e creditar Compra na mesma transa??o.

## Etapas de execu??o propostas
| Etapa | Entreg?vel | Depend?ncia |
|---|---|---|
| 1 | Decis?es funcionais, escopo e mapa de telas | Aprovar decis?es pendentes |
| 2 | Cadastro, autentica??o, rede e cat?logo | Regras de indica??o e recupera??o |
| 3 | Livro financeiro, carteiras e motor de tetos | Precis?o, ordem de eventos e condi??es hist?ricas |
| 4 | Dividendos, ciclos, b?nus e unilevel | Motor financeiro |
| 5 | Dep?sitos, compras Pix e saques | Provedor e tratamento de falhas |
| 6 | Dashboard, c?digos, suporte e administra??o | APIs dos m?dulos anteriores |
| 7 | Homologa??o, concilia??o e prepara??o da opera??o | Crit?rios de aceite e decis?es conclu?das |

## Crit?rios de aceite extra?dos da p?gina 7
- Webhook Pix repetido n?o duplica dep?sitos, pacotes ou comiss?es.
- Mesmo saldo n?o pode ser gasto simultaneamente; bloqueados n?o permitem compra ou saque.
- Qualifica??o insuficiente impede ambos os b?nus; nenhum pacote ultrapassa 200%.
- Excesso pr?prio ? perdido e excesso de rede percorre os tetos eleg?veis.
- ?ltimo dividendo aguarda o ciclo, inclusive ap?s encerramento.
- C?digo respeita validade, limite e unicidade por conta sob concorr?ncia.
- Indicadores incluem toda a rede e compras com saldo.
- Admin distingue formas de pagamento e conserva hist?rico de altera??es.

Esses crit?rios exigem futura verifica??o de integra??o e concorr?ncia. Nenhum teste de aplica??o foi realizado nesta etapa.

## Depend?ncias de neg?cio
A p?gina 8 informa que a origem da receita para sustentar rendimentos e comiss?es e a viabilidade da opera??o ainda n?o foram detalhadas. Registrar a valida??o do respons?vel pelo neg?cio antes de preparar a opera??o financeira real. Prazo e custo s? podem ser estimados ap?s definir escopo e integra??es.
