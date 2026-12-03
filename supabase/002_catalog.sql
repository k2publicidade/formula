-- Seeds apenas do catalogo. Nao importa usuarios, saldos ou eventos simulados.
BEGIN;
SET LOCAL lock_timeout='5s';
SELECT pg_advisory_xact_lock(hashtextextended('formula1world:baseline',0));
DO $$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM f1w.schema_migrations WHERE version=1) OR
    EXISTS(SELECT 1 FROM f1w.schema_migrations WHERE version=2) OR
    EXISTS(SELECT 1 FROM f1w.products) OR EXISTS(SELECT 1 FROM f1w.settings) THEN
   RAISE EXCEPTION 'Baseline ausente, seed ja instalado ou dados conflitantes; pare e revise';
 END IF;
END $$;
INSERT INTO f1w.products(id,name,price_cents,daily_rate_bps,discount_bps,available) VALUES
 ('alpine','Alpine',4000,260,0,false),
 ('audi','Audi',8000,280,0,false),
 ('williams','Williams',16000,300,0,false),
 ('aston-martin','Aston Martin',32000,320,0,false),
 ('red-bull','Red Bull Racing',64000,340,0,false),
 ('mercedes','Mercedes',128000,360,0,false),
 ('mclaren','McLaren',256000,380,0,false),
 ('ferrari','Ferrari',512000,400,0,false);
INSERT INTO f1w.settings(key,value) VALUES
 ('installation', '{"application_version":"0.2.1","purpose":"structure_only","live_pix_enabled":false,"payouts_enabled":false,"business_rules_approved":false}'::jsonb);
INSERT INTO f1w.schema_migrations(version,description) VALUES(2,'Catalogo de oito produtos; indisponiveis ate integracao e aceite');
COMMIT;
