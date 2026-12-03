-- Formula 1 World | baseline 001 | Supabase PostgreSQL 15+
-- Execute o arquivo INTEIRO no SQL Editor. Nao repetir sobre esquema existente.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';
SELECT pg_advisory_xact_lock(hashtextextended('formula1world:baseline',0));
DO $$
BEGIN
  IF current_setting('server_version_num')::int < 150000 THEN
    RAISE EXCEPTION 'PostgreSQL 15+ necessario';
  END IF;
  IF to_regnamespace('f1w') IS NOT NULL THEN
    RAISE EXCEPTION 'Esquema f1w existente: pare e revise; nenhum objeto sera substituido';
  END IF;
  IF to_regclass('auth.users') IS NULL OR to_regprocedure('auth.uid()') IS NULL THEN
    RAISE EXCEPTION 'Supabase Auth necessario';
  END IF;
  IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') OR
     NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') OR
     NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='service_role') THEN
    RAISE EXCEPTION 'Papeis Supabase ausentes';
  END IF;
END $$;
CREATE SCHEMA f1w;
REVOKE ALL ON SCHEMA f1w FROM PUBLIC,anon,authenticated,service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA f1w REVOKE ALL ON TABLES FROM PUBLIC,anon,authenticated,service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA f1w REVOKE ALL ON SEQUENCES FROM PUBLIC,anon,authenticated,service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA f1w REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC,anon,authenticated,service_role;

CREATE DOMAIN f1w.cents AS bigint CHECK (VALUE BETWEEN 0 AND 100000000000);
CREATE DOMAIN f1w.signed_cents AS bigint CHECK (VALUE BETWEEN -100000000000 AND 100000000000);
CREATE DOMAIN f1w.bps AS integer CHECK (VALUE BETWEEN 0 AND 10000);

CREATE TABLE f1w.schema_migrations (
 version integer PRIMARY KEY, description text NOT NULL, installed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE f1w.settings (
 key text PRIMARY KEY, value jsonb NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE f1w.users (
 id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE RESTRICT,
 name text NOT NULL CHECK(length(btrim(name)) BETWEEN 2 AND 100),
 email text NOT NULL CHECK(email=lower(email) AND length(email) BETWEEN 3 AND 200),
 phone text NOT NULL CHECK(length(phone) BETWEEN 8 AND 30),
 role text NOT NULL DEFAULT 'user' CHECK(role IN ('user','admin')),
 referral_code text NOT NULL UNIQUE CHECK(length(referral_code) BETWEEN 1 AND 50),
 parent_id uuid REFERENCES f1w.users(id) ON DELETE RESTRICT,
 cpf text CHECK(cpf ~ '^[0-9]{11}$'),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(parent_id IS DISTINCT FROM id), UNIQUE(email)
);
-- Parent deve existir antes do filho; parent e identidade imutaveis impedem ciclos novos.
CREATE TABLE f1w.products (
 id text PRIMARY KEY, name text NOT NULL CHECK(length(name) BETWEEN 1 AND 100),
 price_cents f1w.cents NOT NULL CHECK(price_cents>0),
 daily_rate_bps f1w.bps NOT NULL,
 discount_bps f1w.bps NOT NULL DEFAULT 0,
 available boolean NOT NULL DEFAULT false
);
CREATE TABLE f1w.charges (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES f1w.users(id) ON DELETE RESTRICT,
 purpose text NOT NULL CHECK(purpose IN ('deposit','purchase')),
 amount_cents f1w.cents NOT NULL CHECK(amount_cents>0),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','failed')),
 product_id text REFERENCES f1w.products(id) ON DELETE RESTRICT,
 product_snapshot jsonb,
 created_at timestamptz NOT NULL DEFAULT now(), expires_at timestamptz NOT NULL,
 confirmed_at timestamptz,
 UNIQUE(id,user_id),
 CHECK(expires_at>created_at),
 CHECK((status='confirmed')=(confirmed_at IS NOT NULL)),
 CHECK((purpose='deposit' AND product_id IS NULL AND product_snapshot IS NULL) OR
       (purpose='purchase' AND product_id IS NOT NULL AND jsonb_typeof(product_snapshot)='object' AND product_snapshot IS NOT NULL))
);
CREATE TABLE f1w.packages (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES f1w.users(id) ON DELETE RESTRICT,
 product_id text NOT NULL REFERENCES f1w.products(id) ON DELETE RESTRICT,
 product_name text NOT NULL,
 price_cents f1w.cents NOT NULL CHECK(price_cents>0),
 paid_cents f1w.cents NOT NULL CHECK(paid_cents>0 AND paid_cents<=price_cents),
 daily_rate_bps f1w.bps NOT NULL, discount_bps f1w.bps NOT NULL,
 cap_cents f1w.cents NOT NULL, earned_cents f1w.cents NOT NULL DEFAULT 0,
 status text NOT NULL DEFAULT 'active' CHECK(status IN ('active','closed')),
 activated_at timestamptz NOT NULL, next_accrual_at timestamptz NOT NULL,
 next_release_at timestamptz NOT NULL,
 payment_source text NOT NULL CHECK(payment_source IN ('purchase','dividends','team','pix')),
 charge_id uuid UNIQUE,
 UNIQUE(id,user_id),
 FOREIGN KEY(charge_id,user_id) REFERENCES f1w.charges(id,user_id) ON DELETE RESTRICT,
 CHECK(cap_cents=price_cents*2 AND earned_cents<=cap_cents),
 CHECK((status='closed')=(earned_cents=cap_cents)),
 CHECK(next_accrual_at>activated_at AND next_release_at>activated_at),
 CHECK((payment_source='pix')=(charge_id IS NOT NULL))
);
CREATE TABLE f1w.ledger (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES f1w.users(id) ON DELETE RESTRICT,
 kind text NOT NULL CHECK(length(kind) BETWEEN 1 AND 100),
 wallet text NOT NULL CHECK(wallet IN ('purchase','dividends','blocked','team','reserved','external_pix')),
 amount_cents f1w.signed_cents NOT NULL CHECK(amount_cents<>0),
 counter_account text NOT NULL CHECK(length(counter_account) BETWEEN 1 AND 100),
 counter_amount_cents f1w.signed_cents NOT NULL,
 event_key text NOT NULL CHECK(length(event_key) BETWEEN 1 AND 500),
 description text NOT NULL CHECK(length(description) BETWEEN 1 AND 1000),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(amount_cents+counter_amount_cents=0),
 UNIQUE(user_id,wallet,kind,event_key)
);
CREATE TABLE f1w.cap_allocations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 package_id uuid NOT NULL REFERENCES f1w.packages(id) ON DELETE RESTRICT,
 kind text NOT NULL CHECK(kind IN ('dividend','direct','unilevel')),
 amount_cents f1w.cents NOT NULL CHECK(amount_cents>0),
 event_key text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(package_id,kind,event_key)
);
CREATE TABLE f1w.accruals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), package_id uuid NOT NULL,
 user_id uuid NOT NULL,
 FOREIGN KEY(package_id,user_id) REFERENCES f1w.packages(id,user_id) ON DELETE RESTRICT,
 amount_cents f1w.cents NOT NULL,
 release_at timestamptz NOT NULL, released boolean NOT NULL DEFAULT false,
 event_key text NOT NULL UNIQUE, created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(release_at>=created_at)
);
CREATE TABLE f1w.commissions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 receiver_id uuid NOT NULL REFERENCES f1w.users(id) ON DELETE RESTRICT,
 source_package_id uuid NOT NULL REFERENCES f1w.packages(id) ON DELETE RESTRICT,
 kind text NOT NULL CHECK(kind IN ('direct','unilevel')),
 level integer NOT NULL,
 requested_cents f1w.cents NOT NULL, paid_cents f1w.cents NOT NULL, lost_cents f1w.cents NOT NULL,
 fraction_numerator integer NOT NULL CHECK(fraction_numerator BETWEEN 0 AND 9999),
 reason text NOT NULL CHECK(reason IN ('unqualified','cap_exhausted','paid')),
 event_key text NOT NULL UNIQUE, created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(requested_cents=paid_cents+lost_cents),
 CHECK((kind='direct' AND level=1) OR (kind='unilevel' AND level BETWEEN 1 AND 6))
);
CREATE TABLE f1w.withdrawals (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES f1w.users(id) ON DELETE RESTRICT,
 wallet text NOT NULL CHECK(wallet IN ('dividends','team')),
 gross_cents f1w.cents NOT NULL CHECK(gross_cents>=2500),
 fee_cents f1w.cents NOT NULL, net_cents f1w.cents NOT NULL CHECK(net_cents>0),
 cpf text NOT NULL CHECK(cpf ~ '^[0-9]{11}$'),
 status text NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','paid','rejected')),
 created_at timestamptz NOT NULL DEFAULT now(), due_at timestamptz NOT NULL,
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(gross_cents=fee_cents+net_cents AND due_at>created_at)
);
CREATE TABLE f1w.codes (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), code text NOT NULL UNIQUE,
 amount_cents f1w.cents NOT NULL CHECK(amount_cents>0),
 max_uses integer NOT NULL CHECK(max_uses BETWEEN 1 AND 1000000),
 expires_at timestamptz NOT NULL, enabled boolean NOT NULL DEFAULT false,
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE f1w.redemptions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 code_id uuid NOT NULL REFERENCES f1w.codes(id) ON DELETE RESTRICT,
 user_id uuid NOT NULL REFERENCES f1w.users(id) ON DELETE RESTRICT,
 amount_cents f1w.cents NOT NULL CHECK(amount_cents>0),
 created_at timestamptz NOT NULL DEFAULT now(), UNIQUE(code_id,user_id)
);
CREATE TABLE f1w.tickets (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 user_id uuid NOT NULL REFERENCES f1w.users(id) ON DELETE RESTRICT,
 subject text NOT NULL CHECK(length(subject) BETWEEN 3 AND 150),
 message text NOT NULL CHECK(length(message) BETWEEN 3 AND 5000),
 status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','closed')),
 reply text CHECK(length(reply)<=5000),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE f1w.audit (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 actor_id uuid REFERENCES f1w.users(id) ON DELETE RESTRICT,
 db_actor text NOT NULL DEFAULT session_user,
 action text NOT NULL, payload jsonb NOT NULL CHECK(jsonb_typeof(payload)='object'),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE f1w.requests (
 user_id uuid NOT NULL REFERENCES f1w.users(id) ON DELETE RESTRICT,
 request_id text NOT NULL CHECK(length(request_id) BETWEEN 1 AND 200),
 action text NOT NULL, payload_hash text NOT NULL CHECK(payload_hash ~ '^[0-9a-f]{64}$'),
 result jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(user_id,request_id)
);
-- Dados do provedor isolados: nenhum hash/token/QR retornado ao cliente por SELECT.
CREATE TABLE f1w.pix_operations (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 charge_id uuid UNIQUE REFERENCES f1w.charges(id) ON DELETE RESTRICT,
 withdrawal_id uuid UNIQUE REFERENCES f1w.withdrawals(id) ON DELETE RESTRICT,
 provider text NOT NULL DEFAULT '2pp' CHECK(provider='2pp'),
 provider_state text NOT NULL DEFAULT 'new' CHECK(provider_state IN ('new','submitting','submitted','unknown','completed','failed')),
 transaction_id text CHECK(length(transaction_id) BETWEEN 1 AND 200),
 callback_token_hash text CHECK(callback_token_hash ~ '^[0-9a-f]{64}$'),
 provider_error_code text, provider_status text,
 retry_after timestamptz, qr_code text, payment_url text,
 updated_at timestamptz NOT NULL DEFAULT now(),
 CHECK(num_nonnulls(charge_id,withdrawal_id)=1),
 CHECK(payment_url IS NULL OR (payment_url ~ '^https://[a-zA-Z0-9.-]+(:[0-9]+)?(/|[?]|$)' AND payment_url !~ '[@[:space:]]' AND length(payment_url)<=4000)),
 CHECK(provider_state='new' OR callback_token_hash IS NOT NULL),
 CHECK(provider_state<>'completed' OR transaction_id IS NOT NULL),
 UNIQUE(provider,transaction_id), UNIQUE(id,transaction_id)
);
CREATE TABLE f1w.provider_events (
 event_key text PRIMARY KEY CHECK(length(event_key) BETWEEN 1 AND 500),
 operation_id uuid NOT NULL, transaction_id text NOT NULL,
 FOREIGN KEY(operation_id,transaction_id) REFERENCES f1w.pix_operations(id,transaction_id) ON DELETE RESTRICT,
 amount_cents f1w.cents NOT NULL,
 status text NOT NULL CHECK(status IN ('COMPLETED','FAILED')),
 created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX users_parent_idx ON f1w.users(parent_id);
CREATE INDEX charges_user_idx ON f1w.charges(user_id,created_at DESC);
CREATE INDEX charges_product_idx ON f1w.charges(product_id);
CREATE INDEX charges_pending_idx ON f1w.charges(expires_at) WHERE status='pending';
CREATE INDEX packages_user_idx ON f1w.packages(user_id,status,price_cents,activated_at,id);
CREATE INDEX packages_product_idx ON f1w.packages(product_id);
CREATE INDEX packages_due_idx ON f1w.packages(next_accrual_at,id) WHERE status='active';
CREATE INDEX ledger_user_idx ON f1w.ledger(user_id,wallet,created_at DESC,id);
CREATE INDEX accruals_package_idx ON f1w.accruals(package_id,user_id);
CREATE INDEX accruals_user_idx ON f1w.accruals(user_id);
CREATE INDEX accruals_due_idx ON f1w.accruals(release_at,id) WHERE NOT released;
CREATE INDEX commissions_receiver_idx ON f1w.commissions(receiver_id,created_at DESC);
CREATE INDEX commissions_source_idx ON f1w.commissions(source_package_id);
CREATE INDEX withdrawals_user_idx ON f1w.withdrawals(user_id,created_at DESC);
CREATE INDEX withdrawals_due_idx ON f1w.withdrawals(due_at) WHERE status='pending';
CREATE INDEX redemptions_user_idx ON f1w.redemptions(user_id);
CREATE INDEX tickets_user_idx ON f1w.tickets(user_id,created_at DESC);
CREATE INDEX audit_actor_idx ON f1w.audit(actor_id,created_at DESC);
CREATE INDEX provider_events_operation_idx ON f1w.provider_events(operation_id,transaction_id);

CREATE FUNCTION f1w.reject_mutation() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN RAISE EXCEPTION 'append-only: %.% % bloqueado',TG_TABLE_SCHEMA,TG_TABLE_NAME,TG_OP; END $$;
CREATE FUNCTION f1w.protect_user() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF (NEW.id,NEW.parent_id,NEW.referral_code,NEW.created_at) IS DISTINCT FROM
    (OLD.id,OLD.parent_id,OLD.referral_code,OLD.created_at) THEN
   RAISE EXCEPTION 'Identidade e indicador imutaveis';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER user_identity BEFORE UPDATE ON f1w.users FOR EACH ROW EXECUTE FUNCTION f1w.protect_user();
CREATE FUNCTION f1w.require_existing_parent() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF NEW.parent_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM f1w.users WHERE id=NEW.parent_id) THEN
   RAISE EXCEPTION 'Indicador deve existir antes do cadastro';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER user_parent BEFORE INSERT ON f1w.users FOR EACH ROW EXECUTE FUNCTION f1w.require_existing_parent();
CREATE FUNCTION f1w.protect_package() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF (to_jsonb(NEW)-ARRAY['earned_cents','status','next_accrual_at','next_release_at']) IS DISTINCT FROM
    (to_jsonb(OLD)-ARRAY['earned_cents','status','next_accrual_at','next_release_at']) THEN
   RAISE EXCEPTION 'Snapshot de aquisicao imutavel';
 END IF;
 IF NEW.earned_cents<OLD.earned_cents OR (OLD.status='closed' AND NEW.status<>OLD.status) THEN
   RAISE EXCEPTION 'Teto consumido nao pode ser restaurado';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER package_snapshot BEFORE UPDATE ON f1w.packages FOR EACH ROW EXECUTE FUNCTION f1w.protect_package();
CREATE FUNCTION f1w.protect_payment() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE mutable text[];
BEGIN
 mutable := CASE TG_TABLE_NAME WHEN 'charges' THEN ARRAY['status','confirmed_at'] ELSE ARRAY['status','updated_at'] END;
 IF (to_jsonb(NEW)-mutable) IS DISTINCT FROM (to_jsonb(OLD)-mutable) THEN
   RAISE EXCEPTION 'Pedido financeiro imutavel';
 END IF;
 IF OLD.status<>'pending' AND NEW.status<>OLD.status THEN
   RAISE EXCEPTION 'Estado final exige conciliacao, nao sobrescrita';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER charge_state BEFORE UPDATE ON f1w.charges FOR EACH ROW EXECUTE FUNCTION f1w.protect_payment();
CREATE TRIGGER withdrawal_state BEFORE UPDATE ON f1w.withdrawals FOR EACH ROW EXECUTE FUNCTION f1w.protect_payment();
CREATE FUNCTION f1w.protect_pix() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF TG_OP='INSERT' THEN
   IF NEW.provider_state<>'new' OR NEW.transaction_id IS NOT NULL THEN
     RAISE EXCEPTION 'Operacao deve iniciar em new, sem transacao';
   END IF;
 ELSE
   IF (NEW.id,NEW.charge_id,NEW.withdrawal_id,NEW.provider) IS DISTINCT FROM
      (OLD.id,OLD.charge_id,OLD.withdrawal_id,OLD.provider) OR
      (OLD.transaction_id IS NOT NULL AND NEW.transaction_id IS DISTINCT FROM OLD.transaction_id) OR
      (OLD.callback_token_hash IS NOT NULL AND NEW.callback_token_hash IS DISTINCT FROM OLD.callback_token_hash) THEN
     RAISE EXCEPTION 'Vinculo Pix imutavel';
   END IF;
   IF NOT (NEW.provider_state=OLD.provider_state OR
     (OLD.provider_state='new' AND NEW.provider_state='submitting') OR
     (OLD.provider_state IN ('submitting','submitted','unknown') AND NEW.provider_state IN ('submitted','unknown','completed','failed'))) THEN
     RAISE EXCEPTION 'Transicao Pix invalida; unknown nao permite novo envio';
   END IF;
   IF OLD.provider_state IN ('completed','failed') AND NEW IS DISTINCT FROM OLD THEN
     RAISE EXCEPTION 'Resultado Pix final imutavel';
   END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER pix_state BEFORE INSERT OR UPDATE ON f1w.pix_operations FOR EACH ROW EXECUTE FUNCTION f1w.protect_pix();
CREATE FUNCTION f1w.check_provider_event() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE op f1w.pix_operations; expected bigint;
BEGIN
 SELECT * INTO STRICT op FROM f1w.pix_operations WHERE id=NEW.operation_id FOR UPDATE;
 IF op.charge_id IS NOT NULL THEN
   SELECT amount_cents INTO expected FROM f1w.charges WHERE id=op.charge_id;
 ELSE
   SELECT net_cents INTO expected FROM f1w.withdrawals WHERE id=op.withdrawal_id;
 END IF;
 IF NEW.amount_cents<>expected THEN RAISE EXCEPTION 'Valor Pix divergente'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER provider_event_amount BEFORE INSERT ON f1w.provider_events FOR EACH ROW EXECUTE FUNCTION f1w.check_provider_event();
-- Serializa escritores por usuario. Validacao diferida permite transferencias atomicas.
CREATE FUNCTION f1w.lock_wallet_owner() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 PERFORM 1 FROM f1w.users WHERE id=NEW.user_id FOR UPDATE;
 RETURN NEW;
END $$;
CREATE TRIGGER wallet_owner_lock BEFORE INSERT ON f1w.ledger FOR EACH ROW EXECUTE FUNCTION f1w.lock_wallet_owner();
CREATE FUNCTION f1w.check_wallet_balance() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF NEW.wallet<>'external_pix' AND
    (SELECT coalesce(sum(amount_cents),0) FROM f1w.ledger WHERE user_id=NEW.user_id AND wallet=NEW.wallet)<0 THEN
   RAISE EXCEPTION 'Saldo negativo: %',NEW.wallet;
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER wallet_nonnegative AFTER INSERT ON f1w.ledger
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION f1w.check_wallet_balance();
CREATE FUNCTION f1w.lock_cap() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 PERFORM 1 FROM f1w.packages WHERE id=NEW.package_id FOR UPDATE;
 RETURN NEW;
END $$;
CREATE TRIGGER cap_lock BEFORE INSERT ON f1w.cap_allocations FOR EACH ROW EXECUTE FUNCTION f1w.lock_cap();
CREATE FUNCTION f1w.check_cap() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE pid uuid; earned bigint; allocated numeric;
BEGIN
 IF TG_TABLE_NAME='packages' THEN pid:=NEW.id; ELSE pid:=NEW.package_id; END IF;
 SELECT earned_cents INTO STRICT earned FROM f1w.packages WHERE id=pid;
 SELECT coalesce(sum(amount_cents),0) INTO allocated FROM f1w.cap_allocations WHERE package_id=pid;
 IF earned<>allocated THEN RAISE EXCEPTION 'Teto divergente das alocacoes: %',pid; END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER package_cap_sum AFTER INSERT OR UPDATE ON f1w.packages
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION f1w.check_cap();
CREATE CONSTRAINT TRIGGER allocation_cap_sum AFTER INSERT ON f1w.cap_allocations
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION f1w.check_cap();
CREATE FUNCTION f1w.protect_accrual() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF (to_jsonb(NEW)-'released') IS DISTINCT FROM (to_jsonb(OLD)-'released') OR
    (OLD.released AND NOT NEW.released) THEN RAISE EXCEPTION 'Apuracao imutavel, liberacao monotona'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER accrual_release BEFORE UPDATE ON f1w.accruals FOR EACH ROW EXECUTE FUNCTION f1w.protect_accrual();
CREATE FUNCTION f1w.guard_redemption() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
DECLARE c f1w.codes;
BEGIN
 SELECT * INTO STRICT c FROM f1w.codes WHERE id=NEW.code_id FOR UPDATE;
 IF NOT c.enabled OR NEW.created_at>=c.expires_at OR NEW.amount_cents<>c.amount_cents OR
    (SELECT count(*) FROM f1w.redemptions WHERE code_id=c.id)>=c.max_uses THEN
   RAISE EXCEPTION 'Codigo desabilitado, expirado, divergente ou esgotado';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER redemption_capacity BEFORE INSERT ON f1w.redemptions FOR EACH ROW EXECUTE FUNCTION f1w.guard_redemption();
CREATE FUNCTION f1w.guard_code_limit() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF NEW.max_uses<(SELECT count(*) FROM f1w.redemptions WHERE code_id=NEW.id) THEN
   RAISE EXCEPTION 'Limite inferior aos resgates existentes';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER code_capacity BEFORE UPDATE ON f1w.codes FOR EACH ROW EXECUTE FUNCTION f1w.guard_code_limit();
-- Registro sem valores/segredos/CPF/payload de negocio.
CREATE FUNCTION f1w.record_change() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
 INSERT INTO f1w.audit(action,payload) VALUES
   (TG_TABLE_NAME||':'||TG_OP,jsonb_build_object('id',to_jsonb(NEW)->>'id','db_role',current_setting('role',true)));
 RETURN NEW;
END $$;
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['ledger','audit','cap_allocations','commissions','redemptions','requests','provider_events','schema_migrations'] LOOP
   EXECUTE format('CREATE TRIGGER immutable_rows BEFORE UPDATE OR DELETE ON f1w.%I FOR EACH ROW EXECUTE FUNCTION f1w.reject_mutation()',t);
   EXECUTE format('CREATE TRIGGER immutable_truncate BEFORE TRUNCATE ON f1w.%I FOR EACH STATEMENT EXECUTE FUNCTION f1w.reject_mutation()',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['users','products','charges','packages','ledger','cap_allocations','accruals','commissions','withdrawals','codes','redemptions','tickets','requests','pix_operations','provider_events','settings'] LOOP
   EXECUTE format('CREATE TRIGGER audit_change AFTER INSERT OR UPDATE ON f1w.%I FOR EACH ROW EXECUTE FUNCTION f1w.record_change()',t);
   -- Historico preservado; correcao por evento/migration revisada, nao exclusao.
   IF t NOT IN ('ledger','cap_allocations','commissions','redemptions','requests','provider_events') THEN
     EXECUTE format('CREATE TRIGGER preserve_rows BEFORE DELETE ON f1w.%I FOR EACH ROW EXECUTE FUNCTION f1w.reject_mutation()',t);
     EXECUTE format('CREATE TRIGGER preserve_truncate BEFORE TRUNCATE ON f1w.%I FOR EACH STATEMENT EXECUTE FUNCTION f1w.reject_mutation()',t);
   END IF;
 END LOOP;
 FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='f1w' LOOP
   EXECUTE format('ALTER TABLE f1w.%I ENABLE ROW LEVEL SECURITY',t);
   EXECUTE format('REVOKE ALL ON f1w.%I FROM PUBLIC,anon,authenticated,service_role',t);
 END LOOP;
END $$;
-- Leitura propria, inclusive para futura conexao usando JWT validado.
-- f1w NAO deve ser incluido nos schemas expostos na Data API.
GRANT USAGE ON SCHEMA f1w TO authenticated;
GRANT USAGE ON TYPE f1w.cents,f1w.signed_cents,f1w.bps TO authenticated;
GRANT SELECT ON f1w.products,f1w.packages,f1w.ledger,f1w.accruals,f1w.commissions,f1w.tickets TO authenticated;
GRANT SELECT(id,name,email,phone,role,referral_code,parent_id,created_at) ON f1w.users TO authenticated;
GRANT SELECT(id,user_id,purpose,amount_cents,status,created_at,expires_at,confirmed_at) ON f1w.charges TO authenticated;
GRANT SELECT(id,user_id,wallet,gross_cents,fee_cents,net_cents,status,created_at,due_at,updated_at) ON f1w.withdrawals TO authenticated;
CREATE POLICY catalog_read ON f1w.products FOR SELECT TO authenticated USING(true);
CREATE POLICY own_user ON f1w.users FOR SELECT TO authenticated USING(id=(SELECT auth.uid()));
CREATE POLICY own_packages ON f1w.packages FOR SELECT TO authenticated USING(user_id=(SELECT auth.uid()));
CREATE POLICY own_ledger ON f1w.ledger FOR SELECT TO authenticated USING(user_id=(SELECT auth.uid()));
CREATE POLICY own_accruals ON f1w.accruals FOR SELECT TO authenticated USING(user_id=(SELECT auth.uid()));
CREATE POLICY own_commissions ON f1w.commissions FOR SELECT TO authenticated USING(receiver_id=(SELECT auth.uid()));
CREATE POLICY own_charges ON f1w.charges FOR SELECT TO authenticated USING(user_id=(SELECT auth.uid()));
CREATE POLICY own_withdrawals ON f1w.withdrawals FOR SELECT TO authenticated USING(user_id=(SELECT auth.uid()));
CREATE POLICY own_tickets ON f1w.tickets FOR SELECT TO authenticated USING(user_id=(SELECT auth.uid()));
REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA f1w FROM PUBLIC,anon,authenticated,service_role;
INSERT INTO f1w.schema_migrations(version,description) VALUES(1,'Baseline privada: estrutura, integridade e leitura propria');
COMMIT;
