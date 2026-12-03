# Banco Supabase — Formula 1 World

> HISTÓRICO: proposta anterior à implementação v0.3.0. A integração descrita aqui como futura já possui implementação local; consulte README.md e INTEGRATION_VALIDATION.md para o estado atual. Não usar este arquivo como sequência atual de instalação.

**Entrega preparada para revisão e execução manual. Nenhum SQL foi executado em projeto remoto.** Base examinada: app `0.2.1`, Node 24, SQLite; referência por hashes em `SOURCE_MANIFEST.json`. Não foi possível identificar commit: `git` indisponível no PATH. Data da consulta à documentação: 05/11/2026.

Instalar estes SQL cria estrutura e catálogo. **A aplicação continua usando `domain.sqlite` e `auth.sqlite`**. Não existe configuração de URL/chave que converta o motor atual em PostgreSQL. Nenhum usuário, senha, saldo, pacote, comissão ou Pix simulado será importado. Os oito produtos ficam indisponíveis por precaução até integração e aprovação; os preços e taxas reproduzem o catálogo local, sem representar aceite comercial.

## 1. Antes de executar

1. Confira no painel o projeto que você criou. Use preferencialmente um projeto de homologação. Não execute num projeto diferente ou compartilhe sua senha/chave.
2. No SQL Editor, execute `SELECT version(), current_database(), current_user;`. Requisito: PostgreSQL 15+ e Supabase Auth (`auth.users`, `auth.uid()` e papéis nativos). O pré-teste de `001` confirma esses requisitos. Os nomes dos menus podem variar; os SQL são independentes deles.
3. Confira se o esquema está livre: `SELECT to_regnamespace('f1w');`. O resultado deve ser `NULL`. Havendo `f1w`, pare: não apague nem adapte nomes às pressas. A instalação aborta diante de conflito, sem substituir tabelas existentes. Outros schemas, inclusive `public`, `auth` e `storage`, não são alterados.
4. Se o projeto já contém dados importantes, confirme a disponibilidade de backup e ensaie sua restauração antes de instalar. Não houve inspeção ou verificação de backup/restauração nesta entrega. Não é necessário fornecer acesso ao agente.

## 2. Ordem no SQL Editor

Abra uma consulta por arquivo, cole **todo o conteúdo** e execute como proprietário do banco:

| Ordem | Arquivo | Efeito e resultado esperado |
|---|---|---|
| 1 | `001_structure.sql` | Uma transação cria schema privado, 18 tabelas, funções de integridade, triggers, índices, RLS e grants; registra versão 1. |
| 2 | `002_catalog.sql` | Outra transação insere oito produtos indisponíveis e configuração informativa desligada; registra versão 2. |
| 3 | `003_verify.sql` | Apenas leitura: versões 1/2, catálogo, 18 tabelas com RLS, nove policies SELECT e ausência de privilégios indevidos. |

Não execute por fragmentos. Em erro, pare e guarde a mensagem sem segredos. Se a conexão permanecer numa transação abortada, execute `ROLLBACK;` antes de nova consulta. `001` e `002` não usam `IF NOT EXISTS` nem `ON CONFLICT DO NOTHING`: reexecuções são recusadas para revelar diferenças. Isso é deliberado; **idempotência de eventos financeiros é separada de reexecução de instalação**.

Se `001` concluiu e `002` falhou, mantenha a estrutura e investigue a causa antes de repetir apenas `002`. Em `003`, as consultas marcadas como ZERO devem retornar nenhuma linha. Uma instalação nova tem zero registros operacionais, oito produtos e auditoria dos seeds; auditoria não estará vazia. Guarde os resultados da verificação como evidência da instalação. Um aviso de sucesso do Editor não prova integração nem funcionamento financeiro.

`tests/001_security_integrity.sql` é **exclusivo de Supabase local/descartável** e não faz parte da instalação no seu projeto. Insere fixtures sintéticas em uma transação e termina em `ROLLBACK`. Em falha, execute `ROLLBACK` e investigue. O script não foi executado aqui: não há servidor PostgreSQL/psql/Docker disponível na instalação detectada. O relatório separa verificação estática de execução.

## 3. Configuração no painel

- Mantenha `f1w` fora da lista de schemas expostos à Data API. Nenhuma API REST/RPC pública é criada. O schema tem RLS e grants de leitura própria como defesa adicional, caso uma exposição indevida aconteça.
- Não crie políticas públicas, não conceda escrita a `anon`, `authenticated` ou `service_role` e não publique tabelas financeiras em Realtime. Nenhuma publication é modificada por estes arquivos.
- Auth futuro: e-mail/senha via Supabase Auth, confirmação de e-mail, redirects exatos para a URL HTTPS aprovada e recuperação de senha com SMTP configurado e testado. Não configure URL fictícia como produção. O registro atual do app permanece local até implementação.
- `f1w.users.id` referencia apenas a PK `auth.users.id`. Não há trigger em `auth.users`, cópia de hashes scrypt, criação de contas ou promoção automática. Criar conta no painel Auth, sozinho, não cria perfil de negócio. O futuro backend deverá criar perfil validado com papel `user` e indicador existente; a criação de administrador requer fluxo explícito e auditado a ser implementado.
- Não habilite Storage nesta entrega: não há requisito atual de arquivos, bucket ou política. Não se afirma isolamento de Storage testado. Edge Functions, cron, webhooks públicos, SMTP, DNS e hospedagem também não são criados.
- O SQL não ativa Pix. Os flags em `settings` são informação de estado, **não uma trava integrada no app atual**. Não mude `LIVE_PIX_ENABLED` para tentar integrar o banco.

## 4. Modelo e proteção de dados

| SQLite atual | PostgreSQL preparado | Diferença importante |
|---|---|---|
| `users` | `f1w.users` | ID Supabase Auth; sem passwordHash. CPF privado e sem SELECT de cliente. |
| `products`, `packages` | mesmos nomes em `f1w` | Catálogo preservado; aquisição com snapshot imutável e FK ao produto. |
| `ledger`, `cap_allocations`, `accruals`, `commissions` | mesmos nomes em `f1w` | Ledger/alocações/comissões append-only; liberação da apuração monotônica. |
| `charges`, `withdrawals` e colunas provider* | pedidos + `f1w.pix_operations` | Provedor separado e privado; uma operação por pedido e transação externa única. |
| `provider_events` | `f1w.provider_events` | Deduplicação pela event_key; vínculo obrigatório à operação/transação e valor esperado. |
| `codes`, `redemptions` | mesmos nomes em `f1w` | Valor resgatado preservado; limite global serializado e uma utilização por conta. |
| `tickets`, `audit`, `requests`, `settings` | mesmos nomes em `f1w` | Idempotência guarda hash canônico, não payload pessoal bruto; flags sem habilitação operacional. |
| `auth.sqlite`: sessions/resets | Supabase Auth futuro | Não copiar sessões nem tokens de recuperação; adoção exige implementação e novo login. |

Todos os nomes SQL usam snake_case. Todos os centavos são `bigint` com domínio (até 100 bilhões por campo, conforme limite técnico do motor), inclusive valores negativos no ledger; taxas são bps inteiros. `SUM(bigint)` retorna `numeric` e pode ultrapassar o limite seguro JavaScript: o futuro adapter deve tratar `bigint`/strings, validar faixa antes de responder números à API e jamais converter cegamente com `Number`. Datas são `timestamptz`; apresentação e janelas operacionais usam `America/Sao_Paulo`. `cpf` verifica somente formato; dígitos verificadores e titularidade precisam de validação de backend/provedor. Não foi criada unicidade de CPF sem decisão de negócio.

RLS habilitada nas 18 tabelas; apenas nove tabelas têm policy SELECT para autenticados. Um usuário lê seu próprio perfil (sem CPF), pedidos (sem CPF/snapshot privado), pacotes, extrato, apurações, comissões e tickets. Catálogo pode ser lido por autenticados. Sem JWT/UID não há leitura pessoal; `anon` não tem acesso ao schema. Não existe leitura da rede nem telefone de terceiros: depende da política de privacidade pendente. Não há tenants no contrato atual: o isolamento existente é por usuário. Um SaaS multiempresa exigirá modelagem explícita de tenant e nova revisão de RLS.

`service_role` fica sem privilégios neste schema, mesmo tendo bypass de RLS. Nenhum segredo privilegiado pertence ao frontend. O proprietário que instala os SQL conserva poder administrativo; triggers não impedem que owner/superuser os desabilite. Imutabilidade aqui é proteção contra DML normal, não armazenamento WORM. Backup externo, retenção, acesso administrativo e controles operacionais continuam necessários. Exclusão de Auth é restringida para preservar histórico; definir anonimização e retenção antes de coletar dados reais.

## 5. Invariantes preparados

- FK por conta e pedido impede vincular pacote Pix à cobrança de outro usuário. Ledger tem contrapartida igual e oposta. Não é um plano contábil completo de partidas de todas as contas: os pares reproduzem o modelo atual.
- Ledger, audit, alocações, comissões, resgates, respostas idempotentes, eventos provider e registro de migrations recusam UPDATE, DELETE e TRUNCATE. Outras tabelas de negócio também preservam registros contra DELETE/TRUNCATE. Correções financeiras devem ser novos lançamentos compensatórios, não edição do passado.
- Triggers diferidas verificam saldo não negativo de carteiras internas e soma das alocações igual a `earned_cents` no fim da transação. `external_pix` admite débito externo, como no motor. Bloqueios de usuário/pacote/código serializam escritores; transações complexas devem seguir ordem consistente de UUIDs para reduzir deadlocks e tratar erros de serialização de forma controlada.
- Preço/rate/cap/pagamento da aquisição são imutáveis; teto é duas vezes o preço integral e não pode ser restaurado por reduzir ganhos. Registro de apuração só pode mudar de não liberado para liberado.
- A trilha automática registra tabela, operação, ID e papel da conexão, sem snapshots de CPF, e-mail, token ou payload. `actor_id` fica NULL nos registros automáticos: identificar o ator humano exige auditoria semântica adicional no futuro backend após validar JWT. Não alegar atribuição humana com o `session_user` do pool.
- Não há aprovação comercial codificada para descontos por método, ordem/desempate, distribuição ou destino dos resíduos. `fraction_numerator` guarda fração de denominador 10.000, como o modelo local, sem distribuir dinheiro automaticamente.

## 6. Contrato da integração futura — ainda não implementado

Manter as rotas HTTP e o frontend, substituindo os repositórios síncronos SQLite por adapter PostgreSQL transacional e Supabase Auth. Validar o JWT no servidor, derivar o usuário da identidade verificada, negar `userId`/`role` recebidos do cliente e provisionar perfil com validações de cadastro/CPF/indicador. Não confiar em `user_metadata` para privilégios. Não usar o cadastro para criar administrador.

As operações financeiras devem executar **numa única transação backend**: reivindicar request_id e conferir hash SHA-256 de action+payload canônico; bloquear usuários, carteiras, pacotes e códigos afetados; validar regra; escrever pedido/ledger/alocações/resgates; guardar resultado sanitizado e auditoria semântica; commit. A PK `(user_id,request_id)` recusa duplicação, mas o adapter precisa devolver o resultado anterior para a mesma entrada e 409 para hash/action diferente. Não implementar isso com chamadas REST independentes. Falha deve reverter tudo, incluindo reserva e trilha automática. Limite de eventos vencidos e lotes retomáveis precisam ser implementados para PostgreSQL.

Não foi criado papel de conexão com senha nem concedida escrita privilegiada ao app. Antes dessa integração, preparar migrations adicionais com funções transacionais restritas e papel backend dedicado com menor privilégio; testes devem provar que nem o cliente nem chamadas RPC diretas burlam o motor. **Não usar o owner do SQL Editor como credencial da aplicação.** Políticas SELECT próprias não autorizam alterações administrativas; `role='admin'` no perfil não eleva papel PostgreSQL.

Os CHECKs e triggers estruturais não executam compras, bônus, processamento diário, liberação, reserva ou liquidação; não vinculam automaticamente o status de um pedido a um lançamento financeiro. Também não validam o JSON completo do snapshot nem associam toda comissão a uma alocação específica. Esses vínculos semânticos, o calendário e as fórmulas aprovadas devem estar nas futuras funções transacionais e testes. Não há promessa de aplicação integrada ou pronta para dinheiro real.

### Pix e idempotência

`pix_operations` inicia em `new`. O backend deve reivindicar atomicamente `new -> submitting` com hash do token de callback, commit e só então chamar o provedor. O SQL permite `submitting/submitted/unknown -> submitted/unknown/completed/failed`; `unknown` não retorna a `new/submitting`. `completed` e `failed` são terminais imutáveis. `submitted` vindo de `unknown` representa vínculo por conciliação, nunca nova chamada de criação. Guardar segredo fora do SQL e logs; apenas o hash SHA-256 fica no banco.

`charges`: `pending -> confirmed|failed`; `withdrawals`: `pending -> paid|rejected`. Cobrança expirada é estado de leitura calculado (`pending` e `expires_at <= now()`), como no app; não é liquidação. Pagamento tardio, devolução e estorno aguardam D08 e novo contrato de reconciliação, sem sobrescrever estado terminal ou reabrir automaticamente.

O evento exige operação e transaction_id já vinculados; valor deve coincidir com `charges.amount_cents` ou `withdrawals.net_cents` (o callback atual usa `netAmount`). A event_key precisa incluir tipo/provider e ID do evento, ou transação+status quando não houver ID. Repetição conflitante não pode ser ignorada: comparar dados antes de devolver resultado anterior. Chaves únicas de ledger e charge_id de pacote evitam efeitos repetidos, mas atomicidade entre evento, pedido e todos os efeitos é responsabilidade do adapter futuro. Eventos não constituem assinatura ou comprovação bancária por si só.

Não há retry automático: timeout/500 mantém resultado desconhecido e reserva; só falha definitiva aprovada libera reserva com contrapartida. Assinatura oficial/consulta 2PP ainda não foi confirmada. Política de tarifas do provedor e custeio para preservar o líquido prometido continuam bloqueando saques reais, conforme `app/INTEGRACAO_2PP.md`. Não assumir tarifas do exemplo como fixas nem registrar pagamento manual como transferência real.

## 7. Pendências e reversão

D01–D08 continuam pendentes, especialmente ordem/qualificação (D05), frações (D06), tardios/estornos (D08), descontos, volumes, mudanças administrativas e privacidade da rede. A origem de receita e viabilidade não foram demonstradas. Taxas 7%/5%, janela 12–18h e prazo de 36h não foram transformados em scheduler, fórmula de liquidação ou autorização comercial neste pacote; `gross=fee+net` é apenas integridade. Regras provisórias da homologação não são aprovação de produção.

Cada migration faz rollback integral em erro antes do commit. Depois de instalada, a reversão segura inicial é manter o schema privado e o app SQLite, sem conectar o backend nem habilitar produtos/Pix. Não há `DROP`, limpeza automática ou script destrutivo de rollback. Qualquer remoção futura exige inventário, backup/restauração verificados e aprovação explícita; nenhuma dessas verificações remotas ocorreu. Corrigir por nova migration numerada e revisada.

## Fontes oficiais consultadas

- [Supabase — gerenciamento de dados de usuários](https://supabase.com/docs/guides/auth/managing-user-data): referência à PK de Auth e proteção dos perfis.
- [Supabase — RLS](https://supabase.com/docs/guides/database/postgres/row-level-security): policies por identidade e limites dos papéis privilegiados.
- [Supabase — segurança da Data API](https://supabase.com/docs/guides/api/securing-your-api): schema, grants e RLS como controles separados.
- [PostgreSQL — CREATE TRIGGER](https://www.postgresql.org/docs/current/sql-createtrigger.html): triggers por linha, TRUNCATE por statement e constraint triggers diferidas.
- [PostgreSQL — privilégios](https://www.postgresql.org/docs/17/ddl-priv.html): SELECT/INSERT/UPDATE/DELETE/TRUNCATE e EXECUTE separados.

Fontes locais: `app/lib/engine.js`, `app/lib/auth.js`, `app/server.js`, `app/CONTRACT.md`, `app/DECISOES_HOMOLOGACAO.md`, `app/INTEGRACAO_2PP.md`, auditorias na raiz, `app/CORRECAO_AUDITORIA_v0.2.1.md` e `DECISOES_PENDENTES.md`. A auditoria anterior e os 56 testes relatados do SQLite não comprovam esta estrutura PostgreSQL.
