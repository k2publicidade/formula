-- Somente leitura, depois da migration 004.
BEGIN READ ONLY;
SELECT version,description,installed_at FROM f1w.schema_migrations ORDER BY version;
SELECT rolname,rolcanlogin,rolsuper,rolcreatedb,rolcreaterole,rolreplication,rolbypassrls FROM pg_roles WHERE rolname='f1w_app';
-- Antes do provisionamento de senha: rolcanlogin=false; demais privilegios especiais sempre false.
SELECT key,value FROM f1w.settings WHERE key IN ('installation','runtime_mode');
-- 19 tabelas, todas RLS habilitada; contagens, sem expor tokens ou dados pessoais.
SELECT count(*) tables,count(*) FILTER(WHERE c.relrowsecurity) rls_enabled FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='f1w' AND c.relkind='r';
-- ZERO linhas: escrita de papeis cliente/API, incluindo concessoes por coluna.
SELECT r.rolname,c.relname,p.privilege FROM pg_roles r CROSS JOIN pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace
 CROSS JOIN (VALUES('INSERT'),('UPDATE'),('DELETE'),('TRUNCATE'),('TRIGGER'),('REFERENCES')) p(privilege)
 WHERE n.nspname='f1w' AND c.relkind IN ('r','v') AND r.rolname IN ('anon','authenticated','service_role')
 AND (has_table_privilege(r.oid,c.oid,p.privilege) OR CASE WHEN p.privilege IN ('INSERT','UPDATE','REFERENCES') THEN has_any_column_privilege(r.oid,c.oid,p.privilege) ELSE false END);
-- ZERO linhas: promocoes e funcoes administrativas acessiveis ao app/clientes.
SELECT r.rolname,'admin_function' issue FROM pg_roles r WHERE r.rolname IN ('anon','authenticated','service_role','f1w_app') AND has_function_privilege(r.oid,'f1w.provision_admin(uuid,text)','EXECUTE')
UNION ALL SELECT 'f1w_app','update_role' WHERE has_column_privilege('f1w_app','f1w.users','role','UPDATE')
UNION ALL SELECT 'f1w_app','insert_role' WHERE has_column_privilege('f1w_app','f1w.users','role','INSERT');
-- ZERO linhas: acesso a sessoes por papeis API.
SELECT rolname FROM pg_roles WHERE rolname IN ('anon','authenticated','service_role') AND has_table_privilege(oid,'f1w.web_sessions','SELECT');
SELECT count(*) sessions FROM f1w.web_sessions;
COMMIT;
