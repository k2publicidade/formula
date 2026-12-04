BEGIN;
SELECT f1w.begin_domain_operation();

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM f1w.schema_migrations WHERE version=8) THEN
    RAISE EXCEPTION 'A migration 010 requer a 008 instalada';
  END IF;
  IF EXISTS (SELECT 1 FROM f1w.schema_migrations WHERE version=10) THEN
    RAISE EXCEPTION 'Migration 010 ja instalada';
  END IF;
END $$;

-- Saque automatico: a 2PP desconta a tarifa do valor enviado, entao o
-- netAmount devolvido pode ser menor que o liquido prometido ao participante.
-- A confirmacao continua aceita (nunca fica presa em unknown), a diferenca e
-- gravada em withdrawals.gateway_fee e o evento payout_net_shortfall fica na
-- auditoria. Depositos continuam exigindo valor exatamente igual ao cobrado.
CREATE OR REPLACE FUNCTION f1w.check_provider_event() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE op f1w.pix_operations; expected bigint;
BEGIN
 SELECT * INTO STRICT op FROM f1w.pix_operations WHERE id=NEW.operation_id FOR UPDATE;
 IF op.charge_id IS NOT NULL THEN
   SELECT amount_cents INTO expected FROM f1w.charges WHERE id=op.charge_id;
   IF NEW.amount_cents<>expected THEN RAISE EXCEPTION 'Valor Pix divergente'; END IF;
 ELSE
   SELECT net_cents INTO expected FROM f1w.withdrawals WHERE id=op.withdrawal_id;
   IF NEW.status='COMPLETED' AND (NEW.amount_cents<=0 OR NEW.amount_cents>expected) THEN
     RAISE EXCEPTION 'Valor Pix divergente';
   END IF;
   IF NEW.status<>'COMPLETED' AND (NEW.amount_cents<0 OR NEW.amount_cents>expected) THEN
     RAISE EXCEPTION 'Valor Pix divergente';
   END IF;
 END IF;
 RETURN NEW;
END $$;

INSERT INTO f1w.audit(action,payload) VALUES('operator_payout_fee_migration',jsonb_build_object('version',10,'operator',session_user));
INSERT INTO f1w.schema_migrations(version,description) VALUES(10,'Saque automatico da 2PP: tarifa do provedor no envio');
COMMIT;
