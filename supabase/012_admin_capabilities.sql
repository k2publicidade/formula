BEGIN;
SELECT f1w.begin_domain_operation();

-- Troca de indicador pelo painel. A 001 congela parent_id no trigger
-- f1w.protect_user(); a mudanca continua proibida para o papel da aplicacao e
-- so acontece pela funcao SECURITY DEFINER abaixo, que valida ator, ciclo e
-- registra auditoria. O trigger libera apenas quando quem executa nao e o
-- proprio f1w_app (contexto do definer).
CREATE OR REPLACE FUNCTION f1w.protect_user() RETURNS trigger LANGUAGE plpgsql SET search_path='' AS $$
BEGIN
 IF (NEW.id,NEW.referral_code,NEW.created_at) IS DISTINCT FROM (OLD.id,OLD.referral_code,OLD.created_at) THEN
   RAISE EXCEPTION 'Identidade imutavel';
 END IF;
 IF NEW.parent_id IS DISTINCT FROM OLD.parent_id AND current_user IN ('f1w_app','anon','authenticated') THEN
   RAISE EXCEPTION 'Indicador so muda pela funcao administrativa';
 END IF;
 RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION f1w.admin_change_sponsor(target_user uuid, new_parent uuid, actor uuid, reason text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
DECLARE
 before uuid;
 cycle boolean;
BEGIN
 IF NOT EXISTS (SELECT 1 FROM f1w.users WHERE id=actor AND role='admin') THEN
   RAISE EXCEPTION 'Ator administrativo necessario' USING ERRCODE='42501';
 END IF;
 IF coalesce(length(btrim(reason)),0) < 3 THEN
   RAISE EXCEPTION 'Informe o motivo da troca' USING ERRCODE='22023';
 END IF;
 SELECT parent_id INTO before FROM f1w.users WHERE id=target_user;
 IF NOT FOUND THEN
   RAISE EXCEPTION 'Conta nao encontrada' USING ERRCODE='P0002';
 END IF;
 IF new_parent IS NOT NULL THEN
   IF new_parent = target_user THEN
     RAISE EXCEPTION 'Ciclo na rede' USING ERRCODE='23514';
   END IF;
   IF NOT EXISTS (SELECT 1 FROM f1w.users WHERE id=new_parent) THEN
     RAISE EXCEPTION 'Indicador inexistente' USING ERRCODE='P0002';
   END IF;
   WITH RECURSIVE up(id) AS (
     SELECT new_parent
     UNION ALL
     SELECT u.parent_id FROM f1w.users u JOIN up ON u.id=up.id WHERE u.parent_id IS NOT NULL
   ) SELECT EXISTS(SELECT 1 FROM up WHERE id=target_user) INTO cycle;
   IF cycle THEN
     RAISE EXCEPTION 'Ciclo na rede' USING ERRCODE='23514';
   END IF;
 END IF;
 UPDATE f1w.users SET parent_id=new_parent WHERE id=target_user;
 INSERT INTO f1w.audit(actor_id,action,payload) VALUES(actor,'user_sponsor_changed',
   jsonb_build_object('subject_user_id',target_user,'before',before,'after',new_parent,'reason',btrim(reason),'operator',session_user));
 RETURN jsonb_build_object('ok',true,'before',before,'after',new_parent);
END $$;

-- Recupera o grant de INSERT com cpf em bancos que receberam a 004 antes dele.
GRANT INSERT(id,name,email,phone,referral_code,parent_id,created_at,cpf) ON f1w.users TO f1w_app;
REVOKE ALL ON FUNCTION f1w.admin_change_sponsor(uuid,uuid,uuid,text) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION f1w.admin_change_sponsor(uuid,uuid,uuid,text) TO f1w_app;

INSERT INTO f1w.audit(action,payload)
SELECT 'operator_admin_capabilities_migration', jsonb_build_object('version',12,'operator',session_user)
WHERE NOT EXISTS (SELECT 1 FROM f1w.schema_migrations WHERE version=12);

INSERT INTO f1w.schema_migrations(version,description)
VALUES(12,'Troca de indicador pela funcao administrativa e cadastro por CPF com grant completo')
ON CONFLICT (version) DO NOTHING;

COMMIT;
