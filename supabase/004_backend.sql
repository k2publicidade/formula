-- Aditiva; executar INTEIRA depois de 001/002. 003 e somente verificacao.
BEGIN;
SELECT pg_advisory_xact_lock(hashtextextended('formula1world:baseline',0));
DO $$ BEGIN
 IF (SELECT count(*) FROM f1w.schema_migrations WHERE version IN(1,2))<>2 OR EXISTS(SELECT 1 FROM f1w.schema_migrations WHERE version=4) THEN
   RAISE EXCEPTION 'Baseline ausente ou migration 004 ja instalada; revise antes de continuar';
 END IF;
 IF EXISTS(SELECT 1 FROM pg_roles WHERE rolname='f1w_app') THEN
   RAISE EXCEPTION 'Papel f1w_app ja existe sem migration 004: revisar conflito';
 END IF;
 IF (SELECT count(*) FROM pg_tables WHERE schemaname='f1w')<>18 OR EXISTS(
   SELECT 1 FROM pg_tables WHERE schemaname='f1w' AND tablename NOT IN
   ('schema_migrations','settings','users','products','charges','packages','ledger','cap_allocations','accruals','commissions','withdrawals','codes','redemptions','tickets','audit','requests','pix_operations','provider_events')
 ) OR EXISTS(SELECT 1 FROM pg_views WHERE schemaname='f1w') THEN
   RAISE EXCEPTION 'Inventario f1w diferente da baseline; revisar antes de conceder permissoes';
 END IF;
END $$;
CREATE ROLE f1w_app NOLOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS;
DO $$ BEGIN EXECUTE format('GRANT CONNECT ON DATABASE %I TO f1w_app',current_database()); END $$;
GRANT USAGE ON SCHEMA f1w TO f1w_app;
GRANT USAGE ON TYPE f1w.cents,f1w.signed_cents,f1w.bps TO f1w_app;
CREATE TABLE f1w.web_sessions (
 token_hash text PRIMARY KEY CHECK(token_hash ~ '^[0-9a-f]{64}$'),
 user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE RESTRICT,
 encrypted_tokens text NOT NULL,
 expires_at timestamptz NOT NULL,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX web_sessions_user_idx ON f1w.web_sessions(user_id);
CREATE INDEX web_sessions_expiry_idx ON f1w.web_sessions(expires_at);
ALTER TABLE f1w.web_sessions ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON f1w.web_sessions FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE,DELETE ON f1w.web_sessions TO f1w_app;
GRANT SELECT ON ALL TABLES IN SCHEMA f1w TO f1w_app;
-- Escrita somente pelo backend confiavel. Nenhuma API de banco com papeis de cliente.
GRANT INSERT ON f1w.charges,f1w.packages,f1w.ledger,f1w.cap_allocations,f1w.accruals,f1w.commissions,f1w.withdrawals,f1w.codes,f1w.redemptions,f1w.tickets,f1w.audit,f1w.requests,f1w.pix_operations,f1w.provider_events TO f1w_app;
GRANT INSERT(id,name,email,phone,referral_code,parent_id,created_at,cpf) ON f1w.users TO f1w_app;
GRANT UPDATE(name,email,phone,cpf) ON f1w.users TO f1w_app;
GRANT UPDATE ON f1w.products,f1w.packages,f1w.charges,f1w.accruals,f1w.withdrawals,f1w.codes,f1w.tickets,f1w.pix_operations TO f1w_app;
GRANT INSERT(key,value),UPDATE(value) ON f1w.settings TO f1w_app;
DO $$ DECLARE t text; BEGIN
 FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='f1w' AND tablename<>'schema_migrations' LOOP
   EXECUTE format('CREATE POLICY backend_access ON f1w.%I FOR ALL TO f1w_app USING(true) WITH CHECK(true)',t);
 END LOOP;
END $$;
CREATE POLICY backend_migrations_read ON f1w.schema_migrations FOR SELECT TO f1w_app USING(true);
CREATE FUNCTION f1w.begin_domain_operation() RETURNS void LANGUAGE sql SET search_path='' AS $$
 SELECT pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('formula1world:domain',0));
$$;
REVOKE ALL ON FUNCTION f1w.begin_domain_operation() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION f1w.begin_domain_operation() TO f1w_app;
-- Somente operador/owner. O app nao pode promover perfis nem autoatribuir admin.
CREATE FUNCTION f1w.provision_admin(target uuid, reason text) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 PERFORM f1w.begin_domain_operation();
 IF length(btrim(reason))<10 THEN RAISE EXCEPTION 'Informe motivo explicito com ao menos 10 caracteres'; END IF;
 IF NOT EXISTS(SELECT 1 FROM auth.users WHERE id=target AND email_confirmed_at IS NOT NULL) OR
    NOT EXISTS(SELECT 1 FROM f1w.users WHERE id=target) THEN
   RAISE EXCEPTION 'Conta Auth confirmada e perfil do aplicativo necessarios';
 END IF;
 UPDATE f1w.users SET role='admin' WHERE id=target;
 INSERT INTO f1w.audit(actor_id,action,payload) VALUES(target,'operator_provision_admin',jsonb_build_object('target_user_id',target,'reason',reason,'operator',session_user));
END $$;
REVOKE ALL ON FUNCTION f1w.provision_admin(uuid,text) FROM PUBLIC,anon,authenticated,service_role,f1w_app;
CREATE VIEW f1w.charge_details WITH(security_invoker=true) AS
 SELECT c.*,p.provider_state,p.transaction_id AS provider_transaction_id,p.provider_status,p.provider_error_code,p.updated_at AS provider_updated_at,p.retry_after,p.qr_code,p.payment_url
 FROM f1w.charges c LEFT JOIN f1w.pix_operations p ON p.charge_id=c.id;
CREATE VIEW f1w.withdrawal_details WITH(security_invoker=true) AS
 SELECT w.*,p.provider_state,p.transaction_id AS provider_transaction_id,p.provider_status,p.provider_error_code,p.updated_at AS provider_updated_at,p.retry_after
 FROM f1w.withdrawals w LEFT JOIN f1w.pix_operations p ON p.withdrawal_id=w.id;
REVOKE ALL ON f1w.charge_details,f1w.withdrawal_details FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON f1w.charge_details,f1w.withdrawal_details TO f1w_app;
-- Projeto Supabase desta entrega e HOMOLOGACAO, sem transacoes reais.
INSERT INTO f1w.settings(key,value) VALUES('runtime_mode','"supabase_sandbox"');
INSERT INTO f1w.schema_migrations(version,description) VALUES(4,'Backend transacional, papel dedicado, sessoes cifradas, provisionamento explicito');
COMMIT;
