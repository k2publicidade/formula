BEGIN;
SELECT f1w.begin_domain_operation();

-- Ciclos de 144 h com pausa administrativa e conciliacao de saques pagos.
-- Os instantes do ciclo continuam gravados em "tempo ativo" (ativacao + 24 h /
-- + 144 h de ciclo corrido); a pausa congela esse relogio e o horario real e
-- calculado pela aplicacao somando as pausas sobrepostas (uniao, para o tempo
-- em comum ser contado uma unica vez). Nao ha alteracao de tabelas existentes.
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM f1w.schema_migrations WHERE version=12) THEN
   RAISE EXCEPTION 'A migration 014 requer a 012 instalada';
 END IF;
 IF EXISTS (SELECT 1 FROM f1w.schema_migrations WHERE version=14) THEN
   RAISE EXCEPTION 'Migration 014 ja instalada';
 END IF;
END $$;

CREATE TABLE f1w.cycle_pauses (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 scope text NOT NULL CHECK(scope IN ('all','user')),
 user_id uuid REFERENCES f1w.users(id) ON DELETE RESTRICT,
 starts_at timestamptz NOT NULL,
 ends_at timestamptz NOT NULL,
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 3 AND 300),
 created_by uuid REFERENCES f1w.users(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(),
 resumed_at timestamptz,
 resumed_by uuid REFERENCES f1w.users(id) ON DELETE RESTRICT,
 CHECK(ends_at>starts_at),
 CHECK((scope='all')=(user_id IS NULL))
);
CREATE INDEX cycle_pauses_window_idx ON f1w.cycle_pauses(starts_at,ends_at);
CREATE INDEX cycle_pauses_user_idx ON f1w.cycle_pauses(user_id,starts_at);

-- Saldo a compensar: somente a parcela indevida de um Pix ja pago, vinculada
-- ao saque. Rendimento antecipado e quitado na liberacao correta do ciclo;
-- comissao indevida paga e conciliada separadamente.
CREATE TABLE f1w.compensations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES f1w.users(id) ON DELETE RESTRICT,
 withdrawal_id uuid REFERENCES f1w.withdrawals(id) ON DELETE RESTRICT,
 package_id uuid REFERENCES f1w.packages(id) ON DELETE RESTRICT,
 kind text NOT NULL CHECK(kind IN ('early_income','commission')),
 amount_cents f1w.cents NOT NULL CHECK(amount_cents>0),
 remaining_cents f1w.cents NOT NULL CHECK(remaining_cents<=amount_cents),
 release_at timestamptz,
 status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','settled','reconciled')),
 reason text NOT NULL CHECK(length(btrim(reason)) BETWEEN 3 AND 300),
 created_by uuid REFERENCES f1w.users(id) ON DELETE RESTRICT,
 created_at timestamptz NOT NULL DEFAULT now(),
 settled_at timestamptz,
 CHECK((status='open')=(settled_at IS NULL))
);
CREATE INDEX compensations_user_idx ON f1w.compensations(user_id,status);
CREATE INDEX compensations_withdrawal_idx ON f1w.compensations(withdrawal_id);

-- Historico preservado: pausas nao podem ser apagadas e o inicio e imutavel.
CREATE FUNCTION f1w.protect_cycle_pause() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Pausa de ciclo nao pode ser removida'; END IF;
 IF (NEW.id,NEW.scope,NEW.user_id,NEW.starts_at,NEW.reason,NEW.created_by,NEW.created_at) IS DISTINCT FROM
    (OLD.id,OLD.scope,OLD.user_id,OLD.starts_at,OLD.reason,OLD.created_by,OLD.created_at) THEN
   RAISE EXCEPTION 'Registro de pausa imutavel; retome e crie outra';
 END IF;
 IF NEW.ends_at>OLD.ends_at THEN RAISE EXCEPTION 'Pausa nao pode ser ampliada depois de criada'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER cycle_pause_guard BEFORE UPDATE OR DELETE ON f1w.cycle_pauses
 FOR EACH ROW EXECUTE FUNCTION f1w.protect_cycle_pause();

ALTER TABLE f1w.cycle_pauses ENABLE ROW LEVEL SECURITY;
ALTER TABLE f1w.compensations ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON f1w.cycle_pauses,f1w.compensations FROM PUBLIC,anon,authenticated,service_role;
GRANT SELECT,INSERT,UPDATE ON f1w.cycle_pauses TO f1w_app;
GRANT SELECT,INSERT,UPDATE ON f1w.compensations TO f1w_app;
CREATE POLICY backend_access ON f1w.cycle_pauses FOR ALL TO f1w_app USING(true) WITH CHECK(true);
CREATE POLICY backend_access ON f1w.compensations FOR ALL TO f1w_app USING(true) WITH CHECK(true);

INSERT INTO f1w.audit(action,payload) VALUES('operator_cycles_freeze_migration',jsonb_build_object('version',14,'operator',session_user));
INSERT INTO f1w.schema_migrations(version,description) VALUES(14,'Ciclos de 144 h, pausa administrativa e compensacoes');
COMMIT;
