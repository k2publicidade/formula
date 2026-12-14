# Ciclos de 144 h, saques e congelamento

Documento operacional das regras entregues no painel administrativo. Substitui,
para estes pontos, o ciclo de cinco dias descrito no planejamento inicial
(`PROJETO.md`) e o comportamento provisório de liberação imediata do catálogo
consolidado.

## 1. Liberação dos rendimentos

- Cada pacote conta o próprio ciclo a partir da **compra confirmada** (`packages.activated_at`).
- A cada **24 h de ciclo ativo** o rendimento vai para a **Carteira Rendimentos como saldo bloqueado**.
- A cada **144 h de ciclo ativo** (seis créditos completos) o acumulado daquele pacote é liberado
  para uso, **incluindo o crédito do sexto dia**. Sem pausa: compra dia 13 às 12h libera dia 19 às 12h.
- O servidor valida saldo **disponível** e a janela de saque; o saldo bloqueado nunca permite compra
  ou saque. O painel do participante mostra, por pacote, o bloqueado, o teto consumido, o próximo
  crédito e a próxima liberação.

Como é gravado: `packages.next_accrual_at` e `accruals.release_at` guardam o instante de **ciclo ativo**
(ativação + 24 h × n). O horário real é calculado somando as pausas que se sobrepõem ao período
(`lib/engine.js` e `lib/engine-postgres.js`, função `wallForActive`). Por isso o reprocessamento é
idempotente: a mesma janela reavaliada produz o mesmo instante e o mesmo `event_key`.

## 2. Saques e comissões

| Situação | Ação no painel | Efeito |
|---|---|---|
| Liberação antes do prazo | **Regularizar liberação antecipada** (aba Ciclos) | Devolve a parcela do saldo disponível ao **bloqueado**, com a data da próxima janela de 144 h do pacote; lançamentos `reblock` no extrato e auditoria `early_release_reblocked` |
| Saque pendente | **Cancelar e devolver** (aba Saques) | Exige marcar "Pix cancelado no provedor". Devolve ao **bloqueado** (prazo não fechou) ou ao **disponível**; se o status do Pix for incerto (`submitting`/`unknown`) o sistema **mantém a reserva** e recusa a devolução |
| Saque já pago | **Compensar parcela** (aba Saques) | Registra **somente a parcela indevida** como saldo a compensar, vinculado ao Pix. Rendimento antecipado é descontado na liberação correta; comissão indevida paga fica em conciliação separada (`Conciliar`) |
| Unilevel | Automático | **Uma comissão por compra confirmada**, sobre o valor pago pelo indicado e com a regra de pacote próprio ativo. Créditos diários e liberações de ciclo **não geram comissão**; comissão antiga pode ser estornada em Rede e comissões > Estornar |

A compensação é aplicada no fechamento do ciclo: a liberação credita o acumulado e, na sequência, debita
a parcela a compensar (`ledger.kind='compensation'`), limitada ao saldo disponível do momento. O restante
segue pendente para a próxima liberação.

## 3. Congelar ciclos

Aba **Ciclos** do painel administrativo:

- Escolher **Todos os usuários** ou **Usuário específico** (com campo de busca por nome, e-mail ou ID).
- Informar **duração em horas** e **motivo** antes de confirmar (revisão em diálogo).
- A pausa congela o relógio do ciclo, os novos créditos e as liberações pendentes. O **saldo já disponível
  continua sujeito às regras normais de saque**.
- Retomada **automática** no fim do prazo ou pelo botão **Retomar ciclos**.
- Pausas sobrepostas contam o tempo em comum **uma única vez** (união dos intervalos).
- Compras feitas durante uma pausa aplicável começam a contar **na retomada**.
- O painel mostra **Ciclo pausado** e a previsão de retomada; cada pausa fica no histórico com autor,
  início, fim previsto, motivo e retomada.

Exemplo: faltavam 2 h para liberar e a pausa durou 24 h → na retomada ainda faltam 2 h.

## 4. Conferência do TI

Checklist e onde cada item é verificado:

1. **Crédito diário bloqueado antes das 144 h** — `test/cycles.test.js` ("ciclo de 144 h"),
   `test/engine.test.js` ("24-hour accrual, blocked wallet..."), `test/cycles-postgres.test.js`.
2. **Liberação no fechamento incluindo o sexto dia** — mesmos testes (624 centavos com Alpine de R$ 40).
3. **Ajustes no extrato e pausas no histórico do admin** — `ledger.kind in (reblock, compensation, withdraw_cancelled, commission_reversal)`
   e auditoria `cycles_frozen`, `cycles_resumed`, `early_release_reblocked`, `withdrawal_cancelled_manual`,
   `compensation_registered`, `compensation_applied`, `commission_reversed`.
4. **Retomada (automática e manual)** — "congelar todos os usuários...", "retomada manual antecipa...",
   "pausas sobrepostas...".
5. **Reprocessamento sem duplicar créditos, comissões ou estornos** — "reprocessar o mesmo período não
   duplica..." (quatro execuções seguidas do agendador com saldo e extrato idênticos).
6. **Saque pendente / pago** — "saque pendente exige cancelamento do Pix..." e "saque já pago: apenas a
   parcela indevida...".

Rodar: `cd app && npm run check && npm test` (86 testes).

## 5. Migration 014 no banco

`supabase/014_cycles_freeze.sql` cria `f1w.cycle_pauses` e `f1w.compensations` (com grants para `f1w_app`,
RLS e trigger que impede ampliar ou apagar pausa).

**O recurso funciona sem a migration.** Quando as tabelas não existem, o motor PostgreSQL guarda as
mesmas linhas em `f1w.settings` (`cycle_pauses` e `compensations`, jsonb) dentro da transação sob o lock
de domínio; o painel mostra "Registro em configuração" e tudo opera igual. Ao aplicar a migration, o
próprio motor passa a usar as tabelas na próxima requisição — sem deploy.

> Ao aplicar a 014 num banco que já tenha pausas/compensações gravadas em `settings`, copie as linhas
> para as tabelas antes de remover as chaves de settings (elas continuam no `settings`, mas deixam de
> ser lidas).

A migração 015 (`015_bspay_gateway.sql`) é só rótulo: libera `provider='bspay'` nas operações Pix. Sem
ela as operações ficam gravadas como `2pp` e o motor aceita os dois valores.
