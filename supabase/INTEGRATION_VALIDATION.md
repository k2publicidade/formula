# Evidências da integração v0.3.0

Data: 05/11/2026. Escopo: código e bases descartáveis locais. Nenhum projeto Supabase remoto, usuário real, saldo existente, credencial real, deploy ou DNS foi acessado/alterado. Um eventual servidor anterior não foi reiniciado por esta entrega.

## Executado

| Comando/cenário | Resultado observado |
|---|---|
| `npm.cmd test` | 65 testes, 65 aprovados, 0 falhas, 0 pulados; cerca de 37,5 segundos |
| `npm.cmd run test:postgres` | 8 testes específicos de PostgreSQL/Auth, todos aprovados; reexecutado após reforçar inventário da migration 004 |
| `npm.cmd run check` | Sintaxe Node aprovada para servidor, UI, engines, Auth e adapters |
| `npm.cmd audit --omit=dev` | 0 vulnerabilidades reportadas nas dependências de produção na consulta desta entrega |
| `python supabase/tools/verify_static.py` | Inventário, catálogo, grants/policies da baseline e hashes; resultado separado em VALIDATION.md |

PostgreSQL usado: **18.6, PGlite 0.5.15 em WASM**, dependência de desenvolvimento local. Não havia psql/postgres/docker detectado no PATH ou diretórios convencionais. `pg` é a dependência do servidor de produção; PGlite é somente dos testes. Nenhuma skill foi instalada.

As migrations 001/002/004 e o script 005 foram executados no PostgreSQL embarcado; o script `tests/001_security_integrity.sql` também foi executado e reverteu suas fixtures. O fixture cria uma representação mínima de auth.users e auth.uid para ensaios de banco. Isso não reproduz todo o serviço Auth gerenciado.

Cobertura nova executada:

- Constraints/FKs/domínios, triggers de imutabilidade, UPDATE/DELETE/TRUNCATE bloqueados, ledger equilibrado, saldo negativo recusado e divergência de teto recusada.
- Leitura RLS de duas contas, ausência de UID, papéis anon/authenticated/service_role, CPF/provedor privados, negação de escrita e autopromoção; provisionamento administrativo permitido apenas ao operador.
- Compras concorrentes por Promise.all com mesmo requestId, resposta única, conflito de entrada e saldo insuficiente com rollback; limite de job sem avanço parcial.
- Dividendos de cinco dias e liberação, bônus direto/unilevel, snapshot de aquisição, rede sem telefone de terceiros, disputa de última vaga de código, reabertura do adapter preservando dados.
- Pix interno com transportes simulados: claim único, unknown sem reenvio, retorno antecipado, valor divergente recusado, compra direta única, reserva conservada e rejeição devolvida uma vez, resultado terminal conflitante recusado.
- HTTP real em porta efêmera, PostgreSQL embarcado e transporte Auth falso: cadastro, confirmação pendente, confirmação por token hash, login, cookie opaco, tokens cifrados, refresh, nova instância do Auth com mesma sessão, logout, reset e revogação de sessões, ausência de autopromoção, autorização administrativa e CSRF.
- Lógica de UI em Node VM com DOM mínimo: backend Supabase identificado, recuperação por e-mail, confirmação explícita e token removido da URL mantendo-o somente em memória. Não é inspeção visual de navegador.
- Os 56 testes anteriores de SQLite/HTTP/2PP continuam aprovados. Não foram usados arquivos domain.sqlite/auth.sqlite existentes.

Os testes PGlite usam uma conexão embarcada e um pool de teste serializado. Promise.all confirma lógica de disputas nesse ambiente; **não é evidência de concorrência entre conexões/processos PostgreSQL independentes**. O código de produção usa advisory lock transacional global; carga e múltiplas instâncias reais ainda precisam de ensaio.

## Não executado no projeto real

- Login TCP do papel dedicado via pg, session pooler, resolução IPv4/IPv6, cadeia TLS/CA e permissões específicas do operador do Supabase hospedado.
- Aplicação manual das migrations e conferência de configuração Data API/Realtime do projeto do usuário.
- Auth real: assinatura/validação do serviço, políticas da conta, confirmação/recuperação por SMTP, entrega, expiração, CAPTCHA/MFA se habilitados e redirects reais.
- Jornada visual completa no navegador, testes de carga, múltiplas instâncias, interrupção de rede no commit e recuperação operacional de backlogs acima do limite.
- Provedor 2PP real, cobrança/pagamento, assinatura/consulta oficial, tarifas, estorno e aprovação das decisões comerciais.
- Backup/restauração, deploy, DNS, Storage ou Edge Functions.

O startup verifica migrations e marcador `supabase_sandbox`, exige configuração segura e recusa Pix real. A instalação remota e sua verificação permanecem pendentes do operador/ATLAS; não afirmar “100% conectado” antes dessas evidências.

## Artefatos

- Código: `app/lib/postgres.js`, `engine-postgres.js`, `supabase-auth.js`, `supabase-app.js`, `app/server.js`, `app/public/app.js`.
- Migrations: baseline 001/002 preservada, adicional 004 e verificação 005. 003 continua verificação da baseline.
- Testes: `app/test/postgres.test.js`, `supabase-auth.test.js`, `pg-fixture.js`, `ui-auth.test.js`.
- Reprodução do port estático: `app/tools/port-postgres-engine.mjs` e fragments adjacentes; nenhuma geração em runtime.
- Configuração/provisionamento/reversão: README.md. Identificação por SHA-256: SOURCE_MANIFEST.json e VALIDATION.md; commit Git não identificado porque git está indisponível no PATH.
