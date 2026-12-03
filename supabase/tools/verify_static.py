"""Verificacoes estaticas, sem conexao SQL ou dependencia externa.
Nao e parser PostgreSQL nem execucao de migrations/triggers/RLS.
"""
from pathlib import Path
import hashlib
import json
import re

base = Path(__file__).resolve().parents[1]
project = base.parent
source_paths = [
    'app/package.json', 'app/lib/engine.js', 'app/lib/auth.js', 'app/server.js',
    'app/CONTRACT.md', 'app/DECISOES_HOMOLOGACAO.md', 'app/INTEGRACAO_2PP.md',
    'AUDITORIA_IMPLEMENTACAO.md', 'AUDITORIA_REQUISITOS.md',
    'app/CORRECAO_AUDITORIA_v0.2.1.md', 'DECISOES_PENDENTES.md',
    'app/lib/engine-postgres.js', 'app/lib/postgres.js', 'app/lib/supabase-auth.js',
    'app/lib/supabase-app.js', 'app/public/app.js', 'app/package-lock.json',
    'app/test/postgres.test.js', 'app/test/supabase-auth.test.js', 'app/test/ui-auth.test.js',
]
def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

sql = (base / '001_structure.sql').read_text(encoding='utf-8')
seed = (base / '002_catalog.sql').read_text(encoding='utf-8')
engine = (project / 'app/lib/engine.js').read_text(encoding='utf-8')
tests = (base / 'tests/001_security_integrity.sql').read_text(encoding='utf-8')
checks = []
def check(label, condition):
    if not condition:
        raise AssertionError(label)
    checks.append(label)

tables = re.findall(r'CREATE TABLE f1w\.(\w+)', sql)
check('18 tabelas com nomes unicos', len(tables) == len(set(tables)) == 18)
expected = {'settings', 'users', 'products', 'packages', 'ledger', 'cap_allocations',
            'accruals', 'commissions', 'charges', 'withdrawals', 'codes', 'redemptions',
            'tickets', 'audit', 'requests', 'provider_events', 'pix_operations', 'schema_migrations'}
check('Inventario cobre tabelas do motor e separacao provider', set(tables) == expected)
source_seed = re.search(r'const productSeeds = (\[.*?\]);', engine).group(1)
source_products = re.findall(r"\['([^']+)','([^']+)',(\d+),(\d+)\]", source_seed)
target_products = re.findall(r"\('([^']+)','([^']+)',(\d+),(\d+),0,false\)", seed)
check('Oito produtos: id, nome, preco e bps iguais ao engine; todos indisponiveis',
      len(source_products) == 8 and source_products == target_products)
check('Nove policies exclusivamente SELECT',
      len(re.findall(r'CREATE POLICY', sql)) == 9 and
      len(re.findall(r'CREATE POLICY .*? FOR SELECT TO authenticated', sql)) == 9)
check('Loop habilita RLS em todas as tabelas f1w',
      "FOR t IN SELECT tablename FROM pg_tables WHERE schemaname='f1w'" in sql and
      "ALTER TABLE f1w.%I ENABLE ROW LEVEL SECURITY" in sql)
check('Ausencia de concessao INSERT/UPDATE/DELETE/TRUNCATE nas migrations',
      not re.search(r'GRANT\s+(?:ALL|INSERT|UPDATE|DELETE|TRUNCATE)', sql + seed, re.I))
check('Funcoes com search_path fixo e EXECUTE revogado dos papeis API',
      len(re.findall(r'CREATE FUNCTION', sql)) == len(re.findall(r"SET search_path=''", sql)) and
      'REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA f1w FROM PUBLIC,anon,authenticated,service_role' in sql)
check('001/002 sem DROP e sem carga de usuarios ou saldos',
      not re.search(r'^\s*DROP\b', sql + seed, re.M | re.I) and
      not re.search(r'INSERT INTO f1w\.(?:users|ledger|packages)\b', seed, re.I))
check('001/002 com BEGIN e COMMIT; testes terminam em ROLLBACK',
      all(re.search(r'^BEGIN;', s, re.M) and s.rstrip().endswith('COMMIT;') for s in [sql, seed]) and
      tests.rstrip().endswith('ROLLBACK;'))
check('Testes preparados incluem RLS A/B, anon, service_role e caminhos negativos',
      all(s in tests for s in ['SET LOCAL ROLE authenticated', 'SET LOCAL ROLE anon',
          'SET LOCAL ROLE service_role', 'FAIL RLS isolamento', 'FAIL cap sum',
          'FAIL unknown retry', 'FAIL duplicate provider event', 'FAIL negative balance',
          'FAIL request duplicate', 'FAIL redemption limit', 'FAIL FK', 'FAIL money domain']))

manifest = {
    'application_version': json.loads((project / 'app/package.json').read_text(encoding='utf-8-sig'))['version'],
    'commit': None,
    'commit_note': 'git indisponivel no PATH; hashes identificam as fontes lidas',
    'source_sha256': {name: sha(project / name) for name in source_paths},
}
(base / 'SOURCE_MANIFEST.json').write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + '\n', encoding='utf-8')
artifacts = sorted(p for p in base.rglob('*') if p.is_file() and p.name != 'VALIDATION.md')
report = [
    '# Validacao dos artefatos Supabase', '',
    'Escopo: verificacao estatica local com Python, sem conexao a bancos. Data: 05/11/2026.', '',
    f'App examinado: {manifest["application_version"]}. Nenhum arquivo fora de `supabase/` foi alterado por este script.', '',
    '## Executado', '',
    '`python supabase/tools/verify_static.py`', '',
] + [f'- PASS estatico: {label}.' for label in checks] + [
    '', '## Limite deste script', '',
    'Este script faz apenas verificacoes estaticas da baseline 001/002 e inventario/hashes. '
    'A execucao dinamica de migrations, triggers, RLS, motor e HTTP esta em INTEGRATION_VALIDATION.md. '
    'Nao confundir este relatorio com homologacao remota.',
    '',
    '`psql`, `postgres` e `docker` nao foram encontrados no PATH; diretorios convencionais PostgreSQL/Docker ausentes. '
    'Python e Node disponiveis. O teste dinamico agora utiliza a dependencia de desenvolvimento PGlite '
    '(PostgreSQL 18.6 embarcado), instalada no app, sem servidor/projeto remoto.',
    '',
    'As verificacoes estaticas nao provam sintaxe, seguranca ou invariantes em execucao. '
    'A execucao SQL no projeto real permanece pendente. Consulte o relatorio de integracao.',
    '', '## SHA-256 dos artefatos', '',
    '| Arquivo | SHA-256 |', '|---|---|',
] + [f'| `{p.relative_to(base).as_posix()}` | `{sha(p)}` |' for p in artifacts]
(base / 'VALIDATION.md').write_text('\n'.join(report) + '\n', encoding='utf-8')
print(f'PASS: {len(checks)} verificacoes estaticas; execucao dinamica no relatorio de integracao. Relatorio: {base / "VALIDATION.md"}')
