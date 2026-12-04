BEGIN;
SELECT f1w.begin_domain_operation();

-- Cadastro por CPF: o perfil nasce com o CPF informado no cadastro, e o papel
-- da aplicacao precisa de permissao de INSERT nessa coluna (grant por coluna).
-- Para bancos ja instalados; em instalacao nova a 004 ja traz o cpf.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM f1w.schema_migrations WHERE version=10) THEN
    RAISE EXCEPTION 'A migration 011 requer a 010 instalada';
  END IF;
  IF EXISTS (SELECT 1 FROM f1w.schema_migrations WHERE version=11) THEN
    RAISE EXCEPTION 'Migration 011 ja instalada';
  END IF;
END $$;

GRANT INSERT(id,name,email,phone,referral_code,parent_id,created_at,cpf) ON f1w.users TO f1w_app;

INSERT INTO f1w.audit(action,payload) VALUES('operator_signup_cpf_migration',jsonb_build_object('version',11,'operator',session_user));
INSERT INTO f1w.schema_migrations(version,description) VALUES(11,'Cadastro por CPF: grant de insert na coluna cpf');
COMMIT;
