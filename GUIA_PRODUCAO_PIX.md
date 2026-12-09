# Guia de ativação do Pix real e entrada em produção

Data: 04/12/2026 · atualizado em 09/12/2026 (domínio `f-word.top`)
Escopo: o que **você** precisa fazer manualmente para o sistema receber e pagar Pix de
verdade em `https://f-word.top`, na ordem correta, sem quebrar o que já funciona.

> Troca de domínio (09/12/2026): a origem passou de `f1word.online` para `f-word.top`;
> `PUBLIC_BASE_URL` de produção já foi atualizada e a produção foi republicada. As
> referências de domínio neste guia já estão no domínio novo. A URL de callback do Pix
> é montada a partir de `PUBLIC_BASE_URL` a cada cobrança/saque, então não há webhook
> para reconfigurar na 2PP.

Este guia separa três coisas que costumam ser confundidas:

- **Já pronto e verificado** (seção 1) — não mexa.
- **Trabalho de código** (seção 2) — não é passo manual; precisa ser implementado e
  publicado antes da virada, senão o Pix real não liga ou liga pela metade.
- **Passos manuais seus** (seções 3 a 8) — contas, painéis, credenciais, contratos,
  decisões de negócio e a ordem exata da janela de virada.

---

## 1. Estado verificado hoje

| Item | Evidência (04/12/2026) |
| --- | --- |
| Site no ar | `https://f-word.top` responde HTTP 200 com o app (verificado em 09/12/2026) |
| Backend | `GET /api/health` → `{"ok":true,"backend":"supabase","sandbox":true,"pixConfigured":true,"payoutsEnabled":false}` (09/12/2026) |
| DNS/Vercel | `f-word.top` e `www.f-word.top` verificados (`configured-correctly`) no projeto `f1world`; apex por `A` e `www` por `CNAME` |
| Deploy | projeto `f1world`, republicado em 09/12/2026 com `PUBLIC_BASE_URL=https://f-word.top` |
| Variáveis na Vercel (Production) | `F1W_BACKEND`, `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `F1W_SESSION_KEY`, `F1W_DATABASE_URL`, `F1W_DATABASE_CA`, `CRON_SECRET`, `PUBLIC_BASE_URL`, `LIVE_PIX_ENABLED`, `F1W_PIX_IN_SANDBOX`, `TWOPP_BASE_URL`, `TWOPP_API_KEY`, `TWOPP_API_SECRET`, `TWOPP_WEBHOOK_SECRET`, `F1W_AUTOMATIC_PAYOUTS`, `F1W_PAYOUT_FEE_BPS`, `F1W_PAYOUT_FEE_FIXED_CENTS` |
| Banco | projeto Supabase `fbcjtwkeliqisppmusof` ativo (endpoint Auth respondendo) |
| Migrações no repositório | 001, 002, 004, 006 homologadas; 008 corrigida (tarifa do provedor); 009 = marcador de produção |
| Modo do banco | ainda `sandbox: true` (homologação consolidada) |

Ou seja: **a aplicação está publicada e funcionando em modo homologação**. O que falta é
tudo o que envolve dinheiro real.

---

## 2. Bloqueios de código — situação em 04/12/2026

Os itens 2.1 a 2.4 foram implementados, testados (`npm test`: 70/70) e estão no código
local. **Ainda não foram publicados** na Vercel (falta commit + deploy).

**2.1. Hospedagem recusava Pix real — RESOLVIDO.**
`app/lib/runtime.js` não proíbe mais `LIVE_PIX_ENABLED` em ambiente hospedado. As
condições passaram a ser: Supabase, origem HTTPS, banco sem `F1W_DATABASE_LOCAL` e, em
modo real, `F1W_DATABASE_CA` presente para verificar o TLS. Credenciais incompletas da 2PP
continuam impedindo o start com mensagem explícita.

**2.2. Saque nunca era enviado — RESOLVIDO (automático).**
`F1W_AUTOMATIC_PAYOUTS=true` liga `allowAutomaticPayouts`, que percorre
`runtime.js → supabase-app.js → server.js`. Em modo real o saque é reivindicado, enviado
à 2PP na mesma requisição e o estado fica persistido antes da resposta; timeout vira
`unknown` sem reenvio automático.

**2.3. Tarifa do provedor — RESOLVIDO com estimativa configurável.**
`server.js` envia `payoutAmountCents(netCents, F1W_PAYOUT_FEE_BPS, F1W_PAYOUT_FEE_FIXED_CENTS)`,
ou seja, o valor é ampliado para que a tarifa descontada pela 2PP não reduza o líquido
prometido. Com os valores em `0` (estado atual) o envio é o próprio líquido e o
participante recebe o líquido menos a tarifa real. A migração **010** passa a aceitar
`netAmount` menor que o prometido (em vez de travar em `Valor Pix divergente`), grava a
tarifa real em `withdrawals.gateway_fee` e registra o evento
`payout_net_shortfall` na auditoria quando houver diferença.
Pendente: **obter a tabela de tarifas oficial da 2PP** e trocar os `0` pelos valores reais
(ver seção 6).

**2.4. Sem agendamento — pendente de decisão sua.**
`app/vercel.json` continua sem `crons` porque o plano Hobby não aceita frequência maior
que 1x/dia. Duas saídas: Vercel Pro + `crons` no `vercel.json`, ou agendador externo
batendo em `POST /api/cron` (recomendado, gratuito, seção 6).

**2.5. Sem conciliação de webhook perdido — continua pendente.**
Se o callback não chegar, a operação fica `unknown` e ninguém é avisado. Não existe
consulta de transação. A 2PP não documenta endpoint de consulta — peça a eles (seção 3).

Com 2.1–2.3 resolvidos, o Pix real pode ser ligado assim que o banco estiver marcado
como `supabase_live` e as credenciais estiverem completas. O item 2.5 é risco operacional,
não impedimento técnico.

---

## 3. Fase 1 — Contrato e credenciais da 2PP (você)

Faça isto primeiro: é o que tem prazo externo e define todo o resto.

1. **Conta na 2PP.** Abra/regularize a conta da empresa (CNPJ) ou do titular (CPF) que vai
   receber os depósitos. Conclua o KYC. A conta precisa de **saldo pré-financiado** para
   pagar saques: cada Pix de saída sai do saldo da conta, não do saldo do participante.
2. **Peça por escrito ao suporte da 2PP** (guarde a resposta no repositório):
   - a **URL base da API da sua conta** (no exemplo deles é `https://webhookxxx.2pp.online`
     — o endereço real muda por conta);
   - **API key** e **API secret** de produção;
   - o **segredo do webhook** e a **especificação exata da assinatura**: cabeçalhos
     `X-Signature` (formato `sha256=<hex>`) e `X-Timestamp` (epoch em segundos), com
     HMAC-SHA256 sobre `timestamp + "." + corpo bruto`. É isso que o app verifica em
     `app/lib/pix-provider.js:43`. Se a 2PP usar outro esquema, o código precisa ser
     ajustado **antes** de ligar;
   - se eles **aceitam URL de callback com caminho e token** (o app usa
     `/api/webhooks/pix/payment/<id>/<token-de-64-hex>`);
   - se eles **reenviam webhook** em caso de falha e quantas vezes;
   - **endpoint de consulta de transação** (conciliação). Se não existir, peça um
     relatório/extrato consultável;
   - **tarifas**: quanto é cobrado no depósito (`systemFee`/`gatewayFee`) e no saque, e
     se a tarifa sai do valor enviado ou é somada;
   - **limites**: valor mínimo/máximo por cobrança e por saque, limite por CPF/e-mail,
     regras que derrubam pagamentos (alguns CPFs são recusados pelos adquirentes);
   - **prazo/roteamento do Pix de saída** (D+0? horário comercial?) e canal de
     emergência (plantão) para transação presa.
3. **Teste de credencial sem movimentar dinheiro** (pode rodar na sua máquina):
   ```bash
   curl -s -o /dev/null -w "%{http_code}\n" \
     -H "X-API-Key: SEU_KEY" -H "X-API-Secret: SEU_SECRET" \
     https://SEU_HOST.2pp.online/api/v1/currencies/crypto
   ```
   200 = URL e credenciais corretas. 401 = chave errada. 403 = conta sem permissão.
4. **Teste da rota de saque sem mover dinheiro**: envie um payout com `amount: "0.00"`.
   O esperado é 400 (`Amount must be greater than zero`). Isso prova rota e credencial sem
   transferir nada. **Nunca** teste saque com chave Pix real de valor cheio.

---

## 4. Fase 2 — Decisões de negócio e jurídicas (você)

Estas decisões mudam o código; sem elas a implementação trava.

1. **Modelo de saque — decidido: automático no pedido.** O envio acontece na mesma
   requisição do participante, com reivindicação persistida e resultado gravado antes da
   resposta. Não existe aprovação manual em modo real (`admin_withdrawal` é recusado fora
   do sandbox), portanto a conferência de CPF/titularidade e a conciliação passam a ser
   responsabilidade da rotina da seção 8.
2. **Tarifa do provedor**: quem paga o `gatewayFee` do saque? Opções: descontar do
   participante (mudando o líquido prometido), absorver no resultado da empresa, ou
   repassar como tarifa explícita. Hoje a regra consolidada opera com **taxa zero** para o
   participante — se a 2PP cobrar, alguém paga essa conta. Precisa de número.
3. **Limites de depósito** por operação e por conta/dia; o que fazer com depósito acima do
   limite.
4. **Política de estorno/devolução**: Pix pago em duplicidade, pagamento após expiração,
   conta encerrada.
5. **Validação jurídica do modelo.** O sistema promete retorno de até 200% por aquisição e
   comissões em dez níveis. A auditoria do próprio projeto (`AUDITORIA_LANCAMENTO_2026-12-03.md`,
   item 6) registra que isso exige análise jurídica e financeira independente antes de
   dinheiro real. Isso não é burocracia: no Brasil, estrutura com retorno prometido +
   recrutamento remunerado em cadeia é o desenho típico de pirâmide/oferta irregular de
   investimento coletivo. Leve o modelo, o contrato e a projeção de caixa a um advogado
   **antes** do primeiro depósito. Se o parecer pedir mudança (ex.: retorno atrelado a
   receita real, sem multinível), o código muda.
6. **LGPD**: política de privacidade publicada, base legal para CPF, prazo de retenção,
   quem acessa CPF no admin (hoje o painel expõe), canal do titular e encarregado (DPO).
7. **Capacidade de pagar**: projeção de caixa mostrando de onde sai o dinheiro dos 200% e
   das comissões. Se a origem for novas entradas, o modelo é insustentável — e é isso que
   um juiz vai perguntar.

---

## 5. Fase 3 — Supabase (você, no painel)

Acesse `https://supabase.com/dashboard/project/fbcjtwkeliqisppmusof` com a conta dona do
projeto (o CLI configurado nesta máquina pertence a outra organização, que só tem os dois
projetos do ALTREON — por isso os passos abaixo são manuais).

**5.1. Confirme o estado do banco** (SQL Editor, rode os quatro):
```sql
select version, description from f1w.schema_migrations order by version;
select key, value from f1w.settings where key in ('runtime_mode','ruleset');
select (select count(*) from f1w.users) users,
       (select count(*) from f1w.charges) charges,
       (select count(*) from f1w.withdrawals) withdrawals,
       (select count(*) from f1w.ledger) ledger;
select rolname, rolcanlogin from pg_roles where rolname = 'f1w_app';
```
Esperado hoje: versões `1, 2, 4, 6`, `runtime_mode = "supabase_consolidated_sandbox"`,
`f1w_app` com `rolcanlogin = true` (o app já conecta em produção, então o LOGIN está ok).
Depois entram, nesta ordem, `008` (tarifa do provedor), `010` (aceita líquido menor e
grava a tarifa), `011` (grant do CPF no cadastro) e por último `009`.

**Cadastro por CPF.** A conta Auth é criada com o e-mail interno `<cpf>@f1world.online`.
Sem a `011` o cadastro falha com `permission denied for table users`. Além disso, em
Authentication → Sign In / Providers → Email, desligue **Confirm email**: o e-mail interno
não recebe mensagem, então sem esse ajuste ninguém consegue entrar em conta nova.

**5.2. A regra que decide tudo.** A migração **009** (marcador de produção) **recusa
rodar se existir qualquer linha em `users`, `charges`, `withdrawals` ou `ledger`.** Se os
três contadores acima não forem zero, você tem duas saídas:
- **(recomendada)** criar um projeto Supabase novo e limpo para produção e rodar a
  sequência completa 001→002→004→006→008→009 nele — exige recriar `f1w_app`, a senha, a
  URI e atualizar as variáveis na Vercel;
- limpar os dados de teste na ordem de FK (notificações → comissões → eventos Pix →
  operações Pix → ledger → créditos → pacotes → carteiras → perfis → usuários), o que é
  arriscado e não deixa o banco "novo".

Decida isso **antes** de qualquer cadastro real: depois de 009, o banco só aceita modo
real.

**5.3. Backup antes de mexer.** Confirme que o plano tem backup (free tier não tem
restauração pontual). Para operar dinheiro de terceiros, use o plano **Pro**. Faça um
dump manual antes de rodar 008/009.

**5.4. Auth → URL Configuration** (`Authentication → URL Configuration`):
- Site URL: `https://f-word.top`
- Redirect URLs: `https://f-word.top` e `https://f-word.top/*`
- Confirmar e-mail **habilitado** (o app cria o perfil só depois da confirmação)
- Senha mínima 10 caracteres

**5.5. SMTP próprio** (`Authentication → Emails → SMTP Settings`). O serviço de e-mail
padrão do Supabase é só para teste (limite baixíssimo e, no free, não deixa editar os
templates). Contrate Resend / SendGrid / Amazon SES / Postmark com domínio verificado
(SPF, DKIM e DMARC em `f-word.top`) e configure host, porta, usuário e senha. Depois,
ajuste os **dois templates** para os links que o app entende:

```
confirmação: {{ .SiteURL }}/?confirm={{ .TokenHash }}
recuperação: {{ .SiteURL }}/?reset={{ .TokenHash }}
```
sem isso, confirmação de cadastro e recuperação de senha caem em tela errada.

**5.6. Segurança de acesso**: 2FA na conta Supabase, nenhuma chave `service_role` no app
(já está correto), e restringir quem do time entra no painel.

---

## 6. Fase 4 — 2PP na Vercel

**Já configurado em Production (04/12/2026):**

| Variável | Estado |
| --- | --- |
| `TWOPP_BASE_URL` | `https://2pp.online` (validado: a API responde nessa origem) |
| `TWOPP_API_KEY` / `TWOPP_API_SECRET` | gravadas (chave inválida devolve 401; a sua é aceita) |
| `TWOPP_WEBHOOK_SECRET` | gravada com o segredo `whsec_…` que você passou |
| `F1W_AUTOMATIC_PAYOUTS` | `true` (saque automático) |
| `F1W_PAYOUT_FEE_BPS` | `0` — **troque pela tarifa real da 2PP** |
| `F1W_PAYOUT_FEE_FIXED_CENTS` | `0` — parcela fixa, se existir |
| `LIVE_PIX_ENABLED` | **ausente de propósito** (só depois da 009) |

Nada disso é lido de volta pelo CLI: se precisar trocar, use
`npx vercel env rm NOME production --confirm-name NOME` e regrave.

**Tarifa do saque.** Com `0`/`0`, o valor enviado é exatamente o líquido prometido e o
participante recebe o líquido **menos** a tarifa da 2PP (a diferença fica registrada em
`gateway_fee` + auditoria `payout_net_shortfall`). Para o participante receber o valor
cheio, pegue a tarifa real na 2PP e regrave:
`F1W_PAYOUT_FEE_BPS=150` (1,5%) e `F1W_PAYOUT_FEE_FIXED_CENTS=0`. A fórmula aplicada é
`sent = ceil(net / (1 - bps/10000)) + fixo`.

**Agendamento** (item 2.4): crie um cron externo (cron-job.org, GitHub Actions, UptimeRobot
pago) chamando a cada 5 minutos:

```
POST https://f-word.top/api/cron
Authorization: Bearer <valor do CRON_SECRET>
```

Resposta esperada: `{"ok":true}`. Sem esse agendamento, dividendos e liberações atrasam.

---

## 7. Fase 5 — Janela de virada (ordem exata, ~15 min)

Pré-requisitos: código da seção 2 publicado **com `LIVE_PIX_ENABLED` ainda ausente**,
variáveis da seção 6 já gravadas, backup feito, ninguém usando o sistema.

1. **Publicar o código corrigido** (push em `main` ou `npx vercel --prod`). Confirme que
   `https://f-word.top/api/health` continua `"sandbox": true`.
2. **Rodar `supabase/008_pix_live.sql`** no SQL Editor (inteiro, uma transação). Depois
   `select version from f1w.schema_migrations;` deve mostrar `8`.
3. **Rodar `supabase/010_payout_fee.sql`** (aceita líquido menor, grava a tarifa real).
   Deve mostrar versão `10`.
4. Avisar: a partir do passo 5 o app fica indisponível até o passo 6.
5. **Rodar `supabase/009_pix_live_activation.sql`**. Ele grava
   `runtime_mode = "supabase_live"` e é **de mão única** — não existe script de volta.
   A partir daqui o banco recusa iniciar em homologação (`supabase-app.js:25`).
6. **Adicionar `LIVE_PIX_ENABLED=true`** na Vercel e **redeployar** (variável nova só vale
   em build novo).
7. Conferir:
   ```bash
   curl -s https://f-word.top/api/health
   ```
   Esperado: `"sandbox":false,"pixConfigured":true,"payoutsEnabled":true`. Se vier 503,
   leia o log do deploy: é configuração incompleta (a mensagem diz qual variável falta).
8. **Prova de webhook**: `POST https://f-word.top/api/webhooks/pix/payment/x/<64-hex>`
   sem assinatura deve responder **401** de imediato. Se responder 404, `pixConfigured`
   está falso; se responder 500, o corpo bruto não chegou.
9. **Primeiro administrador**: cadastre-se pelo app, confirme o e-mail, e no SQL Editor:
   ```sql
   select id, name, email, role from f1w.users order by created_at desc;
   select f1w.provision_admin('COLE_O_UUID'::uuid, 'Provisionamento autorizado pelo responsável');
   ```
10. **Habilitar os produtos** no painel admin e revisar preços/descontos **antes** de
    divulgar o site. Os pacotes vêm indisponíveis de fábrica.
11. **Primeiro Pix real pequeno** (R$ 1,00 ou o mínimo do provedor), com seu próprio CPF:
    depósito → pagar o QR → confirmar que o webhook creditou **uma única vez** em Compra e
    que não houve duplicidade ao reenviar. Depois peça devolução do valor à 2PP.
12. **Primeira compra real** com valor mínimo e confira: pacote ativo, rendimento do dia
    seguinte, comissões dos níveis elegíveis, extrato e teto.
13. **Primeiro saque real**: valor mínimo para o seu próprio CPF. Confira o `gatewayFee`
    devolvido pela 2PP, o `netAmount` recebido, a reserva zerada e o evento de auditoria.
    Use esse número para corrigir `F1W_PAYOUT_FEE_BPS`.

---

## 8. Fase 6 — Operação com dinheiro real (rotina)

Sem isso, o risco não é técnico, é contábil.

- **Conciliação diária**: comparar, transação por transação, o extrato da 2PP com
  `f1w.charges`, `f1w.withdrawals` e `f1w.pix_operations`. Toda operação `unknown` precisa
  ser resolvida no mesmo dia — dinheiro sumido em silêncio é o pior cenário.
- **Saldo pré-financiado** na 2PP: se zerar, os saques falham e o participante fica com
  reserva travada. Monitorar com alerta.
- **Fila de saques**: janela atual é segunda a sexta, 10h–17h (Brasília), mínimo R$ 10,
  espera de 6 dias entre pedidos, taxa zero. O prazo de pagamento não está definido em
  lugar nenhum — defina e publique (o antigo era 36h).
- **Backup** diário do banco (Pro) e teste de restauração trimestral.
- **Monitoramento**: `/api/health` a cada minuto, alarme para 503; log de erro de deploy.
- **Suporte a CPF**: alteração de CPF passa por ticket + ação administrativa auditada —
  defina quem aprova.
- **Limites de abuso**: hoje não há rate limit por conta/IP nas rotas públicas (bloqueio
  médio da auditoria). Se abrir cadastro ao público, isso vira problema nas primeiras
  horas.

---

## 9. Checklist final de aceite

| # | Verificação | Esperado |
| --- | --- | --- |
| 1 | `GET /api/health` | `ok:true, backend:"supabase", sandbox:false, pixConfigured:true` |
| 2 | Webhook sem assinatura | HTTP 401 |
| 3 | Webhook com assinatura correta | 200 e crédito único |
| 4 | Cobrança repetida (replay) | sem crédito duplicado |
| 5 | Depósito R$ 1 pago | saldo em Compra, extrato coerente |
| 6 | Compra com Pix | pacote ativo + comissões dos níveis elegíveis |
| 7 | Rodada de rendimento | crédito após 24h, liberação após 5 dias |
| 8 | Saque | reserva, envio/baixa, tarifa registrada, líquido igual ao prometido |
| 9 | Cron | `/api/cron` respondendo `{"ok":true}` a cada 5 min |
| 10 | E-mail | confirmação e recuperação chegando em caixa de entrada real |
| 11 | Backup | restauração ensaiada em projeto separado |
| 12 | Jurídico | parecer escrito sobre o modelo antes do 1º depósito |

---

## 10. Resumo do que depende de quem

| Dependência | Responsável | Bloqueia |
| --- | --- | --- |
| Credenciais e contrato 2PP, tarifas, assinatura, conciliação | você | tudo |
| Decisão saque manual/automático e quem paga a tarifa | você | itens 2.2 e 2.3 |
| Parecer jurídico e política LGPD | você + advogado | dinheiro real |
| Projeto Supabase limpo (ou limpeza), plano Pro, SMTP, Auth URLs | você | 009 |
| Correções de código (2.1–2.3) | implementação (feito, falta publicar) | virada |
| Agendamento (`/api/cron`) | você (cron externo) ou Vercel Pro | rendimentos |
| Janela de virada e testes reais pequenos | você + implementação | produção |
