# Supabase — integração v0.3.0

Para o catálogo e as regras da v0.4.0, siga o [guia das migrações 006 e 007](GUIA_REGRAS_CONSOLIDADAS.md). Este README documenta a estrutura inicial e os detalhes de conexão e Auth.

**Implementado e testado localmente com PostgreSQL embarcado e Auth/2PP simulados. A conexão ao seu projeto ainda depende dos SQL manuais e da configuração segura. Nenhum projeto remoto foi acessado ou alterado nesta entrega.**

| Seleção explícita | Persistência e autenticação | Dinheiro |
|---|---|---|
| `F1W_BACKEND=sqlite` (padrão) | SQLite e autenticação local anteriores | Simulado |
| `F1W_BACKEND=supabase` | PostgreSQL do projeto + Supabase Auth HTTPS + sessões cifradas no PostgreSQL | Simulado; Pix real recusado no startup |

O caminho Supabase não abre SQLite nem importa saldos, senhas, sessões ou usuários locais. Executar SQL não seleciona o backend do programa. Esta entrega integra os fluxos da aplicação em homologação; não autoriza operação financeira real. O arquivo `BASELINE_DESIGN_0.2.1.md` é histórico anterior à integração; este README é o guia atual.

## 1. Informações necessárias

| Informação do projeto/aplicação | Uso | Como fornecer |
|---|---|---|
| Project URL e project ref | Auth e conferência de projeto/host | URL/ref podem ser informados; ref não requer variável separada |
| Publishable key ou anon legada | API Auth no servidor | Preferir arquivo externo; nunca secret/service_role |
| Migrations já instaladas | Escolher sequência SQL | Versões, sem segredos |
| Host, porta, database e usuário | Conexão PostgreSQL | Parâmetros reais do painel, sem inventar host/região |
| Senha exclusiva de `f1w_app` | Autenticação PostgreSQL | Fluxo seguro, nunca chat/repositório |
| Origem da aplicação | E-mails, host e cookie | HTTPS pública aprovada ou localhost de homologação |
| Chave de sessão da aplicação | AES-256-GCM dos tokens persistidos | 32 bytes aleatórios, hex de 64 caracteres, arquivo externo protegido |
| Certificado CA, se necessário | TLS PostgreSQL | Arquivo do projeto; não desligar verificação |

URL e chave pública sozinhas não permitem as transações privadas. Não precisamos de service_role, secret key, JWT signing secret ou senha do owner/postgres na aplicação. O operador usa a própria sessão SQL Editor para instalar e provisionar o papel dedicado. Nenhuma credencial real foi recebida para os testes.

## 2. Quais SQL executar manualmente

No SQL Editor do projeto correto, rode:

```sql
SELECT version(), current_database(), current_user;
SELECT to_regnamespace('f1w');
```

Se `f1w` for NULL, execute os arquivos **inteiros**, nesta ordem:

1. `001_structure.sql`
2. `002_catalog.sql`
3. `003_verify.sql` — verificação da baseline
4. `004_backend.sql` — nova migration da integração
5. `005_verify_backend.sql` — verificação final

Se já existir `f1w`, confira:

```sql
SELECT version, description, installed_at
FROM f1w.schema_migrations ORDER BY version;
```

| Situação | Próximos arquivos |
|---|---|
| Só versão 1 | 002, 003, 004, 005 |
| Versões 1 e 2 | 004 e 005 |
| Versões 1, 2 e 4 | Não reinstalar; rodar 005 e configurar o servidor |
| Estado diferente, schema sem registro, seeds conflitantes | Parar e revisar; não apagar/substituir tabelas |

003 e 005 são verificações, não migrations; a sequência registrada é **1, 2, 4**. 004 funciona sobre a baseline anterior sem editar/reexecutar 001/002. Cada migration tem transação e falha diante de conflitos. Em erro, pare e guarde a mensagem sem dados sensíveis; se a sessão ficar abortada, execute `ROLLBACK;`. Não execute por fragmentos ou use DROP para tentar novamente. Reexecução da instalação é recusada; idempotência de operações financeiras é separada.

Requisitos: PostgreSQL 15+ e Supabase Auth nativo. Nenhum objeto de `public`, `auth` ou `storage` é alterado. Se há dados importantes, o operador deve confirmar backup e ensaiar restauração antes de instalar. Não houve verificação remota de backup/restauração.

Resultado esperado em 005: versões 1/2/4, 19 tabelas com RLS, dois views privados, `f1w_app` inicialmente NOLOGIN e sem privilégios especiais, oito produtos indisponíveis, `runtime_mode = "supabase_sandbox"`. Consultas marcadas ZERO devem retornar nenhuma linha. Não há saldo operacional inicial; audit contém registros dos seeds.

## 3. Habilitar o papel dedicado

004 cria `f1w_app` sem LOGIN e sem senha. Defina uma senha exclusiva por console seguro/gerenciador e habilite LOGIN. Em `psql`, conectado como operador, o comando interativo evita colocar a senha no texto SQL/histórico:

```text
\password f1w_app
```

Depois, como operador no SQL Editor:

```sql
ALTER ROLE f1w_app LOGIN;
```

`\password` é comando do psql, não do SQL Editor. Se não tiver psql, combine com ATLAS o provisionamento por ferramenta segura. Nunca use senha padrão ou envie senha em chat. O app não deve poder definir sua própria senha.

Servidor Node persistente: use conexão direta se sua rede suporta o endereço do projeto, ou session pooler indicado pelo painel para IPv4. No pooler compartilhado, o usuário customizado costuma ser `f1w_app.<project-ref>`; confirme os dados reais. Conexão direta usa `f1w_app`. O driver recusa postgres/service_role/owner e exige o papel dedicado.

Guarde a URI completa, com senha corretamente codificada como componente de URL, em arquivo protegido **fora do projeto**. Remova `sslmode`/`sslrootcert` da URI: o adapter configura TLS com verificação. Se a cadeia não for reconhecida, forneça `F1W_DATABASE_CA_FILE`; não desative a validação. Conexão TCP, certificado e pooler do seu projeto ainda não foram ensaiados.

## 4. Variáveis do servidor

| Variável | Valor |
|---|---|
| `F1W_BACKEND` | `supabase` |
| `SUPABASE_URL` | Origem HTTPS do projeto sem caminho/query/credenciais |
| `SUPABASE_PUBLISHABLE_KEY` | Chave publicável/anon; arquivo abaixo pode substituí-la |
| `SUPABASE_PUBLISHABLE_KEY_FILE` | Caminho externo da chave pública; tem precedência |
| `F1W_DATABASE_URL_FILE` | Caminho externo da URI do papel dedicado |
| `F1W_SESSION_KEY_FILE` | Caminho externo do hex de 64 caracteres aleatórios, sem aspas |
| `F1W_DATABASE_CA_FILE` | Opcional: CA do banco |
| `PUBLIC_BASE_URL` | Origem HTTPS da aplicação; HTTP localhost permitido em homologação |
| `HOST`, `PORT` | Bind; padrões `127.0.0.1` e `3100` |
| `LIVE_PIX_ENABLED` | Ausente/false; true é recusado no modo Supabase |

`F1W_DATABASE_LOCAL=true` permite PostgreSQL sem TLS **somente para localhost** e Auth local HTTP; não usar com Supabase hospedado. Não existe fallback automático para SQLite em falha de conexão. Não há migration automática no startup.

A chave de sessão é gerada localmente por CSPRNG e guardada pelo fluxo seguro de ATLAS; não vem do painel Supabase. Nunca imprimir/versionar. Deve permanecer estável entre reinícios; trocar a chave encerra sessões anteriores na próxima consulta. Tokens Auth são cifrados no PostgreSQL, e o cookie é opaco, HttpOnly, SameSite=Strict e Secure em HTTPS. Apenas o hash do cookie identifica a sessão.

Na pasta `app/`, instale pelo lockfile e inicie após configurar as variáveis:

```powershell
npm.cmd ci --omit=dev
npm.cmd start
```

Para testes, use `npm.cmd ci` sem `--omit=dev`. Não coloque segredos num .env do repositório.

## 5. Configuração do Auth e e-mails

Configure e-mail/senha, confirmação de e-mail, Site URL igual à origem aprovada da aplicação, redirects exatos e SMTP apropriado aos destinatários. As chamadas Auth ficam no servidor, com timeout e erros sanitizados; o frontend não usa localStorage para tokens.

**Os templates devem corresponder ao fluxo com token hash implementado.** Destino do botão de confirmação:

```text
{{ .SiteURL }}/?confirm={{ .TokenHash }}
```

Destino do botão de recuperação:

```text
{{ .SiteURL }}/?reset={{ .TokenHash }}
```

O frontend retira o token da URL/histórico e o mantém em memória. Confirmação exige clicar no botão da página; o servidor verifica tipo signup. Para reset, nova senha e token são enviados por POST, verificados como recovery e aplicados no Auth. Não misturar com callbacks de access_token em fragmento ou de PKCE: esses callbacks não são os implementados nesta versão.

Sem sessão após signup, a tela pede confirmação. O perfil de negócio nasce somente após identidade confirmada. A primeira conta, dados role enviados e user_metadata nunca promovem admin. Contas Auth criadas fora do app sem nome/telefone na metadata exigem completar/provisionar esses dados antes de usar o perfil; não há importação de contas ou hashes scrypt.

E-mail é controlado pelo Auth: o campo fica somente leitura na edição administrativa do negócio. E-mail confirmado alterado no Auth sincroniza o perfil no login/consulta de sessão. Nome/telefone/CPF continuam no fluxo auditado do app.

Configure o proxy para não registrar query strings confirm/reset, cookies, headers Auth ou corpos de senha. Não há impressão de link no terminal no modo Supabase. SMTP, entrega real, expiração e políticas Auth do projeto precisam de ensaio no destino.

## 6. Primeiro administrador

1. Cadastre-se pelo aplicativo, confirme o e-mail e entre. A conta será `user`.
2. No SQL Editor como operador, encontre e confira a conta:

```sql
SELECT id, name, email, role FROM f1w.users ORDER BY created_at DESC;
```

3. Substitua o UUID e faça o provisionamento explícito:

```sql
SELECT f1w.provision_admin(
  'UUID_REAL_DA_CONTA_CONFIRMADA'::uuid,
  'Provisionamento administrativo autorizado pelo responsavel'
);
```

O exemplo não executa sem substituir o UUID; nenhuma conta é promovida pelas migrations. A função exige Auth confirmado/perfil e registra motivo. É inacessível a f1w_app/anon/authenticated/service_role. Não há senha padrão nem endpoint web de setup Supabase. Recarregue o painel depois.

Os oito produtos estão indisponíveis até o administrador habilitá-los para homologação. Centavos: 4000/8000/16000/32000/64000/128000/256000/512000; taxas diárias bps: 260/280/300/320/340/360/380/400. Não há saldo inicial; use explicitamente depósito/confirmar simulação ou ajuste administrativo auditado para exercícios, sem transferência real.

## 7. Implementação e segurança

Todos os fluxos de estado/ações passam por PostgreSQL no modo Supabase: perfis, catálogo, pacotes, carteiras, ledger, dividendos/comissões/tetos, códigos/resgates, reservas, tickets e administração. Nome/telefone de terceiros não são retornados na rede enquanto a política está pendente; estrutura/atividade e métricas são mantidas.

Cada operação de domínio usa uma conexão do pool, BEGIN, `f1w.begin_domain_operation()`, queries parametrizadas, validações diferidas e COMMIT. O advisory lock global conserva a serialização do SQLite, inclusive entre instâncias; isto limita throughput e precisa de ensaio de carga real. Não são chamadas REST independentes. Request IDs são obrigatórios em purchase/deposit/withdraw/redeem; hash canônico detecta conflitos e o resultado anterior atende repetição. Não há retry automático após resultado de commit desconhecido.

Job a cada 15 segundos processa vencidos e remove sessões expiradas, sem sobrepor o próprio ciclo. Sem Node rodando, o banco não executa esse job; ao retornar, processa os vencidos dentro do limite de trabalho. Limite excedido requer operação assistida ou lotes menores; não se promete SLA. Não foram instalados cron, Edge Functions, DNS ou hospedagem.

Capacidades 2PP internas persistem claim, hash de callback, transação, estado, eventos e efeitos; testes usam mocks. Timeout mantém unknown/reserva, sem reenviar. Resultado final verifica vínculo/valor e grava efeitos/evento na mesma transação. A rota pública de webhook fica desligada neste modo, porque Pix real não foi autorizado. Não se configuram credenciais 2PP nesta etapa.

`f1w` fica fora dos schemas expostos na Data API e fora de publicações Realtime. Sem escrita financeira para anon/authenticated/service_role, sem sessão/auditoria/provedor para clientes. RLS protege leitura própria; CPF privado por grants de coluna. O papel backend tem os DML usados, sem owner, superuser, BYPASSRLS, criação de objetos, TRUNCATE, edição do ledger ou mudança de papel. Não delegue f1w_app ao frontend. Ele é credencial de backend confiável; autorização de ações/admin é aplicada no servidor. Não há Storage/bucket requerido, criado ou testado.

Ledger/audit/alocações/comissões/resgates/requests/eventos são append-only inclusive contra TRUNCATE. FKs/checks, saldo interno não negativo e soma das alocações igual ao teto consumido são conferidos no banco. Contrapartida por lançamento reproduz o modelo existente; não é plano contábil completo. Owner/superuser ainda pode mudar DDL/triggers; não é WORM. Auditoria semântica registra ator e redige CPF/e-mail/telefone/tokens em payloads. Retenção/anonimização continua pendente; exclusão de Auth é restringida para preservar histórico. O app é tenant único; não se afirma isolamento multiempresa.

Centavos bigint são convertidos somente dentro da faixa inteira segura da API; datas UTC/timestamptz, apresentação/janela America/Sao_Paulo. CPF é validado por formato no banco e dígitos no motor; titularidade requer serviço externo. Desconto que zera o preço não permite aquisição nesta baseline, pois pedidos/pacotes exigem pagamento positivo; não se inferiu regra de produto gratuito.

Auth verifica identidade remota em cada sessão e faz refresh com tokens cifrados persistidos. Logout remove a sessão local e tenta revogar no Auth; falha externa não restaura o cookie. Reset remove todas as sessões web antes de alterar a senha. Se a chamada Auth falhar, novo login/fluxo de recuperação pode ser necessário. Não se promete transação distribuída entre Auth HTTP e PostgreSQL.

D01–D08 continuam provisórios: descontos, volume pago, ordem cronológica/ID, qualificação, truncamento e snapshots seguem a homologação. Saques simulados usam 7%/5%, mínimo R$25, janela 12h inclusive–18h exclusive e prazo cadastrado 36h. Tarifas reais 2PP, assinatura/consulta, tardios/estornos, privacidade e viabilidade/origem de receita continuam pendentes. O modo Supabase recusa LIVE_PIX_ENABLED=true.

## 8. Validação e reversão

```powershell
npm.cmd run check
npm.cmd test
npm.cmd run test:postgres
```

Os testes são descartáveis e sem credenciais reais. PostgreSQL embarcado executa migrations/RLS/triggers/fluxos; Auth e 2PP usam mocks. Veja `INTEGRATION_VALIDATION.md`. Isso não comprova conexão TCP pg, TLS/pooler, JWT/SMTP real, inspeção visual no navegador ou concorrência entre processos PostgreSQL independentes.

Após configurar o destino: rodar 005, conferir `/api/health` com backend supabase (consulta banco), testar cadastro/confirmar/login/logout/reset por e-mail, sessão após reinício, isolamento entre duas contas e fluxos simulados. Guardar evidências sem segredos. Não usar dinheiro real para validar.

Antes de commit, erro de migration reverte a transação. Depois, reversão conservadora: parar o processo Supabase e selecionar explicitamente SQLite no sandbox anterior, sem copiar dados. Manter schema privado para análise. Não há rollback destrutivo. Remoção/limpeza futura exige revisão, backup/restauração e aprovação. Nada foi publicado.

## Fontes oficiais consultadas em 05/11/2026

- [Dados de usuários](https://supabase.com/docs/guides/auth/managing-user-data)
- [Senha, confirmação e recuperação](https://supabase.com/docs/guides/auth/passwords)
- [verifyOtp](https://supabase.com/docs/reference/javascript/auth-verifyotp)
- [Conexões PostgreSQL e papéis customizados](https://supabase.com/docs/guides/database/connecting-to-postgres)
- [TLS PostgreSQL](https://supabase.com/docs/guides/platform/ssl-enforcement)
- [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [Segurança da Data API](https://supabase.com/docs/guides/api/securing-your-api)
- [Triggers PostgreSQL](https://www.postgresql.org/docs/current/sql-createtrigger.html)

Referências locais: engine SQLite 0.2.1, CONTRACT, DECISOES_HOMOLOGACAO, INTEGRACAO_2PP e auditorias. `SOURCE_MANIFEST.json` registra hashes. O script `app/tools/port-postgres-engine.mjs` documenta a geração histórica do motor anterior. `BASELINE_DESIGN_0.2.1.md` preserva a proposta anterior, não o estado atual.
