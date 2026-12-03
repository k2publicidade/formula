# Integração 2PP — contrato de implementação

Fonte: documentação fornecida pelo usuário nesta conversa. Não houve confirmação por chamada bancária real.

## API Pix

Base indicada no exemplo: `https://webhookxxx.2pp.online`. O endereço da conta real ainda precisa ser confirmado.
Headers: `X-API-Key`, `X-API-Secret`, `Content-Type: application/json`.

- Cobrança: `POST /api/v1/transactions/pix`, corpo `{amount,customerName,customerEmail,customerDocument,webhookUrl}`. `amount` em reais. Resposta `{data:{transactionId,paymentUrl,qrCode,status}}`.
- Saque: `POST /api/v1/withdrawals/pix`, corpo `{amount,pixKey,pixKeyType:'cpf',customerDocument,webhookUrl}`. Resposta inclui `amount`, `systemFee`, `gatewayFee`, `netAmount`, `status`.
- Callback: `{status,data:{transactionId,amount,netAmount,status,paymentMethod:'pix',type?,createdAt}}`. Estados finais `COMPLETED` e `FAILED`; `PENDING` não autoriza reenviar a operação.
- Repetições: deduplicar por transactionId/status ou X-Event-Id, preservando resultados finais.
- Erros 400/401/403/409 são definitivos para aquela solicitação; 429 respeita Retry-After; timeout/erro 500 deixam resultado desconhecido, sem reenvio automático.
- Callback precisa de URL pública; localhost e redes privadas são recusados pelo provedor.

## Informações confirmadas pelo usuário

- Hospedagem ainda não contratada.
- `netAmount` é o valor que o destinatário recebe depois das taxas do provedor.
- As duas solicitações de credenciais seguras foram puladas. Nenhuma credencial real está configurada.

## Decisões de implementação

- Somente Pix está no escopo do PDF. Endpoints de cripto recebidos na documentação não serão ativados nesta entrega.
- Adapter `lib/pix-provider.js` não faz retries automáticos. Retorna estado normalizado e erro classificado sem incluir headers ou segredos.
- Cada envio tem uma reivindicação atômica persistida antes da chamada. Timeout mantém estado `unknown`; não emitir nova cobrança/saque para a mesma operação.
- A documentação recebida não especifica assinatura de webhook nem endpoint de consulta. Cada callback usará URL de capacidade com token aleatório por operação, guardado somente como hash, além da validação de transactionId e valor bruto. Não tratar o campo `status:'success'` isolado como prova de pagamento. Solicitar ao provedor a assinatura oficial/consulta para homologação de produção.
- A URL com token não deve aparecer em logs de acesso, relatórios ou extratos. Não expor o token nas respostas ao frontend.
- Não enviar CPF/documento ou IP a serviços fora do provedor configurado.

## Taxas de saque — bloqueio de ativação

O PDF exige líquido bruto menos 7% ou 5%. O usuário confirmou que a 2PP ainda desconta tarifas do `amount` enviado e entrega `netAmount`. Enviar o líquido do PDF como `amount` resultaria em pagamento menor. Não assumir que as tarifas exemplificadas são fixas ou representam a conta real.

Até existir fórmula/consulta oficial das tarifas e uma política aprovada para custeá-las sem reduzir o líquido prometido, o envio real de saques permanece bloqueado. O adapter e a máquina de estados podem ser testados com mocks, sem transferência. A homologação local segue funcional.

## Configuração prevista

- `LIVE_PIX_ENABLED=true` somente com integração pronta para homologação externa.
- `TWOPP_BASE_URL`: URL HTTPS real confirmada da conta.
- `TWOPP_API_KEY_FILE` e `TWOPP_API_SECRET_FILE`: caminhos dos arquivos protegidos salvos pelo formulário OpenBot. Ler em memória; não copiar para `.env`, código ou pacote.
- `PUBLIC_BASE_URL`: origem pública HTTPS do sistema; exige hospedagem/reverse proxy com TLS.

Sem essas dependências, o sistema inicia em simulação. Não há publicação, cobrança ou saque real nesta etapa.
