BEGIN;
SELECT f1w.begin_domain_operation();
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM f1w.schema_migrations WHERE version=4) OR
    NOT EXISTS (SELECT 1 FROM f1w.settings WHERE key='runtime_mode' AND value='"supabase_sandbox"') THEN
   RAISE EXCEPTION 'A migration requer a v0.3.0 em homologacao';
 END IF;
 IF EXISTS (SELECT 1 FROM f1w.schema_migrations WHERE version=6) THEN
   RAISE EXCEPTION 'Migration 006 ja instalada';
 END IF;
END $$;

ALTER TABLE f1w.commissions DROP CONSTRAINT commissions_check1;
ALTER TABLE f1w.commissions ADD CHECK ((kind='direct' AND level=1) OR (kind='unilevel' AND level BETWEEN 1 AND 10));
ALTER TABLE f1w.commissions ADD COLUMN rate_bps f1w.bps;
ALTER TABLE f1w.withdrawals DROP CONSTRAINT withdrawals_gross_cents_check;
ALTER TABLE f1w.withdrawals ADD CHECK (gross_cents>=1000);
ALTER TABLE f1w.withdrawals ALTER COLUMN due_at DROP NOT NULL;
ALTER TABLE f1w.withdrawals DROP CONSTRAINT withdrawals_status_check;
ALTER TABLE f1w.withdrawals ADD CHECK (status IN ('pending','approved','paid','rejected'));

CREATE OR REPLACE FUNCTION f1w.protect_payment() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE mutable text[];
BEGIN
 mutable := CASE TG_TABLE_NAME WHEN 'charges' THEN ARRAY['status','confirmed_at'] ELSE ARRAY['status','updated_at'] END;
 IF (to_jsonb(NEW)-mutable) IS DISTINCT FROM (to_jsonb(OLD)-mutable) THEN
   RAISE EXCEPTION 'Pedido financeiro imutavel';
 END IF;
 IF NEW.status<>OLD.status AND NOT (
   OLD.status='pending' AND NEW.status<>'pending' OR
   TG_TABLE_NAME='withdrawals' AND OLD.status='approved' AND NEW.status IN ('paid','rejected')
 ) THEN
   RAISE EXCEPTION 'Transicao de estado invalida';
 END IF;
 RETURN NEW;
END $$;

UPDATE f1w.products SET available=false WHERE available;
INSERT INTO f1w.products(id,name,price_cents,daily_rate_bps,available) VALUES
 ('f1w-academy','F1 Academy',1000,700,true),
 ('f1w-safety-car','Safety Car',2000,700,true),
 ('f1w-alpine','Alpine',4000,700,true),
 ('f1w-audi','Audi',8000,720,true),
 ('f1w-williams','Williams',16000,750,true),
 ('f1w-aston-martin','Aston Martin',32000,780,true),
 ('f1w-red-bull-racing','Red Bull Racing',64000,800,true),
 ('f1w-mercedes','Mercedes',128000,820,true),
 ('f1w-mclaren','McLaren',256000,840,true),
 ('f1w-ferrari','Ferrari',512000,860,true);

UPDATE f1w.settings SET value='"supabase_consolidated_sandbox"' WHERE key='runtime_mode';
INSERT INTO f1w.settings(key,value) VALUES ('ruleset','"consolidated"'),
 ('unilevel_bps','[1000,800,600,400,300,100,100,100,100,100]');
INSERT INTO f1w.audit(action,payload) VALUES('operator_ruleset_migration',jsonb_build_object('version',6,'operator',session_user));
INSERT INTO f1w.schema_migrations(version,description) VALUES(6,'Regras consolidadas em homologacao');
COMMIT;
