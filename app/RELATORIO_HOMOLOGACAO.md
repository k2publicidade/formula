# Resultado da homologação local

Data da execução: 05/11/2026, horário de Brasília.
Escopo: aplicação Node.js 24 local, SQLite persistente, operações financeiras simuladas.

## Evidências verificadas por ATLAS

- `npm run check`: passou para servidor, autenticação, motor e JavaScript da interface.
- `npm test`: 25 testes aprovados, zero falhas e zero ignorados; duração observada 13,28 segundos.
- Inclui testes com conexões paralelas SQLite para gasto do mesmo saldo e disputa pela última utilização de código.
- Inclui teto parcial, pacote encerrado aguardando liberação, ciclos individuais, qualificação, seis níveis, descontos, reservas, taxas, rejeição de saque, idempotência após reinício, autenticação e bloqueio de origem externa.
- `GET /api/health`: respondeu com `ok:true` e `sandbox:true`.

## Conferência no navegador

Executada em banco temporário separado da instalação entregue, com conta e operações fictícias:

1. Criar administrador pelo primeiro acesso e entrar no dashboard.
2. Gerar e confirmar depósito simulado de R$ 100; crédito na carteira Compra.
3. Comprar Alpine de R$ 40 usando Compra; saldo restante R$ 60 e uma aquisição ativa.
4. Avançar 615 horas no relógio de homologação; R$ 26 em dividendos liberados.
5. Solicitar saque bruto de R$ 25 dentro da janela simulada; taxa R$ 1,75, líquido R$ 23,25 e reserva de R$ 25.
6. Rejeitar o pedido pela administração; reserva devolvida e saldo de Dividendos restaurado para R$ 26.
7. Abrir ticket e conferir sua presença na fila administrativa.
8. Abrir relatórios administrativos de financeiro e rede/comissões, sem erro de execução observado.
9. Conferir dashboard em largura de celular de 390px: sem overflow horizontal; navegação para Suporte funcionou.

Os dados desses testes não foram inseridos no banco da instalação principal. A instalação principal já possui administração configurada, conforme conferência posterior, e seus dados foram preservados nas atualizações.

## Limites desta evidência

A execução acima não equivale a teste de todas as combinações de telas, auditoria de segurança independente, teste de carga ou homologação bancária. Os testes de confirmação usam a ação simulada, sem webhook bancário real. Não houve transferência financeira nem publicação externa.

## Estado da entrega

- Aplicação local: implementada e executável, com os fluxos acima conferidos.
- Regras pendentes: defaults provisórios descritos em `DECISOES_HOMOLOGACAO.md`; dependem de decisão do negócio para uso real.
- Pix real, devoluções bancárias, e-mail e ambiente publicado: aguardam escolha/configuração das integrações e homologação.
- A página 8 da especificação mantém sem detalhamento a origem da receita e a viabilidade financeira. Essa validação pertence ao responsável pelo negócio.

O sistema completo em operação real permanece pendente dessas definições; esta entrega é uma versão funcional de homologação local.

## Atualização v0.2.0 — integração 2PP

- Suíte ampliada: **52/52 testes aprovados**, zero falhas/ignorados, execução final de QA em 27,47 segundos. ATLAS também executou diretamente os 51 testes anteriores com sucesso antes da inclusão do último cenário de Retry-After.
- `npm run check` aprovado; smoke reproduzível da interface aprovado para 20 renderizações de páginas do participante e nove abas administrativas, nos modos aplicáveis.
- Adapter Pix implementado conforme o contrato fornecido; nenhuma chamada real foi executada.
- Testes com provedor falso cobrem headers e endpoints, valores monetários, callback autenticado, valor divergente, callback antecipado, callback duplicado, falha final, resultado incerto e persistência após reinício.
- Envio tem uma reivindicação atômica persistida, testada com threads concorrentes. Não há reenvio automático após timeout/erro incerto.
- Bancos de simulação e real separados e identificados por marcador de modo. Não se convertem saldos fictícios em reais.
- Interface trata QR/código/link efetivamente retornados, solicita CPF no Pix integrado e oculta controles de simulação fora do sandbox.
- Administração real deve ser provisionada offline; a configuração inicial pública é recusada nesse modo.
- Dockerfile incluído como preparação de hospedagem; imagem não construída neste computador, que não possui Docker disponível.

### Dependências externas ainda abertas

O usuário confirmou que ainda não contratou hospedagem e que o `netAmount` é o valor entregue após tarifas do provedor. A URL real da API não foi confirmada e as duas solicitações de credenciais foram puladas.

Faltam: hospedagem/domínio HTTPS para callbacks; base real da API; API key/secret pelo fluxo seguro; fórmula das tarifas e política de custeio para garantir o líquido do PDF; confirmação do mecanismo oficial de autenticação/consulta de webhooks; decisões comerciais já listadas.

O adapter de saques e o ciclo de liquidação são testados com mocks. **Não existe envio real de saques habilitado**, nem liquidação administrativa manual em modo real. O servidor entregue continua em simulação local.
