BEGIN;
SELECT f1w.begin_domain_operation();

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM f1w.schema_migrations WHERE version=4) THEN
    RAISE EXCEPTION 'A migration 008 requer a baseline 001/002/004 instalada';
  END IF;
  IF EXISTS (SELECT 1 FROM f1w.schema_migrations WHERE version=8) THEN
    RAISE EXCEPTION 'Migration 008 ja instalada';
  END IF;
END $$;

-- Tarifa efetiva cobrada pela 2pp no saque: gross_cents - netAmount devolvido pelo provedor.
-- A tarifa da plataforma continua em fee_cents (zero na regra consolidada).
ALTER TABLE f1w.withdrawals ADD COLUMN gateway_fee f1w.cents NOT NULL DEFAULT 0;
ALTER TABLE f1w.withdrawals ADD CONSTRAINT withdrawals_gateway_fee_check
  CHECK (gateway_fee >= 0 AND gateway_fee <= gross_cents);

-- O resultado do provedor grava a tarifa junto da transicao de estado.
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
             WHERE n.nspname='f1w' AND p.proname='protect_payment') THEN
    EXECUTE $fn$
      CREATE OR REPLACE FUNCTION f1w.protect_payment() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $body$
      DECLARE mutable text[];
      BEGIN
       mutable := CASE TG_TABLE_NAME WHEN 'charges' THEN ARRAY['status','confirmed_at'] ELSE ARRAY['status','updated_at','gateway_fee'] END;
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
      END $body$;
    $fn$;
  END IF;
END $$;

CREATE OR REPLACE VIEW f1w.withdrawal_details WITH(security_invoker=true) AS
 SELECT w.id,w.user_id,w.wallet,w.gross_cents,w.fee_cents,w.net_cents,w.cpf,w.status,w.created_at,w.due_at,w.updated_at,
        p.provider_state,p.transaction_id AS provider_transaction_id,p.provider_status,p.provider_error_code,p.updated_at AS provider_updated_at,p.retry_after,
        w.gateway_fee
 FROM f1w.withdrawals w LEFT JOIN f1w.pix_operations p ON p.withdrawal_id=w.id;
REVOKE ALL ON f1w.withdrawal_details FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT ON f1w.withdrawal_details TO f1w_app;

INSERT INTO f1w.audit(action,payload) VALUES('operator_pix_live_migration',jsonb_build_object('version',8,'operator',session_user));
INSERT INTO f1w.schema_migrations(version,description) VALUES(8,'Pix 2PP em producao: tarifa do provedor no saque');
COMMIT;
