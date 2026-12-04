# Deploy na Vercel — domínio f1word.online

Estado em 04/12/2026. Deploy de produção publicado e no ar em `https://f1word.online`
(`/api/health` responde `backend: supabase`, `sandbox: true`). O DNS já aponta para a
Vercel e não usa mais o parking da Hostinger. O roteiro abaixo fica como registro da
configuração; a única parte ainda não aplicada é a virada para Pix real.

## O que já está feito

| Item | Valor |
| --- | --- |
| Projeto Vercel | `f1world` (escopo `k2publicidade2-9832s-projects`) |
| Domínio principal | `f1word.online` |
| `www.f1word.online` | anexado ao projeto, redireciona 308 para o apex |
| `PUBLIC_BASE_URL` (Production) | `https://f1word.online` |
| Pasta vinculada | `app/` (criou `.vercel/`, `.env.local` e `.gitignore`) |

O domínio está registrado na Hostinger e usa os nameservers de parking
`lunar.dns-parking.com` / `solar.dns-parking.com`, com `A @ -> 2.57.91.91`
(página de estacionamento).

## DNS a aplicar no hPanel da Hostinger (concluído)

Domínios → `f1word.online` → DNS / Nameservers (mantidos os nameservers da Hostinger;
não trocar para `ns1/ns2.vercel-dns.com` — o e-mail/SMTP futuro continua no painel).
Os registros abaixo já estão aplicados; o domínio responde pela Vercel.

1. Apagar o registro `A` de `@` com valor `2.57.91.91`.
2. Criar `A` — nome `@` — valor `216.198.79.1`.
3. Criar `A` — nome `@` — valor `64.29.17.1`.
4. Criar `CNAME` — nome `www` — valor `cname.vercel-dns.com`.

Conferir depois:

```bash
npx vercel domains verify f1word.online
npx vercel domains verify www.f1word.online
```

Enquanto não houver deploy de produção, o domínio responde 404 da Vercel mesmo com o
DNS correto.

## Variáveis de ambiente para o runtime Supabase

`PUBLIC_BASE_URL` já está definida. Faltam, no ambiente Production (Project → Settings →
Environment Variables), com `vercel env add <NOME> --environment production`:

| Variável | Observação |
| --- | --- |
| `F1W_BACKEND` | `supabase` (sem isso o runtime cai em SQLite) |
| `SUPABASE_URL` | https da instância de produção |
| `SUPABASE_PUBLISHABLE_KEY` | chave publicável do projeto |
| `F1W_SESSION_KEY` | 64 caracteres hexadecimais |
| `F1W_DATABASE_URL` | connection string do papel `f1w_app` pelo pooler (session, porta 5432) |
| `F1W_DATABASE_CA` | cadeia CA do Supabase em PEM (`\n` escapado); alternativa hospedada ao `_CA_FILE` |
| `F1W_DATABASE_CA_FILE` | opcional; apenas em servidor local, não existe na Vercel |
| `CRON_SECRET` | protege `/api/cron` (o agendamento precisa ser externo: o `vercel.json` não declara `crons`) |
| `LIVE_PIX_ENABLED` | `false`/ausente até liberar o Pix real |
| `TWOPP_BASE_URL` | origem HTTPS da API da conta (`https://2pp.online`) |
| `TWOPP_API_KEY` / `TWOPP_API_SECRET` | credenciais da 2PP (gravadas como Secret) |
| `TWOPP_WEBHOOK_SECRET` | segredo `whsec_…` usado no HMAC do webhook |
| `F1W_AUTOMATIC_PAYOUTS` | `true` habilita o envio automático de saques em modo real |
| `F1W_PAYOUT_FEE_BPS` / `F1W_PAYOUT_FEE_FIXED_CENTS` | estimativa da tarifa da 2PP no saque (0 = sem ampliação) |

Com `LIVE_PIX_ENABLED=true` o runtime também exige `TWOPP_BASE_URL`, `TWOPP_API_KEY`,
`TWOPP_API_SECRET`, `TWOPP_WEBHOOK_SECRET` — e o banco precisa estar marcado como
`supabase_live`, senão a aplicação recusa iniciar. O modo real exige ainda
`F1W_DATABASE_CA` presente (verificação TLS do banco) e aceita `F1W_AUTOMATIC_PAYOUTS=true`
para enviar saques automaticamente.

## Supabase Auth

No painel do Supabase (Authentication → URL Configuration):

- Site URL: `https://f1word.online`
- Redirect URLs: `https://f1word.online` e `https://f1word.online/*`

Sem isso, confirmação de e-mail e recuperação de senha voltam para uma URL errada.

## Publicar

```bash
cd app
npx vercel --prod
```

Antes de publicar, os bloqueios de `AUDITORIA_LANCAMENTO_2026-12-03.md` continuam
valendo: migração 008 quebrada, conciliação de saque tarifado, SMTP e administrador
inicial. Publicar com `LIVE_PIX_ENABLED` ausente mantém tudo em modo simulado.
