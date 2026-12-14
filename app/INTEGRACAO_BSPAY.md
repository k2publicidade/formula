# Integração BSPay (Pix)

Gateway atual do Fórmula 1 World. A 2PP continua suportada no código apenas como
caminho de rollback (variáveis `TWOPP_*`); quando `BSPAY_CLIENT_ID` existe, o
runtime usa a BSPay.

## Configuração

| Variável | Uso |
|---|---|
| `LIVE_PIX_ENABLED=true` | liga o Pix real (já existente) |
| `BSPAY_CLIENT_ID` | credencial de API criada em app.bspay.co |
| `BSPAY_CLIENT_SECRET` | segredo da mesma credencial |
| `BSPAY_BASE_URL` | opcional; padrão `https://api.bspay.co` |
| `PUBLIC_BASE_URL` | origem HTTPS usada no `postback_url` de cada operação |
| `F1W_AUTOMATIC_PAYOUTS=true` | habilita envio automático de saque (ver bloqueio de IP abaixo) |

Sem `BSPAY_CLIENT_ID`/`BSPAY_CLIENT_SECRET` o app volta para as variáveis
`TWOPP_*`. O banco precisa da migration `supabase/015_bspay_gateway.sql` para
gravar `provider='bspay'`; antes dela tudo funciona com o rótulo `2pp`.

## Fluxo

1. **Token**: `POST /v2/oauth/token` com Basic `client_id:client_secret` e
   `grant_type=client_credentials`. Vale 1 hora e fica em cache no processo;
   renova só quando faltam menos de 60 s. Falha de credencial (401) ou excesso
   de tentativas (429) não entra em laço — repetições bloqueiam o IP.
2. **Cobrança**: `POST /v2/transactions/cashin` com
   `{amount, currency:'BRL', external_id, payer:{name, document, email}, postback_url}`.
   `external_id` é o id local da cobrança. A resposta traz
   `data.transaction_id` e `data.payment_info.qrcode` (copia e cola; a interface
   desenha o QR localmente). Validade de 1 hora, igual à expiração da cobrança.
3. **Saque**: `POST /v2/transactions/cashout` com
   `{external_id, amount, currency:'BRL', key, key_type:'cpf', description, postback_url}`.
   Responde `202` com `status: pending`; a liquidação chega por webhook.
   A BSPay cobra a tarifa à parte (saldo da conta), então o valor enviado é o
   líquido prometido (`feeModel: 'added'`).
4. **Webhook**: `POST` na `postback_url` de cada operação
   (`/api/webhooks/pix/payment|withdraw/<id>/<token>`), envelope
   `{event, timestamp, transaction_id, data}`.

## Webhooks

- **Sem HMAC**: a origem é validada pelo IP fixo publicado pela BSPay
  (`185.193.127.186` e `2a0a:3840:1337:127::b9c1:7fba:1337`), lido de
  `x-real-ip`/`x-vercel-forwarded-for`/`x-forwarded-for` (primeiro salto) ou do
  socket. O token de 64 hex na URL também é obrigatório.
- Idempotência por `X-Webhook-Id` (vai para `provider_events`).
- Eventos aplicados: `cashin.confirmed` (credita), `cashin.expired` (cobra falha),
  `cashout.confirmed` (saque pago), `cashout.failed` (saque rejeitado e reserva
  devolvida).
- `cashin.refunded`, `cashout.refunded`, `chargeback.*`, `conversion.*` e
  `transfer.*` respondem `202 {review:true}` e ficam registrados no log para
  conciliação manual — o app não estorna saldo automaticamente.
- Divergência de valor/estado recebe `200 {applied:false, review:true}` para não
  gerar 30 h de retentativas; o log `[pix] evento conflitante` aponta o id local.
- Em produção (`sandbox=false`) eventos com `X-Sandbox: 1` são recusados.

## Limitações operacionais

- **Saque exige IP liberado na BSPay.** A chamada de cashout responde
  `403 UNAUTHORIZED_IP` ("No IP whitelisted for this credential") até o IP do
  servidor ser cadastrado no painel da BSPay. A Vercel **não publica** faixa de
  saída e o plano atual é Hobby: não há IP fixo para cadastrar. Envio automático
  só é possível com (a) Vercel Pro + Static IPs, cadastrando os IPs fixos no
  painel da BSPay, ou (b) um host/proxy com IP fixo. Enquanto isso, o saque roda
  no fluxo manual: admin aprova, paga pelo painel da BSPay com o CPF exibido e
  marca como pago (o painel avisa isso na aba Saques).
- A cobrança (cashin) não exige IP liberado.
- A tarifa informada pela BSPay por cobrança PIX é debitada da conta da loja
  (no teste de R$ 1,00 a resposta trouxe `fee: 0.8`).

## Conferência

- `test/bspay-provider.test.js`: token/cache, payload, erros, IP do webhook, eventos.
- `test/bspay-http.test.js`: cobrança por HTTP, postback por operação, IP e token
  do webhook, duplicidade, expiração, estorno e divergência de valor.
- Credenciais reais conferidas em 14/12/2026: token 200, `GET /v2/account/balance`
  200 e `POST /v2/transactions/cashin` 200 (cobrança de R$ 1,00 não paga).
  `POST /v2/transactions/cashout` respondeu `403 UNAUTHORIZED_IP` (credencial sem IP liberado).
