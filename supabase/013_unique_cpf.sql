BEGIN;
SELECT f1w.begin_domain_operation();

-- Um CPF por conta.
-- A 001 deixa f1w.users.cpf sem unicidade. O cadastro pelo Auth usa o e-mail
-- sintetico <cpf>@f1world.online, mas o primeiro saque e o painel administrativo
-- gravam o CPF por UPDATE e podiam repetir o mesmo documento em varias contas.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM f1w.schema_migrations WHERE version=12) THEN
    RAISE EXCEPTION 'A migration 013 requer a 012 instalada';
  END IF;
  IF EXISTS (SELECT 1 FROM f1w.schema_migrations WHERE version=13) THEN
    RAISE EXCEPTION 'Migration 013 ja instalada';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION f1w.protect_unique_cpf() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path='' AS $$
BEGIN
  IF NEW.cpf IS NULL THEN
    RETURN NEW;
  END IF;
  IF EXISTS (SELECT 1 FROM f1w.users u WHERE u.cpf=NEW.cpf AND u.id IS DISTINCT FROM NEW.id) THEN
    RAISE EXCEPTION 'CPF ja cadastrado em outra conta' USING ERRCODE='23505';
  END IF;
  RETURN NEW;
END $$;

DROP TRIGGER IF EXISTS users_unique_cpf ON f1w.users;
CREATE TRIGGER users_unique_cpf BEFORE INSERT OR UPDATE OF cpf ON f1w.users
FOR EACH ROW EXECUTE FUNCTION f1w.protect_unique_cpf();
REVOKE ALL ON FUNCTION f1w.protect_unique_cpf() FROM PUBLIC,anon,authenticated,service_role;

-- O indice e a barreira contra duas gravacoes simultaneas. Ele so pode ser
-- criado quando a base nao tem repeticao: listamos as pendencias na auditoria
-- para o operador corrigir pelo painel (Usuarios > Editar > CPF) e reaplicar.
DO $$
DECLARE duplicates text;
BEGIN
  SELECT string_agg(cpf || ' (' || total || ' contas)', ', ') INTO duplicates FROM (
    SELECT cpf, count(*) AS total FROM f1w.users WHERE cpf IS NOT NULL GROUP BY cpf HAVING count(*) > 1
  ) repeated;
  IF duplicates IS NULL THEN
    EXECUTE 'CREATE UNIQUE INDEX IF NOT EXISTS users_cpf_unique ON f1w.users(cpf) WHERE cpf IS NOT NULL';
  ELSE
    INSERT INTO f1w.audit(action,payload)
    VALUES('operator_cpf_duplicates_found',jsonb_build_object('version',13,'duplicates',duplicates));
    RAISE WARNING 'CPF repetido em mais de uma conta: %. Corrija os cadastros pelo painel e recrie o indice users_cpf_unique.', duplicates;
  END IF;
END $$;

INSERT INTO f1w.audit(action,payload)
SELECT 'operator_unique_cpf_migration', jsonb_build_object('version',13,'operator',session_user)
WHERE NOT EXISTS (SELECT 1 FROM f1w.schema_migrations WHERE version=13);

INSERT INTO f1w.schema_migrations(version,description)
VALUES(13,'Um CPF por conta: trigger e indice unico parcial em f1w.users')
ON CONFLICT (version) DO NOTHING;

COMMIT;
