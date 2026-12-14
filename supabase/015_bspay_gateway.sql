BEGIN;
SELECT f1w.begin_domain_operation();

-- Troca do gateway de pagamentos para a BSPay. O valor 'provider' e apenas o
-- rotulo da operacao Pix no banco; a integracao passa a gravar 'bspay' por
-- padrao. Operacoes antigas da 2PP continuam validas.
DO $$ DECLARE c record; BEGIN
 IF NOT EXISTS (SELECT 1 FROM f1w.schema_migrations WHERE version=12) THEN
   RAISE EXCEPTION 'A migration 015 requer a 012 instalada';
 END IF;
 IF EXISTS (SELECT 1 FROM f1w.schema_migrations WHERE version=15) THEN
   RAISE EXCEPTION 'Migration 015 ja instalada';
 END IF;
 FOR c IN
   SELECT con.conname
   FROM pg_constraint con
   JOIN pg_attribute att ON att.attrelid=con.conrelid AND att.attnum=ANY(con.conkey)
   WHERE con.conrelid='f1w.pix_operations'::regclass AND con.contype='c'
     AND array_length(con.conkey,1)=1 AND att.attname='provider'
 LOOP
   EXECUTE format('ALTER TABLE f1w.pix_operations DROP CONSTRAINT %I', c.conname);
 END LOOP;
END $$;

ALTER TABLE f1w.pix_operations ALTER COLUMN provider SET DEFAULT 'bspay';
ALTER TABLE f1w.pix_operations ADD CONSTRAINT pix_operations_provider_check CHECK (provider IN ('2pp','bspay'));

INSERT INTO f1w.audit(action,payload) VALUES('operator_pix_provider_migration',jsonb_build_object('version',15,'operator',session_user));
INSERT INTO f1w.schema_migrations(version,description) VALUES(15,'Gateway BSPay aceito nas operacoes Pix');
COMMIT;
