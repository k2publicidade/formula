# Formula 1 World — homologação v0.4.0

Para aplicar a especificação consolidada em Supabase, use o [guia da v0.4.0](../supabase/GUIA_REGRAS_CONSOLIDADAS.md). As instruções SQLite abaixo descrevem a homologação anterior.

**Integração Supabase implementada:** selecione `F1W_BACKEND=supabase` para PostgreSQL + Supabase Auth, sem abrir SQLite. Guia de migrations manuais, informações e credenciais necessárias: [supabase/README.md](../supabase/README.md). O projeto remoto ainda precisa de configuração e validação. Pix real permanece bloqueado nesse modo.

As instruções locais abaixo usam explicitamente `F1W_BACKEND=sqlite` (padrão). Nenhum saldo ou senha local é importado para Supabase.

Aplicacao local para conferir o funcionamento definido no PDF V1.0: cadastro, rede de indicacao, catalogo, tres carteiras, compras, dividendos, ciclos de liberacao, comissoes, codigos, saques simulados, suporte e administracao.

**A configuracao padrao opera somente com valores simulados.** A integracao 2PP possui adaptador e fluxo de cobranca implementados para verificacao com mocks. Sem as credenciais e a ativacao explicita do provedor, a aplicacao nao gera cobrancas Pix reais nem transfere dinheiro.

## Iniciar

Requisito: Node.js 24 ou superior. Instale dependências com `npm ci` (inclui ferramentas de teste); em distribuição do servidor, `npm ci --omit=dev`. O modo SQLite usa `node:sqlite`; o modo Supabase usa `pg` e as variáveis do guia.

No PowerShell, abra a pasta `app` do projeto e execute:

```powershell
npm start
```

Abra [Formula 1 World local](http://127.0.0.1:3100). O servidor escuta apenas a interface local. O navegador e o servidor devem estar no mesmo computador.

Na primeira abertura do sandbox, configure a conta de administracao pelo formulario de configuracao inicial. Nenhuma senha padrao e fornecida. A senha deve ter entre 10 e 256 caracteres. Depois da configuracao inicial, os novos cadastros sao participantes e nao recebem acesso administrativo. O formulario publico de configuracao fica desativado no modo real.

Para outra porta, defina a variavel antes de iniciar:

```powershell
$env:PORT = '3200'
npm start
```

Use `Ctrl+C` no terminal para parar. Reiniciar preserva os dados.

## Roteiro de homologacao

1. Configure o administrador e entre na administracao.
2. Crie um codigo promocional com valor suficiente para uma compra ou use um ajuste administrativo, sempre com motivo. Esses valores sao simulados.
3. Cadastre um participante, opcionalmente usando o link/codigo de indicacao de outra conta.
4. Em Depositar, gere uma cobranca de teste e confirme a simulacao. O valor entra apenas em Compra, sem ativar pacote.
5. Compre um produto usando uma unica carteira suficiente, ou escolha Pix e confirme a cobranca simulada. Confira o preco integral, desconto, taxa, teto e extrato.
6. No administrador, avance o relogio de homologacao para verificar rendimentos apos 24 horas e liberacoes individuais de cinco dias. O relogio avancado afeta todo o ambiente e fica persistido.
7. Confira saldos bloqueados e disponiveis, comissoes na carteira Equipe e progresso do teto. O scheduler roda a cada 15 segundos enquanto o servidor esta ativo; ele processa competencias vencidas ao retomar.
8. Dentro da janela de 12h ate antes das 18h de Brasilia, solicite um saque com CPF valido e saldo suficiente. Confira bruto, taxa, liquido e reserva. No administrador, marque o resultado simulado ou rejeite para devolver a reserva uma unica vez.
9. Abra um ticket como participante e responda pelo administrador. Alteracoes de CPF passam pelo suporte e por acao administrativa auditada.

Pix simulado nunca deve ser interpretado como comprovante de recebimento ou pagamento real. Use exclusivamente dados de teste neste ambiente.

## Regras implementadas a conferir

- O teto bruto de 200% por aquisicao inclui dividendos e comissoes; o capital nao e devolvido adicionalmente.
- Ganho proprio excedente e perdido; ganho de rede percorre os tetos ativos do menor pacote para o maior.
- Dividendos ficam bloqueados ate cada ciclo individual de cinco dias, inclusive quando o pacote encerra antes da liberacao.
- Indicacao direta de 10% e unilevel de seis niveis exigem um pacote ativo individual suficiente no instante do evento.
- Compra usa somente uma carteira ou Pix; depositos e codigos entram em Compra e nao permitem saque.
- Saques de Dividendos e Equipe tem minimo bruto de R$ 25, taxas respectivas de 7% e 5%, com reserva do valor bruto.
- Cada conta pode resgatar um codigo uma vez; o limite global e protegido por transacao no banco.

## Decisoes provisorias do sandbox

Estes criterios permitem testar o sistema e ainda exigem validacao do responsavel pelo negocio conforme a pagina 8 do PDF:

| Assunto | Comportamento local |
|---|---|
| Sem indicador | Cadastro raiz permitido |
| Desconto | Todas as formas de pagamento |
| Volume do painel | Preco efetivamente pago |
| Tetos de mesmo valor | Aquisicao mais antiga; ID desempata |
| Eventos simultaneos | Ordem cronologica e ID de aquisicao; cada dividendo gera suas comissoes imediatamente, com nova verificacao de qualificacao |
| Fracoes de centavo | Truncamento por evento para centavos; residuo registrado como perda fracionaria |
| Edicao de produto | Preserva as condicoes das aquisicoes anteriores |
| Saque rejeitado | Devolve o bruto reservado uma unica vez; resultado incerto permanece reservado |
| Fim da janela | 18h00 excluido; 12h00 incluido, America/Sao_Paulo |
| Recuperacao de acesso | Link de uso unico valido por 30 minutos aparece apenas no terminal local |

Alterar estes criterios pode mudar a distribuicao financeira. Eles nao representam aprovacao do negocio.

## Persistencia e acesso

Os arquivos `data/domain.sqlite` e `data/auth.sqlite` sao criados automaticamente no sandbox. O primeiro contem os dados do sistema; o segundo, sessoes e tokens de recuperacao armazenados por hash. Senhas usam scrypt com salt individual. Cookies de sessao sao HttpOnly e SameSite=Strict; no modo real tambem exigem HTTPS com Secure. A recuperacao invalida as sessoes anteriores.

O modo real utiliza `data-live` por padrao. O arquivo `mode.json` identifica o ambiente e impede reutilizar saldos simulados em modo real. `F1W_DATA_DIR` permite escolher outro diretorio, mantendo a verificacao do modo. Nao altere o marcador para converter um banco de homologacao em banco real.

Para backup local consistente, pare o servidor antes de copiar a pasta `data` inteira para um local protegido. Preserve os bancos e seus arquivos auxiliares SQLite, se existirem. Restaure apenas com o servidor parado. Nao sobrescreva dados que precise preservar.

Nao publique estes bancos nem inclua dados reais de participantes em pacotes de demonstracao. O historico financeiro deve ser corrigido por lancamentos compensatorios, com motivo e auditoria.

## Verificar

```powershell
npm run check
npm test
```

Os testes usam bancos temporarios separados, sem alterar `data`. A suite cobre regras financeiras, conexoes paralelas ao SQLite e autenticacao/HTTP. O resultado efetivo deve ser obtido executando os comandos; esta documentacao nao substitui o relatorio da execucao.

## Integracao 2PP

O provedor escolhido para implementacao e a 2PP. O documento `INTEGRACAO_2PP.md` registra o contrato e as limitacoes da integracao. O adaptador e o ciclo de cobranca/webhook podem ser exercitados com cliente falso injetado. Os testes nao fazem chamadas externas e nao constituem homologacao junto a 2PP.

As credenciais devem ser fornecidas pelos formularios seguros do OpenBot. A configuracao aponta para os arquivos protegidos que o OpenBot devolve; nao copie os valores para `.env`, codigo, banco do projeto, capturas de tela ou mensagens. API key e API secret ainda nao foram fornecidos. Nenhuma operacao real foi autorizada ou executada nesta verificacao.

O recebimento de webhooks requer uma URL publica HTTPS adequada. O endereco local `localhost` nao pode ser usado como callback do provedor. Cada notificacao exige o token de capacidade da operacao, correspondencia da transacao e valor exato; dados repetidos nao geram credito adicional. A documentacao fornecida nao detalha assinatura oficial nem consulta de conciliacao, que precisam ser confirmadas com a 2PP antes da homologacao externa.

| Variavel | Conteudo esperado |
|---|---|
| `LIVE_PIX_ENABLED` | `true` somente apos preparar a homologacao externa; ausente mantem sandbox |
| `TWOPP_BASE_URL` | Origem HTTPS real da API da conta, ainda nao confirmada |
| `TWOPP_API_KEY_FILE` | Caminho protegido da API key devolvido pelo OpenBot |
| `TWOPP_API_SECRET_FILE` | Caminho protegido do API secret devolvido pelo OpenBot |
| `PUBLIC_BASE_URL` | Origem publica HTTPS do sistema, sem caminho |
| `F1W_DATA_DIR` | Diretorio de dados opcional, separado por modo |
| `HOST` | Interface de escuta; padrao `127.0.0.1`; publicar exige infraestrutura HTTPS apropriada |

Antes de iniciar um futuro ambiente real, provisione o administrador offline com `node tools/provision-admin.js`, com o servidor parado. O script exige `F1WORLD_ADMIN_NAME`, `F1WORLD_ADMIN_EMAIL`, `F1WORLD_ADMIN_PHONE` e `F1WORLD_ADMIN_PASSWORD_FILE`. A ultima variavel aponta para o arquivo protegido da senha recebido pelo fluxo seguro OpenBot. O script armazena somente o hash e recusa substituir um administrador existente.

**Saques reais permanecem bloqueados.** O usuario confirmou que `netAmount` e o valor recebido apos as taxas da 2PP. Portanto, enviar o liquido calculado pelo PDF como `amount` pode pagar menos ao participante. A formula oficial das tarifas e a politica para custea-las precisam ser definidas antes de enviar dinheiro. O adaptador de payout e testado apenas com mocks.

Uma falha de rede, timeout ou erro de servidor apos o envio pode deixar o resultado desconhecido. Nessa situacao, a reserva deve continuar retida para conciliacao; nao repita a transferencia automaticamente nem libere saldo com base apenas na falha da conexao.

## Limites para entrada em operacao

Ainda sao necessarios: aprovacao das decisoes pendentes, credenciais e homologacao da 2PP, URL publica HTTPS para callbacks, conciliacao e estornos reais, envio de e-mail, hospedagem com HTTPS, dominio, politicas operacionais e validacao da origem da receita/viabilidade pelo responsavel pelo negocio. Essa ultima pendencia esta expressa na pagina 8 do PDF.

O status de saque pago no sandbox registra apenas um resultado de teste. Nao comprova Pix enviado. O prazo de 36 horas e registrado para acompanhamento; este servidor local nao garante pagamento por terceiros.

Nao ha declaracao de prontidao para producao. O objetivo desta entrega e uma aplicacao local executavel com persistencia e regras verificaveis.
