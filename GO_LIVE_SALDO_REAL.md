# Virada para saldo real (BSPay)

Estado em 14/12/2026: produção (`https://f-word.top`) está em **cobrança real com
saldo simulado** — `runtime_mode='supabase_consolidated_sandbox'` no banco e
`F1W_PIX_IN_SANDBOX=true` na Vercel. O Pix gerado é real (BSPay), o crédito é
simulado. `payoutsEnabled=false`: nenhum saque sai automaticamente.

## Antes de virar

1. **Decidir o que fazer com os saldos simulados.** Ao marcar o banco como
   `supabase_live`, todo saldo existente passa a ser saldo real e sacável. Se a
   base de produção já tem contas com créditos de homologação, zere ou exporte
   esses saldos antes — a virada não os distingue.
2. **Conferir a conta BSPay** (`GET /v2/account/balance` e `/v2/account/fees`):
   saldo em BRL para saques, taxa por cobrança e por saque.
3. **Saques.** A BSPay exige IP cadastrado para `cashout` (`403 UNAUTHORIZED_IP`)
   e a Vercel (plano Hobby) não tem IP de saída fixo. Para saque automático é
   preciso Vercel Pro + Static IPs (cadastrar os IPs no painel da BSPay) ou um
   host com IP fixo. Sem isso, mantenha `F1W_AUTOMATIC_PAYOUTS=false` e o fluxo
   manual: aprovar, pagar pelo painel da BSPay, marcar como pago.

## Passos da virada

No SQL Editor do projeto `fbcjtwkeliqisppmusof` (dono do banco):

```sql
-- 1) marca o banco como produção
UPDATE f1w.settings SET value='"supabase_live"' WHERE key='runtime_mode';
-- 2) confira
SELECT key, value FROM f1w.settings WHERE key='runtime_mode';
```

Na Vercel (Production), com a CLI (`npx vercel env ...`):

```bash
npx vercel env rm F1W_PIX_IN_SANDBOX production --confirm-name F1W_PIX_IN_SANDBOX
# opcional, somente depois de resolver o IP do saque:
# printf 'true' | npx vercel env add F1W_AUTOMATIC_PAYOUTS production --sensitive --yes
```

> O marcador `supabase_live` + `sandbox=false` é obrigatório dos dois lados:
> `lib/supabase-app.js` recusa iniciar se o banco e o ambiente discordarem.
> A troca do marcador exige um redeploy para o runtime reler o estado.

Depois do deploy:

```bash
curl.exe -s https://f-word.top/api/health
# esperado: {"ok":true,"backend":"supabase","sandbox":false,"pixConfigured":true,"pixProvider":"bspay",...}
```

## Verificação mínima com dinheiro real

1. Gerar uma cobrança de depósito pelo painel e pagar o QR (valor mínimo R$ 10).
2. Confirmar `cashin.confirmed` chegando pelo webhook (log `[pix]`), saldo em
   Carteira Compra e extrato.
3. Solicitar um saque pequeno, aprovar, pagar pelo painel da BSPay e marcar como
   pago; conferir `cashout.confirmed` no webhook e a reserva zerada.
4. Conferir se sobrou alguma cobrança pendente antiga em Admin > Financeiro e
   aprovar manualmente só as que foram pagas (`admin_confirm_charge`).

## Pendências que exigem o painel (não dá para fazer por código)

- **BSPay**: credencial `gustarick_...` está sem IP liberado para saque. Para
  automatizar: painel BSPay > Credenciais > IPs autorizados.
- **Migrations opcionais** (nada bloqueia sem elas): `014_cycles_freeze.sql`
  (pausas/compensações passam de `settings` para tabelas dedicadas) e
  `015_bspay_gateway.sql` (rótulo `provider='bspay'` nas operações Pix).
- **TWOPP_*** segue cadastrado na Vercel como caminho de volta; remover depois de
  um pagamento real confirmado (segredos não podem ser lidos de volta).
