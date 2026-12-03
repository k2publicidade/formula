# Instalação remota F1 — 12/11/2026

Estado: banco instalado; conexão da aplicação pendente de credencial PostgreSQL.

## Destino e autorização

- Projeto verificado no painel da conta solicitada: `fbcjtwkeliqisppmusof`, organização formulaworld.
- URL: https://fbcjtwkeliqisppmusof.supabase.co
- PostgreSQL remoto 17.11; consulta inicial confirmou schema f1w ausente.
- ATLAS transmitiu aprovação humana do card `45982d69-715f-4473-a1fa-baded1ac1cc8`: instalar 001/002/004, permissões e papel dedicado. Nenhum gasto, exclusão ou saldo importado.
- SQL Editor: https://supabase.com/dashboard/project/fbcjtwkeliqisppmusof/sql/132ba8dd-631d-4254-b772-85891ffdcc0e

## Executado e verificado

001/002/004 foram enviados pelo SQL Editor em transações completas, com formatação compactada para os limites de entrada do navegador. O texto de uma exceção de preflight da 001 foi abreviado para `Esquema f1w existente`; não houve alteração intencional das regras de negócio. Os arquivos locais originais foram preservados. A entrada inicial excedeu o limite de 20 mil caracteres do navegador e não foi enviada; a versão dividida foi montada inteira antes de Run. Um timeout de entrada foi conferido pelo modelo do editor antes de prosseguir, sem repetir a escrita.

Consulta remota de inventário/permissões retornou:

```json
{"rls":19,"role":{"login":false,"super":false,"createdb":false,"bypassrls":false,"createrole":false,"replication":false},"users":0,"views":2,"ledger":0,"tables":19,"runtime":"supabase_sandbox","products":8,"sessions":0,"migrations":[1,2,4],"products_available":0,"app_can_insert_role":false,"app_can_update_role":false,"client_session_access":0,"client_write_violations":0,"admin_function_violations":0}
```

RLS significa controle de acesso por linha. As verificações de escrita incluíram grants por tabela e por coluna para anon/authenticated/service_role. O app não pode atribuir role nem executar provision_admin.

Tentativa de ensaio via `SET LOCAL ROLE f1w_app` retornou SQLSTATE 42501, permission denied to set role. O operador postgres do painel não recebeu associação adicional ao papel. Portanto, consulta sob identidade efetiva f1w_app ainda não foi comprovada; login real dedicado é necessário. Nenhum dado foi escrito pelo ensaio.

Testes locais nesta etapa: `npm.cmd run check` passou; `npm.cmd run test:postgres` passou 8/8, zero falhas, 20,4 s. Esses testes usam PGlite e Auth simulado; não comprovam Auth remoto, TLS ou pooler.

## Próximo passo necessário

A URI PostgreSQL do novo projeto foi solicitada pelo formulário seguro `F1_DATABASE_OWNER_URL`; resposta skipped, sem credencial fornecida. A senha de login do painel não foi reutilizada como senha do banco. As credenciais antigas SUPABASE_DATABASE_URL/PUBLISHABLE_KEY não foram usadas: pertenciam a outro projeto no contexto anterior.

Fornecer a URI de operador deste projeto pelo fluxo seguro permite provisionar uma senha aleatória exclusiva para f1w_app sem passar pelo SQL Editor/logs, habilitar LOGIN e testar pg/TLS. Depois persistir a URI dedicada e chave de sessão fora do workspace, configurar a chave publicável deste projeto, origem e Auth conforme README e executar health/jornada real. Não iniciar o servidor usando owner. Papel permanece NOLOGIN até provisionamento seguro.

Não concluídos: login PostgreSQL dedicado, inicialização app em Supabase, health remoto do app, cadastro/confirmar/login/reset por e-mail, integração PSP, testes independentes de concorrência. Pix real permanece desabilitado. Nenhum deploy/DNS/SMTP/conta Auth/admin foi modificado. Navegador segue autenticado e SQL Editor contém o último ensaio não salvo; SQL executado integra o histórico do painel. Arquivo local novo: este relatório; nenhum segredo gravado no workspace.
