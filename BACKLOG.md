# BACKLOG — MMN Fórmula 1 World

Fonte: PROJETO.md, DECISOES_PENDENTES.md e ESPECIFICACAO_EXTRAIDA.txt (PDF V1.0). Status inicial: planejamento; aplicação não implementada. Sem prazos, orçamento ou responsáveis nominais informados. Dependências de decisão abaixo não são aprovações.

## Backlog de execução

| ID | Tarefa / entregáveis | Responsável por especialidade | Dependências / bloqueios | Critérios de aceite |
|---|---|---|---|---|
| F1W-01 | Consolidar decisões D01–D08 e requisitos operacionais em registro versionado | Produto / responsável do negócio | Decisão expressa do negócio; esclarecer itens em DECISOES_PENDENTES.md | Cada pendência tem decisão, autor e data; sugestões não aprovadas permanecem marcadas |
| F1W-02 | Definir arquitetura, modelo de dados e threat model | Arquitetura / backend / segurança | F1W-01; escala e ambiente ainda desconhecidos | ADR e esquema cobrindo usuários/rede, versões de produto, aquisições, ledger, tetos, accruals, Pix, saques, códigos e auditoria |
| F1W-03 | Protótipo navegável de participante/admin e fluxos | Design de produto (ARTEMIS) | Escopo inicial e políticas de privacidade por confirmar | Fluxos principais demonstráveis; telas distinguem saldos bloqueados/liberados e exibem estados de erro |
| F1W-04 | Implementar autenticação, cadastro e rede de indicação | Frontend/backend | D01, recuperação de acesso, política de dados; F1W-02 | Cadastro e vínculo sem ciclos; testes para raiz/indicador e recuperação conforme decisão |
| F1W-05 | Implementar catálogo, descontos, compra e ativação de pacote | Backend/frontend | D02, D07; provedor/simulador escolhido; F1W-02 | Compra usa uma única carteira suficiente ou Pix; depósito não ativa pacote; condições da aquisição ficam versionadas |
| F1W-06 | Implementar ledger, carteiras e tetos de 200% | Backend/financeiro | D04–D06; F1W-02 | Lançamentos rastreáveis e compensatórios; concorrência não duplica gastos; nenhum pacote excede teto |
| F1W-07 | Implementar dividendos, ciclos de liberação e comissões | Backend | D05–D06; F1W-06 | Regras de 24h/ciclo de cinco dias; qualificação por pacote individual; limites, perdas e propagação de rede corretos |
| F1W-08 | Pix: cobranças, webhooks e conciliação | Integrações/backend | Escolha e credenciais do provedor, homologação, política D08 | Eventos idempotentes; repetição não duplica depósito/compra/comissão; estados incertos conciliáveis |
| F1W-09 | Saques e processamento de pagamentos | Backend/financeiro | Provedor Pix, D08, definição de janela/limites e aprovação operacional | Reserva, taxa, líquido, prazo e rejeição auditáveis; nenhuma liberação indevida |
| F1W-10 | Códigos promocionais e resgates concorrentes | Backend | Política de validade/liberação/limite global | Um resgate por conta/código e limite global respeitado sob concorrência |
| F1W-11 | Painel e administração com trilha de auditoria | Frontend/backend/segurança | Permissões e política de exposição da rede | Indicadores reconciliam com ledger; toda ação administrativa identifica ator, data e ação |
| F1W-12 | Testes de integração, concorrência e segurança; documentação operacional | QA/segurança/DevOps | Funcionalidades implementadas e decisões fechadas | Cobrir critérios de aceite da especificação, cenários adversos e recuperação; evidências registradas antes de release |

## Bloqueios transversais

- Confirmar D01–D08 e informações listadas em DECISOES_PENDENTES.md; nenhuma sugestão está aprovada.
- Definir produto inicial (protótipo, versão local ou produção), responsável de negócio, prazo e orçamento.
- Confirmar provedor Pix, conta, credenciais e ambiente de homologação antes de transações reais.
- Definir hospedagem, domínio, e-mail, escala prevista, identidade visual e direitos de uso dos materiais.
- Definir permissões e exposição de nomes/telefones, além de políticas administrativas e operacionais.
- A origem da receita e a viabilidade financeira não foram detalhadas; requer validação do responsável antes de operação real.

## Dependências delegadas

- ARTEMIS: direção visual e fluxos (F1W-03). Não representa aprovação de regras pendentes.
- SENTINEL: auditoria de regras e riscos de inconsistência; registrar achados como revisão vinculada a F1W-01/F1W-12.

Nenhum prazo, orçamento, implementação, contratação ou transação foi assumido neste backlog.

## Atualização de execução (05/11/2026)

Execução local foi autorizada e está em andamento. Implementação prevista em `app/` com Node 24, `node:sqlite`, HTTP nativo e HTML/CSS/JS. O contrato está em `app/CONTRACT.md`. Pix permanece simulado; não há autorização/configuração de produção. Prazos continuam indefinidos.

### Matriz de cobertura e evidência observada

| Área | Estado rastreável | Evidência observada | Próxima verificação/lacuna |
|---|---|---|---|
| Contrato de API, dados, ações e sandbox | Especificado | `app/CONTRACT.md` | Confirmar implementação e testes de cada endpoint/regra |
| Servidor e autenticação | Em implementação | `app/server.js`, `app/lib/auth.js` existem | Verificar sessão, CSRF/origem, recuperação e reset via testes |
| Motor financeiro e SQLite | Em andamento / ainda sem evidência de arquivo no inventário atual | Contrato define `lib/engine.js`; arquivo não apareceu no inventário consultado | Reconsultar após integração; testar atomicidade, idempotência e invariantes |
| Interface participante/admin | Em andamento / ainda sem evidência de arquivos no inventário atual | Contrato define `public/*`; diretório/arquivos não apareceram no inventário consultado | Confirmar fluxos e estados visuais após entrega |
| QA, testes e documentação | Em andamento / ainda sem evidência de arquivos no inventário atual | Contrato define `test/*` e README.md; não apareceram no inventário consultado | Executar suíte e anexar resultados; cobertura funcional e concorrência |
| Pix real, e-mail, produção e hospedagem | Bloqueado por dependências externas e decisão | Contrato marca sandbox, sem provedor ou credenciais | Exige decisões, provedor/homologação e autorização operacional; manter simulação explícita |
| Regras de negócio pendentes | Decisões provisórias para sandbox apenas | `DECISOES_PENDENTES.md` e defaults em `app/CONTRACT.md` | Aprovação do negócio para D01–D08 antes de uso real |

Não marquei tarefas como concluídas: presença de contrato/arquivos não demonstra funcionamento. As provisões do sandbox não alteram o status das decisões de negócio. Critérios anteriores F1W-01…F1W-12 seguem válidos; completar evidências de testes antes de encerrar.

## Atualização de evidências (05/11/2026 — relato ATLAS/QA)

| Área | Estado | Evidência reportada | Pendência |
|---|---|---|---|
| Servidor/API e autenticação | Entregues para execução local | `app/server.js`, `app/lib/auth.js`; ATLAS reporta `GET /api/health` 200 em `http://127.0.0.1:3100` | Revisão integrada após frontend e verificação ponta a ponta |
| Motor financeiro/SQLite | Implementado em sandbox | `app/lib/engine.js`; testes `app/test/engine.test.js` | Apenas sandbox; decisões provisórias não aprovam operação real |
| Testes HTTP e motor | QA reporta 25/25 aprovados, sem skips; inclui duas corridas multithread SQLite | `app/test/engine.test.js`, `app/test/http.test.js`; resultado informado por QA em 05/11/2026 | Guardar saída/relatório reproduzível e reexecutar após integração final |
| UI | Parcial | `app/public/index.html` e `styles.css` presentes | `app.js` finalizando; conferência no navegador pendente |
| README e instruções | Entregues | `app/README.md` | Confirmar que descreve corretamente o sandbox e passos após integração |
| Pagamentos e operação real | Não entregues | Contrato e implementação permanecem sandbox | Pix/provedor, credenciais, políticas finais, homologação e autorização continuam necessários; não declarar produção |

Os resultados de QA e health check acima são evidências reportadas por ATLAS/QA e não foram reexecutados nesta atualização. Não declarar aplicação completa enquanto `app.js` e verificação integrada de navegador permanecerem pendentes. Nenhum prazo foi acrescentado.

## Evidência final de homologação local (05/11/2026)

Com base no `app/RELATORIO_HOMOLOGACAO.md` (execução reportada e verificada por ATLAS): aplicação local em sandbox homologada para os fluxos descritos. `npm run check` aprovado; `npm test` 25/25, zero falhas/skip (13,28s); health `ok:true`, `sandbox:true`. Navegador conferiu primeiro setup admin, depósito simulado R$ 100, compra Alpine R$ 40, avanço simulado de 615h e R$ 26 liberados, saque bruto R$ 25 (taxa R$ 1,75/líquido R$ 23,25), rejeição com restauração do saldo, ticket, relatórios admin e dashboard 390px sem overflow. QA usou banco temporário separado; banco da instalação principal não recebeu esses dados. A instalação principal permanece `needsSetup:true`; primeiro administrador deve ser criado pelo usuário.

Pacote `Formula_1_World_Homologacao_v0.1.0.zip` foi reportado criado e verificado sem bancos, logs ou credenciais. Artefato/relatório não equivalem a implantação de produção.

### Situação consolidada

- F1W-02 a F1W-12: aplicação funcional local de homologação entregue nos limites documentados; não implica aprovação de todas as regras ou prontidão para dinheiro real.
- F1W-01 e decisões D01–D08: pendentes de aprovação pelo responsável do negócio; defaults constam como provisórios em `DECISOES_HOMOLOGACAO.md`.
- Pix real, webhooks bancários, devoluções, e-mail, publicação/hospedagem e operações financeiras reais: pendentes de integração, homologação e autorização.
- Viabilidade e origem da receita: pendentes de validação do responsável.
- Não houve publicação nem transferência financeira. Homologação local não é conclusão de produção.

## Atualização v0.2 — integração Pix simulada/2PP (05/11/2026; relato ATLAS)

O usuário forneceu docs 2PP. Segundo a consolidação de ATLAS, foram adicionados adapter `lib/pix-provider.js`, ciclo persistente de cobranças/saques, webhook autenticado por capacidade/valor/transação, e integração UI/API com mocks. QA reportado: 52/52 testes aprovados (27,47s), check e UI smoke aprovados; ATLAS havia executado 51/51 antes do teste adicional. O pacote `Formula_1_World_Homologacao_v0.2.0.zip` foi reportado verificado, com 25 arquivos sem dados/logs/ambiente, e anexado. Documentos de referência: `app/README.md`, `app/RELATORIO_HOMOLOGACAO.md` e `app/INTEGRACAO_2PP.md`.

Estado reportado da instância local: saudável em `127.0.0.1:3100`, `sandbox:true`, `pixConfigured:false`, `payoutsEnabled:false`. Não houve transferência real. Hospedagem não disponível; URL base real não confirmada; credenciais seguras de API key/secret não fornecidas. Saques reais bloqueados até resolver custeio das tarifas do provedor sem reduzir o líquido previsto na especificação. Callback oficial ainda requer autenticação/consulta verificada. D01–D08 e viabilidade/origem da receita permanecem pendentes.

Esta atualização registra integração e homologação com mocks, não integração Pix bancária nem produção. Nenhum prazo criado; dados existentes preservados.

## Estado vigente — v0.2.1 (05/11/2026, verificação ATLAS)

Esta seção prevalece sobre os inventários e resultados históricos acima. A implementação local inclui motor, API, interface e adapter 2PP validado com mocks. A auditoria estática independente está em AUDITORIA_IMPLEMENTACAO.md; não equivale a execução independente de testes.

ATLAS corrigiu a guarda de processamento para validar o trabalho antes dos lançamentos e antes de confirmar avanços do relógio. Executou npm run check (aprovado) e npm test: 56 testes aprovados, zero falhas, zero skips, duração 25,57s. Os quatro testes novos cobrem rejeição do avanço sem mutações, saques concorrentes, requestId simultâneo e créditos concorrentes no mesmo teto. Detalhes e limitações: app/CORRECAO_AUDITORIA_v0.2.1.md.

Pacote entregue: Formula_1_World_Homologacao_v0.2.1.zip. O processo local aberto não foi reiniciado nesta correção; health e navegador não foram revalidados para a v0.2.1. Portanto não atribuir os resultados anteriores da instância à nova versão.

Persistem os bloqueios de operação real descritos na atualização v0.2. A correção não aprova D01–D08, não habilita Pix real e não encerra homologação de produção. A cobertura concorrente específica de callback contra expiração/estorno e ensaios de carga continuam pendentes.
