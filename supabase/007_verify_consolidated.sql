SELECT version,description FROM f1w.schema_migrations ORDER BY version;
SELECT id,name,price_cents,daily_rate_bps,available FROM f1w.products WHERE id LIKE 'f1w-%' ORDER BY price_cents;
SELECT key,value FROM f1w.settings WHERE key IN ('ruleset','unilevel_bps','runtime_mode') ORDER BY key;
-- ZERO: itens antigos ainda disponiveis.
SELECT id FROM f1w.products WHERE id NOT LIKE 'f1w-%' AND available;
-- ZERO: papel da aplicacao com poderes administrativos no banco.
SELECT rolname FROM pg_roles WHERE rolname='f1w_app' AND (rolsuper OR rolbypassrls OR rolcreaterole);
