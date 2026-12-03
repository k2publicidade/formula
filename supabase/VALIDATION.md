# Validacao dos artefatos Supabase

Escopo: verificacao estatica local com Python, sem conexao a bancos. Data: 05/11/2026.

App examinado: 0.3.0. Nenhum arquivo fora de `supabase/` foi alterado por este script.

## Executado

`python supabase/tools/verify_static.py`

- PASS estatico: 18 tabelas com nomes unicos.
- PASS estatico: Inventario cobre tabelas do motor e separacao provider.
- PASS estatico: Oito produtos: id, nome, preco e bps iguais ao engine; todos indisponiveis.
- PASS estatico: Nove policies exclusivamente SELECT.
- PASS estatico: Loop habilita RLS em todas as tabelas f1w.
- PASS estatico: Ausencia de concessao INSERT/UPDATE/DELETE/TRUNCATE nas migrations.
- PASS estatico: Funcoes com search_path fixo e EXECUTE revogado dos papeis API.
- PASS estatico: 001/002 sem DROP e sem carga de usuarios ou saldos.
- PASS estatico: 001/002 com BEGIN e COMMIT; testes terminam em ROLLBACK.
- PASS estatico: Testes preparados incluem RLS A/B, anon, service_role e caminhos negativos.

## Limite deste script

Este script faz apenas verificacoes estaticas da baseline 001/002 e inventario/hashes. A execucao dinamica de migrations, triggers, RLS, motor e HTTP esta em INTEGRATION_VALIDATION.md. Nao confundir este relatorio com homologacao remota.

`psql`, `postgres` e `docker` nao foram encontrados no PATH; diretorios convencionais PostgreSQL/Docker ausentes. Python e Node disponiveis. O teste dinamico agora utiliza a dependencia de desenvolvimento PGlite (PostgreSQL 18.6 embarcado), instalada no app, sem servidor/projeto remoto.

As verificacoes estaticas nao provam sintaxe, seguranca ou invariantes em execucao. A execucao SQL no projeto real permanece pendente. Consulte o relatorio de integracao.

## SHA-256 dos artefatos

| Arquivo | SHA-256 |
|---|---|
| `001_structure.sql` | `43e744de975371206334cba92988915d0d2aaa0f5bf2b3b234d8360eead8ae57` |
| `002_catalog.sql` | `02e4595d67cad8d19f49eb6a32c12cfdfa5705d4a8a0bd0f55f1f37a87644657` |
| `003_verify.sql` | `26bde7f640ca873f15d0865f8a0850cd84f66d9746f5fa4f6aef005d4d44fb7e` |
| `004_backend.sql` | `9743dccf7807ce1daf6659e7c3644bdab1fc00f174d94f24de7a8793d23f05de` |
| `005_verify_backend.sql` | `61c3db3efae4251e8b8a2d1f6dc0155853d3c42c52c7cc6d81df6323d4e2603f` |
| `BASELINE_DESIGN_0.2.1.md` | `a960f679e16f673b74e8235ad0b41ee00aebe9bf397a98a187d3f2077e19a33f` |
| `INTEGRATION_VALIDATION.md` | `2a078391248ca34c13db2c40d3c6cdf2f507de5cec71d45c526b4bc24c62f24a` |
| `README.md` | `81b4493cf90f0cfb0a2165a2307e4b5972e960899ef5a6054b5d09fbbb8d6747` |
| `SOURCE_MANIFEST.json` | `a04563a749d55cdf7360007af9956fa2ebac0738268dfb1b98b9b0b878bc97a6` |
| `tests/001_security_integrity.sql` | `5cdfd9d5e3c168dbbb337527a3e832f1a92789d7fc8e931fdcfa825132291b97` |
| `tools/verify_static.py` | `6ab84534123b749fb7d97e1dec65bba11cf475637192c991fac8747773c7660c` |
