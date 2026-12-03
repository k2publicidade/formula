# Configuração provisória de homologação

Este ambiente permite exercitar os fluxos completos com dinheiro simulado. Não está habilitado a receber ou pagar Pix real.

As decisões D01–D08 do documento original continuam aguardando validação do responsável pelo negócio. Para a execução local, adotam-se os seguintes comportamentos, que não representam aprovação comercial:

1. Cadastro sem indicador permitido; recuperação por link local de validade limitada.
2. Desconto aplicado a todas as formas de pagamento.
3. Volume principal baseado no preço efetivamente pago.
4. Pacotes de mesmo valor consomem teto por antiguidade e ID.
5. Dividendos vencidos processados cronologicamente, com ID como desempate; comissões seguem cada evento e a qualificação é reavaliada. A ordem pode alterar a distribuição de ganhos.
6. Valores armazenados em centavos; frações de centavo arredondadas para baixo por evento, com resíduo registrado para auditoria. A política final de resíduos permanece pendente.
7. Aquisições preservam preço integral, desconto, taxa e teto vigentes na compra.
8. Saque rejeitado restaura a reserva uma única vez; resultado incerto mantém reserva. Cobranças de homologação são confirmadas por ação explícita do usuário, sem comunicação com bancos.

Janela de saque: 12h00 inclusive até 18h00 exclusive, horário de Brasília. Validade dos códigos: instante de expiração exclusive. Acesso administrativo é provisionado explicitamente no primeiro uso; cadastros comuns nunca recebem privilégios administrativos.

## Para operação financeira real

- Confirmar as decisões comerciais e a viabilidade mencionadas na página 8 do PDF.
- Definir provedor Pix e realizar integração e homologação dos eventos de cobrança, conciliação, devolução e pagamento.
- Definir hospedagem, TLS, envio de e-mails, backup, monitoramento e procedimentos de operação.
- Validar políticas de acesso aos dados da rede e permissões de administração.
- Executar homologação no ambiente de destino antes de habilitar valores reais.

O servidor recusa o modo não simulado enquanto essas integrações não existirem. Nenhuma chave Pix ou QR code bancário real é gerado neste ambiente.
