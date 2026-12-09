# Deploy na Vercel — domínio f-word.top

Estado em 09/12/2026. Produção no ar em `https://f-word.top` (`/api/health` responde
`backend: supabase`, `sandbox: true`, `pixConfigured: true`). `www.f-word.top`
redireciona com 308 para o apex. A origem saiu de `f1word.online` (o DNS antigo foi
removido e não resolve mais) para `f-word.top`.

## O que está configurado

| Item | Valor |
| --- | --- |
| Projeto Vercel | `f1world` (escopo `k2publicidade2-9832s-projects`) |
| Domínio principal | `f-word.top` |
| `www.f-word.top` | anexado ao projeto, redireciona 308 para o apex |
| `PUBLIC_BASE_URL` (Production) | `https://f-word.top` |
| Repositório | `k2publicidade/formula` (push em `main` publica) |
| Pasta vinculada | `app/` |

Conferido com `npx vercel domains verify`:

| Domínio | Status | Registro atual |
| --- | --- | --- |
| `f-word.top` | `configured-correctly`, verificado para `f1world` | `A` → `216.198.79.1` |
| `www.f-word.top` | `configured-correctly`, verificado para `f1world` | `CNAME` → `1535962db42aca60.vercel-dns-017.com` |

Os nameservers continuam os do registrador (`ns1/ns2.sdparking.com.br`): o DNS é
externo e apenas aponta para a Vercel, como era em `f1word.online`. Não é preciso
trocar para `ns1/ns2.vercel-dns.com`.

## Por que trocar o domínio exige redeploy

`PUBLIC_BASE_URL` é lida no boot do runtime e usada em três pontos:

1. **Lista de hosts aceitos** (`app/server.js`): requisição com `Host` diferente de
   `PUBLIC_BASE_URL` e fora de `*.vercel.app` recebe `403 Host nao permitido.` Foi
   exatamente esse 403 que apareceu em `f-word.top` antes do ajuste.
2. **URL de callback do Pix**: `dispatchCharge` e `dispatchPayout` montam
   `${PUBLIC_BASE_URL}/api/webhooks/pix/{payment|withdraw}/<id>/<token>` a cada
   cobrança/saque. Não existe URL de webhook fixa no banco nem no painel da 2PP:
   trocar a variável troca o destino dos próximos callbacks automaticamente. O banco
   guarda apenas o hash do token de callback (`callback_token_hash`), nunca a URL.
3. **Link de recuperação** no modo SQLite local.
4. **Prévia do link compartilhado** (`app/public/index.html`): `og:url`, `og:image` e
   `twitter:image` são URLs absolutas com o domínio, e a imagem de capa é
   `app/public/og.jpg` (1200×630, gerada a partir de `grid-night.webp`). Se o domínio
   mudar de novo, esses três valores precisam acompanhar.

Ao trocar o domínio: altere a variável e **republique**; só anexar o domínio na Vercel
não basta.

```bash
cd app
npx vercel env add PUBLIC_BASE_URL production --value "https://f-word.top" --force -y
npx vercel redeploy <deploy-de-producao> -e production
```

## Variáveis de ambiente (Production)

| Variável | Estado |
| --- | --- |
| `PUBLIC_BASE_URL` | `https://f-word.top` |
| `F1W_BACKEND` | `supabase` |
| `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | configuradas |
| `F1W_SESSION_KEY` | 64 caracteres hexadecimais |
| `F1W_DATABASE_URL` | papel `f1w_app` pelo pooler (session, porta 5432) |
| `F1W_DATABASE_CA` | cadeia CA do Supabase em PEM |
| `CRON_SECRET` | protege `/api/cron` (agendamento continua externo: `vercel.json` não declara `crons`) |
| `LIVE_PIX_ENABLED` | `true` |
| `F1W_PIX_IN_SANDBOX` | `true` (cobrança real, saldo simulado; saque real bloqueado) |
| `TWOPP_BASE_URL`, `TWOPP_API_KEY`, `TWOPP_API_SECRET`, `TWOPP_WEBHOOK_SECRET` | configuradas |
| `F1W_AUTOMATIC_PAYOUTS` | `true` (só tem efeito com banco marcado `supabase_live`) |
| `F1W_PAYOUT_FEE_BPS`, `F1W_PAYOUT_FEE_FIXED_CENTS` | estimativa da tarifa da 2PP no saque |

Com `LIVE_PIX_ENABLED=true` o runtime exige `TWOPP_BASE_URL`, `TWOPP_API_KEY`,
`TWOPP_API_SECRET`, `TWOPP_WEBHOOK_SECRET`, `PUBLIC_BASE_URL` e `F1W_DATABASE_CA`; sem
eles a aplicação recusa iniciar. `F1W_PIX_IN_SANDBOX=true` mantém `sandbox: true` e
`payoutsEnabled: false`.

## Supabase Auth

No painel do projeto `fbcjtwkeliqisppmusof` (Authentication → URL Configuration):

- Site URL: `https://f-word.top`
- Redirect URLs: `https://f-word.top` e `https://f-word.top/*`

Pendente: a conta Supabase proprietária desse projeto não é a do token disponível
nesta máquina (`altreonaltreon@gmail.com`, que só enxerga os projetos do ALTREON), e a
API responde `403` para o projeto. O ajuste precisa ser feito com login no painel.

O app não depende disso para funcionar: nenhum fluxo usa `redirectTo` — cadastro,
confirmação e recuperação usam `token_hash` server-side, e as contas têm e-mail
interno `<cpf>@f1world.online`, que não recebe mensagem. O sufixo do e-mail interno
**não deve** ser trocado para o domínio novo: ele identifica contas já criadas no
Supabase Auth e a troca bloquearia o login dos usuários existentes.

### Confirmação de e-mail precisa ficar desligada

Em Authentication → Sign In / Providers → Email, a opção **Confirm email** deve estar
**desligada**. Com ela ligada (o padrão do Supabase):

- o cadastro dispara um e-mail de confirmação para `<cpf>@f1world.online`, endereço que
  não existe e nunca será entregue — o usuário fica sem sessão e não consegue entrar;
- o SMTP interno do Supabase aceita poucos e-mails por hora, então depois de poucos
  cadastros toda a plataforma passa a receber `over_email_send_rate_limit` (HTTP 429) e
  o botão "Criar minha conta" para de funcionar para todos.

Com a confirmação desligada o `signup` devolve sessão na hora, o perfil é provisionado
e nenhum e-mail é enviado. O `EMAIL` interno continua servindo só como identificador.

## Publicar

```bash
cd app
npx vercel --prod
```

Antes de ligar saque real, os bloqueios de `AUDITORIA_LANCAMENTO_2026-12-03.md`
continuam valendo: conciliação de saque tarifado, SMTP e administrador inicial.
