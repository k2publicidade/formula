# Fórmula 1 World — regras consolidadas no Supabase

## SQL Editor

O registro de 12/11 aponta as migrações 001, 002 e 004 instaladas no projeto de homologação `fbcjtwkeliqisppmusof`. Confira a referência do projeto no painel antes de executar. Para confirmar o estado no banco, rode:

```sql
select to_regclass('f1w.schema_migrations') as controle_de_migracoes;
```

Se a tabela existir, rode:

```sql
select version, description from f1w.schema_migrations order by version;
```

- **Com 001, 002 e 004 instaladas:** execute `006_consolidated_rules.sql` inteiro e depois `007_verify_consolidated.sql`.
- **Projeto vazio:** execute `001_structure.sql` → `002_catalog.sql` → `003_verify.sql` → `004_backend.sql` → `005_verify_backend.sql` → `006_consolidated_rules.sql` → `007_verify_consolidated.sql`.
- **Com 006 registrada:** execute apenas a verificação 007. Em caso de erro, guarde a mensagem sem credenciais. A migração 006 executa em uma transação.
- **Se houver servidor da versão anterior conectado a esse banco:** pare a instância antes de executar 006. Inicie o código atualizado após 007.

Na verificação 007, confira a versão 6, os dez pacotes do novo catálogo e as taxas de 10%, 8%, 6%, 4%, 3% e 1% para cada um dos níveis 6 a 10. O marcador `runtime_mode` deve ser `supabase_consolidated_sandbox`. Consultas marcadas ZERO devem retornar nenhuma linha.

## Conexão da aplicação

Use a URL e a chave publicável do mesmo projeto Supabase. O servidor também precisa de uma conexão PostgreSQL TLS com o usuário dedicado `f1w_app`, uma chave local de sessão e a origem de acesso para redirecionamentos Auth. A tabela de configuração e as instruções de e-mail estão no README da pasta `supabase`. Mantenha `f1w` privado.

- `F1W_BACKEND=supabase`
- `SUPABASE_URL` e `SUPABASE_PUBLISHABLE_KEY_FILE` (ou chave publicável na variável `SUPABASE_PUBLISHABLE_KEY`)
- `F1W_DATABASE_URL_FILE` apontando para o arquivo seguro com a URI exclusiva de `f1w_app`
- `F1W_SESSION_KEY_FILE` apontando para a chave hexadecimal de 64 caracteres que cifra as sessões
- `PUBLIC_BASE_URL` com a origem usada para acessar a aplicação e autorizada no Supabase Auth

Se `f1w_app` continuar `NOLOGIN`, será preciso provisionar o acesso dedicado. Forneça a credencial de operador apenas pelo formulário seguro se precisar que o ATLAS faça o provisionamento. Mantenha a credencial do operador fora da configuração de execução. Consulte a [documentação de conexão PostgreSQL do Supabase](https://supabase.com/docs/guides/database/connecting-to-postgres).

## Comportamento da homologação

- Depósitos simulados a partir de R$ 10 creditam exclusivamente a Carteira Compra. A compra é uma ação separada.
- Cada nova aquisição credita rendimentos diários após as primeiras 24 horas na Carteira Rendimentos como saldo bloqueado. A cada 144 horas de ciclo ativo (seis créditos, incluindo o sexto dia) o acumulado do pacote é liberado para uso. Ao completar 200%, o ciclo fecha sem novo crédito automático de principal. Frações de centavo são truncadas por evento.
- A cada compra confirmada, o sistema avalia os dez níveis e credita comissões elegíveis na Carteira Equipe, uma única vez por compra e sobre o valor efetivamente pago. Créditos diários e liberações de ciclo não geram comissão. Pacote ativo de qualquer valor habilita a comissão. Níveis inelegíveis são registrados no nível original. Comissões ficam fora do teto de rendimentos.
- Pausas administrativas de ciclo (aba Ciclos) congelam créditos e liberações, com retomada automática ou manual; pausas sobrepostas contam o tempo em comum uma vez. A migration 014 cria as tabelas de pausa e de saldo a compensar. Detalhes em `CICLOS_E_CONCILIACAO.md`.
- No teste de saques, o pedido mais recente inicia uma espera de 144 horas, inclusive após rejeição e entre carteiras. A janela de Brasília inclui 10h00 e termina antes das 17h00, todos os dias, inclusive sábado e domingo. O valor mínimo é R$ 10, com taxa zero e CPF como chave. O prazo de processamento fica em aberto.
- As aquisições antigas e seus lançamentos ficam no banco. Aquisições antigas mantêm a liberação registrada, e a geração de comissões a partir de rendimentos cessa após a migração. O catálogo anterior fica indisponível. Cobranças simuladas antigas para compra direta, ou inferiores ao mínimo de depósito, ficam inelegíveis para confirmação.
- Em **Alertas → Ativar som nesta sessão**, o navegador sintetiza um efeito de motor. O painel lista eventos recentes da conta e cadastros diretos. O CSV administrativo contém até 1.000 lançamentos recentes de comissão.

Antes de usar dinheiro real, ainda dependem de aprovação a origem dos recursos, a sustentabilidade, a conformidade do modelo e as regras operacionais de saque e encerramento. Esta versão roda em homologação com Pix simulado.