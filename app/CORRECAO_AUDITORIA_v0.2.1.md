# Correção após auditoria — v0.2.1

A revisão estática do SENTINEL identificou limite tardio no processamento. A correção valida uma estimativa conservadora antes dos lançamentos, dentro da transação, com limite padrão de 10.000 unidades (eventos e liberações). Uma liberação é reservada para cada novo evento. Comissões podem reduzir o trabalho efetivo, portanto a estimativa pode recusar avanços que caberiam no limite real.

O avanço administrativo valida o trabalho antes de confirmar o relógio. Quando excedido, o avanço é recusado sem alterar relógio, saldos ou pacotes. Em sandbox, usar avanços menores. Não foi implementado processamento em lotes retomáveis; uma base que já tenha trabalho vencido acima do limite exige tratamento operacional antes de continuar. A guarda não estabelece SLA de latência e não substitui ensaio de carga.

Validação executada: npm run check aprovado; npm test com 56 testes aprovados, zero falhas. Quatro novos testes cobrem rejeição do avanço sem mutações, saques concorrentes, requestId simultâneo e créditos concorrentes no mesmo teto. Não foi acrescentada cobertura concorrente específica de callback contra expiração/estorno; a suíte existente mantém seus cenários de callbacks.

Alterações somente no código e pacote de distribuição. O processo local já aberto não foi reiniciado nesta correção. Nenhum banco real ou de demonstração foi alterado por estes testes, que usam bases temporárias.

Continuam pendentes hospedagem, configuração real 2PP, tarifas e decisões comerciais. Pix real permanece fora desta validação.
