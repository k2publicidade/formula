-- Somente leitura. Rodar apos 001 e 002 como owner no SQL Editor.
BEGIN READ ONLY;
SELECT version(), current_database(), current_user;
SELECT * FROM f1w.schema_migrations ORDER BY version;
SELECT id,name,price_cents,daily_rate_bps,discount_bps,available FROM f1w.products ORDER BY price_cents;
SELECT key,value FROM f1w.settings;
-- Deve retornar 18 tabelas, todas com RLS true.
SELECT c.relname,c.relrowsecurity FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 WHERE n.nspname='f1w' AND c.relkind='r' ORDER BY c.relname;
-- Deve retornar ZERO linhas: papeis API com escrita em tabela/coluna.
SELECT r.rolname,c.relname,p.privilege FROM pg_roles r CROSS JOIN pg_class c
 JOIN pg_namespace n ON n.oid=c.relnamespace
 CROSS JOIN (VALUES('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE'),('TRIGGER'),('REFERENCES')) p(privilege)
 WHERE n.nspname='f1w' AND c.relkind='r' AND r.rolname IN ('anon','authenticated','service_role')
 AND (has_table_privilege(r.oid,c.oid,p.privilege) OR
      CASE WHEN p.privilege IN ('INSERT','UPDATE','REFERENCES') THEN has_any_column_privilege(r.oid,c.oid,p.privilege) ELSE false END);
-- Deve retornar ZERO linhas: funcoes acessiveis por papeis API.
SELECT r.rolname,p.proname FROM pg_roles r CROSS JOIN pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
 WHERE n.nspname='f1w' AND r.rolname IN ('anon','authenticated','service_role') AND has_function_privilege(r.oid,p.oid,'EXECUTE');
-- Deve retornar ZERO linhas: exposicao de CPF ou estrutura interna.
SELECT 'cpf_users' AS issue WHERE has_column_privilege('authenticated','f1w.users','cpf','SELECT')
UNION ALL SELECT 'cpf_withdrawals' WHERE has_column_privilege('authenticated','f1w.withdrawals','cpf','SELECT')
UNION ALL SELECT 'provider' WHERE has_table_privilege('authenticated','f1w.pix_operations','SELECT')
UNION ALL SELECT 'audit' WHERE has_table_privilege('authenticated','f1w.audit','SELECT');
SELECT schemaname,tablename,policyname,roles,cmd FROM pg_policies WHERE schemaname='f1w' ORDER BY tablename;
-- Deve retornar ZERO linhas: divergencias de teto/ledger.
SELECT p.id,p.earned_cents,coalesce(sum(a.amount_cents),0) allocated FROM f1w.packages p
 LEFT JOIN f1w.cap_allocations a ON a.package_id=p.id GROUP BY p.id
 HAVING p.earned_cents<>coalesce(sum(a.amount_cents),0);
SELECT user_id,wallet,sum(amount_cents) balance FROM f1w.ledger GROUP BY user_id,wallet
 HAVING wallet<>'external_pix' AND sum(amount_cents)<0;
SELECT id FROM f1w.ledger WHERE amount_cents+counter_amount_cents<>0;
-- Em instalacao nova: ZERO usuarios, pacotes, ledger, saques, cobrancas e Pix.
SELECT 'users' table_name,count(*) rows FROM f1w.users
UNION ALL SELECT 'packages',count(*) FROM f1w.packages
UNION ALL SELECT 'ledger',count(*) FROM f1w.ledger
UNION ALL SELECT 'withdrawals',count(*) FROM f1w.withdrawals
UNION ALL SELECT 'charges',count(*) FROM f1w.charges
UNION ALL SELECT 'pix_operations',count(*) FROM f1w.pix_operations;
COMMIT;
