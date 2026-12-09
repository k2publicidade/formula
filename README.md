# Fórmula 1 World

Aplicativo Node.js do Fórmula 1 World. Inclui interface, API, testes e migrações PostgreSQL.

## Desenvolvimento local

Use Node.js 24. Em `app`, execute `npm ci`, `npm run check` e `npm start`. A execução local usa SQLite em homologação por padrão. Veja o [guia do aplicativo](app/README.md) e as [migrações do Supabase](supabase/GUIA_REGRAS_CONSOLIDADAS.md).

## Hospedagem de homologação

Na Vercel, configure a raiz do projeto como `app` e use Node.js 24. O build gera os módulos estáticos do Three.js a partir do pacote fixado. Proteja a prévia com autenticação da hospedagem.

| Variável | Valor no ambiente de prévia |
| --- | --- |
| `F1W_BACKEND` | `supabase` |
| `PUBLIC_BASE_URL` | Origem HTTPS da própria prévia |
| `SUPABASE_URL` | URL do Supabase de homologação |
| `SUPABASE_PUBLISHABLE_KEY` | Chave publicável do mesmo projeto |
| `F1W_DATABASE_URL` | Conexão TLS do papel PostgreSQL `f1w_app` |
| `F1W_SESSION_KEY` | 32 bytes aleatórios em hexadecimal, guardados como segredo |
| `LIVE_PIX_ENABLED` | `false` |

A API hospedada responde com HTTP 503 até receber a configuração de homologação. Confira se `/api/health` retorna `ok: true`, `backend: "supabase"` e `sandbox: true`. Valide confirmação e recuperação por e-mail, cadastro, compra e bônus com contas de teste. As rotinas do servidor aguardam a validação do processamento e da frequência para receber um agendamento na Vercel.

## Domínio

A origem de produção é `https://f-word.top`, servida pelo projeto Vercel `f1world`, com
`www.f-word.top` redirecionando 308 para o apex. O DNS é externo ao registrador e aponta
para a Vercel (`A` no apex e `CNAME` no `www`), sem trocar os nameservers. `PUBLIC_BASE_URL`
precisa acompanhar o domínio: ela define os hosts aceitos pela API e a URL de callback do
Pix, então toda troca de domínio exige redeploy. As URLs de Auth do Supabase ainda
precisam ser atualizadas no painel do projeto (ver `DEPLOY_VERCEL.md`). As migrações de
Pix real (008 e 009) estão pendentes de homologação.
