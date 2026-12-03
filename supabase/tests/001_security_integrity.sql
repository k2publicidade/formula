-- SOMENTE Supabase local/descartavel, como owner. Nunca necessario em projeto real.
-- Fixtures sinteticas revertidas no final. Executar arquivo INTEIRO.
BEGIN;
INSERT INTO auth.users(id,email) VALUES
 ('11111111-1111-4111-8111-111111111111','fixture-a@example.invalid'),
 ('22222222-2222-4222-8222-222222222222','fixture-b@example.invalid');
INSERT INTO f1w.users(id,name,email,phone,referral_code) VALUES
 ('11111111-1111-4111-8111-111111111111','Fixture A','fixture-a@example.invalid','00000000000','fixture-a'),
 ('22222222-2222-4222-8222-222222222222','Fixture B','fixture-b@example.invalid','00000000000','fixture-b');
INSERT INTO f1w.ledger(id,user_id,kind,wallet,amount_cents,counter_account,counter_amount_cents,event_key,description) VALUES
 ('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111','test','purchase',100,'test',-100,'fixture-credit','fixture'),
 ('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','22222222-2222-4222-8222-222222222222','test','purchase',200,'test',-200,'fixture-credit','fixture');
SET CONSTRAINTS ALL IMMEDIATE;
DO $$ BEGIN
 BEGIN
   UPDATE f1w.ledger SET description='changed' WHERE id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
   RAISE EXCEPTION 'FAIL ledger update';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'append-only:%' THEN RAISE; END IF; END;
 BEGIN
   DELETE FROM f1w.ledger WHERE id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
   RAISE EXCEPTION 'FAIL ledger delete';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'append-only:%' THEN RAISE; END IF; END;
 BEGIN
   TRUNCATE f1w.audit;
   RAISE EXCEPTION 'FAIL audit truncate';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'append-only:%' THEN RAISE; END IF; END;
 BEGIN
   UPDATE f1w.audit SET action='changed';
   RAISE EXCEPTION 'FAIL audit update';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'append-only:%' THEN RAISE; END IF; END;
 BEGIN
   INSERT INTO f1w.ledger(user_id,kind,wallet,amount_cents,counter_account,counter_amount_cents,event_key,description)
   VALUES('11111111-1111-4111-8111-111111111111','test','purchase',100,'test',-100,'fixture-credit','duplicate');
   RAISE EXCEPTION 'FAIL duplicate ledger';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
   INSERT INTO f1w.ledger(user_id,kind,wallet,amount_cents,counter_account,counter_amount_cents,event_key,description)
   VALUES('11111111-1111-4111-8111-111111111111','test','purchase',-101,'test',101,'fixture-negative','negative');
   RAISE EXCEPTION 'FAIL negative balance';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Saldo negativo:%' THEN RAISE; END IF; END;
 BEGIN
   INSERT INTO f1w.ledger(user_id,kind,wallet,amount_cents,counter_account,counter_amount_cents,event_key,description)
   VALUES('11111111-1111-4111-8111-111111111111','test','purchase',100,'test',-99,'fixture-unbalanced','unbalanced');
   RAISE EXCEPTION 'FAIL unbalanced';
 EXCEPTION WHEN check_violation THEN NULL; END;
 BEGIN
   UPDATE f1w.users SET parent_id=id WHERE id='11111111-1111-4111-8111-111111111111';
   RAISE EXCEPTION 'FAIL parent mutable';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Identidade e indicador imutaveis' THEN RAISE; END IF; END;
END $$;
INSERT INTO f1w.packages(id,user_id,product_id,product_name,price_cents,paid_cents,daily_rate_bps,discount_bps,cap_cents,activated_at,next_accrual_at,next_release_at,payment_source)
 VALUES('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','11111111-1111-4111-8111-111111111111','alpine','Alpine',4000,4000,260,0,8000,now(),now()+interval '1 day',now()+interval '5 days','purchase');
DO $$ BEGIN
 BEGIN
   UPDATE f1w.packages SET earned_cents=1 WHERE id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
   RAISE EXCEPTION 'FAIL cap sum';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Teto divergente%' THEN RAISE; END IF; END;
 BEGIN
   UPDATE f1w.packages SET price_cents=5000,cap_cents=10000 WHERE id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
   RAISE EXCEPTION 'FAIL snapshot';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Snapshot de aquisicao imutavel' THEN RAISE; END IF; END;
 BEGIN
   INSERT INTO f1w.requests(user_id,request_id,action,payload_hash,result) VALUES
    ('11111111-1111-4111-8111-111111111111','fixture-request','test',repeat('a',64),'{}'),
    ('11111111-1111-4111-8111-111111111111','fixture-request','test',repeat('b',64),'{}');
   RAISE EXCEPTION 'FAIL request duplicate';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
   INSERT INTO f1w.charges(user_id,purpose,amount_cents,expires_at) VALUES
    ('99999999-9999-4999-8999-999999999999','deposit',100,now()+interval '1 hour');
   RAISE EXCEPTION 'FAIL FK';
 EXCEPTION WHEN foreign_key_violation THEN NULL; END;
 BEGIN
   INSERT INTO f1w.charges(user_id,purpose,amount_cents,expires_at) VALUES
    ('11111111-1111-4111-8111-111111111111','deposit',-1,now()+interval '1 hour');
   RAISE EXCEPTION 'FAIL money domain';
 EXCEPTION WHEN check_violation THEN NULL; END;
END $$;
INSERT INTO f1w.codes(id,code,amount_cents,max_uses,expires_at,enabled)
 VALUES('ffffffff-ffff-4fff-8fff-ffffffffffff','FIXTURE',100,1,now()+interval '1 hour',true);
INSERT INTO f1w.redemptions(code_id,user_id,amount_cents)
 VALUES('ffffffff-ffff-4fff-8fff-ffffffffffff','11111111-1111-4111-8111-111111111111',100);
DO $$ BEGIN
 BEGIN
   INSERT INTO f1w.redemptions(code_id,user_id,amount_cents)
    VALUES('ffffffff-ffff-4fff-8fff-ffffffffffff','22222222-2222-4222-8222-222222222222',100);
   RAISE EXCEPTION 'FAIL redemption limit';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Codigo desabilitado%' THEN RAISE; END IF; END;
END $$;
INSERT INTO f1w.charges(id,user_id,purpose,amount_cents,expires_at) VALUES
 ('cccccccc-cccc-4ccc-8ccc-cccccccccccc','11111111-1111-4111-8111-111111111111','deposit',100,now()+interval '1 hour');
INSERT INTO f1w.pix_operations(id,charge_id) VALUES
 ('dddddddd-dddd-4ddd-8ddd-dddddddddddd','cccccccc-cccc-4ccc-8ccc-cccccccccccc');
UPDATE f1w.pix_operations SET provider_state='submitting',callback_token_hash=repeat('a',64) WHERE id='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
UPDATE f1w.pix_operations SET provider_state='unknown' WHERE id='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
DO $$ BEGIN
 BEGIN
   UPDATE f1w.pix_operations SET provider_state='submitting' WHERE id='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
   RAISE EXCEPTION 'FAIL unknown retry';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Transicao Pix invalida%' THEN RAISE; END IF; END;
END $$;
UPDATE f1w.pix_operations SET provider_state='submitted',transaction_id='fixture-transaction' WHERE id='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
INSERT INTO f1w.provider_events(event_key,operation_id,transaction_id,amount_cents,status) VALUES
 ('fixture-event','dddddddd-dddd-4ddd-8ddd-dddddddddddd','fixture-transaction',100,'COMPLETED');
DO $$ BEGIN
 BEGIN
   INSERT INTO f1w.provider_events(event_key,operation_id,transaction_id,amount_cents,status) VALUES
   ('fixture-event','dddddddd-dddd-4ddd-8ddd-dddddddddddd','fixture-transaction',100,'COMPLETED');
   RAISE EXCEPTION 'FAIL duplicate provider event';
 EXCEPTION WHEN unique_violation THEN NULL; END;
 BEGIN
   INSERT INTO f1w.provider_events(event_key,operation_id,transaction_id,amount_cents,status) VALUES
   ('fixture-wrong','dddddddd-dddd-4ddd-8ddd-dddddddddddd','fixture-transaction',101,'COMPLETED');
   RAISE EXCEPTION 'FAIL amount mismatch';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM<>'Valor Pix divergente' THEN RAISE; END IF; END;
END $$;
UPDATE f1w.pix_operations SET provider_state='completed' WHERE id='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
UPDATE f1w.charges SET status='confirmed',confirmed_at=now() WHERE id='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
DO $$ BEGIN
 BEGIN
   UPDATE f1w.charges SET status='failed',confirmed_at=NULL WHERE id='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
   RAISE EXCEPTION 'FAIL terminal charge';
 EXCEPTION WHEN raise_exception THEN IF SQLERRM NOT LIKE 'Estado final exige%' THEN RAISE; END IF; END;
END $$;
-- Isolamento de dois usuarios. JWT simulado exclusivamente nesta transacao local.
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',true);
DO $$ BEGIN
 IF (SELECT count(*) FROM f1w.users)<>1 OR
    (SELECT count(*) FROM f1w.ledger)<>1 OR
    (SELECT sum(amount_cents) FROM f1w.ledger)<>100 THEN
   RAISE EXCEPTION 'FAIL RLS isolamento';
 END IF;
 BEGIN
   INSERT INTO f1w.products(id,name,price_cents,daily_rate_bps) VALUES('forbidden','Forbidden',1,1);
   RAISE EXCEPTION 'FAIL client write';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
   UPDATE f1w.users SET role='admin' WHERE id='11111111-1111-4111-8111-111111111111';
   RAISE EXCEPTION 'FAIL self promotion';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
   PERFORM cpf FROM f1w.users;
   RAISE EXCEPTION 'FAIL CPF exposed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
 BEGIN
   PERFORM * FROM f1w.pix_operations;
   RAISE EXCEPTION 'FAIL provider exposed';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SELECT set_config('request.jwt.claim.sub','',true);
DO $$ BEGIN
 IF (SELECT count(*) FROM f1w.ledger)<>0 THEN RAISE EXCEPTION 'FAIL missing uid'; END IF;
END $$;
SET LOCAL ROLE anon;
DO $$ BEGIN
 BEGIN
   PERFORM * FROM f1w.products;
   RAISE EXCEPTION 'FAIL anon';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
SET LOCAL ROLE service_role;
DO $$ BEGIN
 BEGIN
   PERFORM * FROM f1w.ledger;
   RAISE EXCEPTION 'FAIL service_role privileges';
 EXCEPTION WHEN insufficient_privilege THEN NULL; END;
END $$;
RESET ROLE;
SELECT 'PASS: assertions finalizadas; fixtures serao revertidas' AS result;
ROLLBACK;
