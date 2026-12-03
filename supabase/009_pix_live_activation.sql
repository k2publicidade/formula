BEGIN;
SELECT f1w.begin_domain_operation();

-- Marcador de producao. Somente depois de 004 + 006 + 008 e com banco sem
-- movimento financeiro: e a unica forma de a aplicacao aceitar Pix real.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM f1w.schema_migrations WHERE version=8) THEN
    RAISE EXCEPTION 'Execute 008 antes do marcador de producao';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM f1w.settings WHERE key='ruleset' AND value='"consolidated"') THEN
    RAISE EXCEPTION 'Publique a regra consolidada (006) antes de ativar producao';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM f1w.settings WHERE key='runtime_mode' AND value='"supabase_consolidated_sandbox"') THEN
    RAISE EXCEPTION 'Banco nao esta em homologacao consolidada';
  END IF;
  IF EXISTS (SELECT 1 FROM f1w.users) OR EXISTS (SELECT 1 FROM f1w.charges)
     OR EXISTS (SELECT 1 FROM f1w.withdrawals) OR EXISTS (SELECT 1 FROM f1w.ledger) THEN
    RAISE EXCEPTION 'Ative producao em banco limpo, sem contas ou movimentacao financeira';
  END IF;
END $$;

UPDATE f1w.settings SET value='"supabase_live"' WHERE key='runtime_mode';
INSERT INTO f1w.audit(action,payload) VALUES('operator_pix_live_activation',jsonb_build_object('version',9,'operator',session_user));
INSERT INTO f1w.schema_migrations(version,description) VALUES(9,'Marcador de producao com Pix real da 2PP');
COMMIT;
