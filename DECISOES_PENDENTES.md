# Decis?es pendentes

As propostas abaixo s?o sugest?es t?cnicas. N?o representam decis?es do usu?rio nem regras aprovadas.

| ID | Ponto a decidir | Proposta para revis?o |
|---|---|---|
| D01 | Cadastro sem indicador e recupera??o de acesso | Permitir raiz sem patrocinador e recupera??o por link de e-mail com validade; confirmar se o neg?cio permite raiz |
| D02 | Descontos por forma de pagamento | Aplicar o desconto vigente a todas as formas, inclusive Pix direto |
| D03 | Base dos volumes do painel | Exibir valor efetivamente pago como volume principal e valor integral em campo separado |
| D04 | Tetos de pacotes de mesmo valor | Consumir o mais antigo primeiro, com ID como desempate |
| D05 | Ordem de eventos simult?neos e qualifica??o durante encerramento | Definir sequ?ncia determin?stica; proposta: dividendos pr?prios antes das comiss?es de rede no mesmo instante, reavaliando pacotes ativos antes de cada evento. Isso afeta ganhos e precisa de decis?o expressa |
| D06 | Precis?o e fra??es de centavo | Usar decimal de alta precis?o na apura??o, contabilizar em centavos e guardar res?duo; confirmar destino dos res?duos na liquida??o final e regra de arredondamento |
| D07 | Altera??es administrativas | Preservar condi??es da aquisi??o; altera??es valem para novas compras |
| D08 | Pix expirado, devolu??o, saque rejeitado e falhas | Reserva mantida em resultado incerto; liberar ap?s rejei??o definitiva; pagamento tardio e estornos exigem pol?tica expl?cita, inclusive para b?nus j? distribu?dos |

## Informa??es adicionais para implementa??o

- Entrega inicial desejada: prot?tipo naveg?vel, vers?o funcional local ou sistema de produ??o.
- Nome do respons?vel pelo neg?cio, prazo e or?amento.
- Provedor Pix, conta de opera??o e ambientes de homologa??o dispon?veis.
- Servi?os de e-mail e hospedagem, dom?nio e volume esperado de usu?rios.
- Identidade visual e autoriza??o de uso dos nomes e materiais do cat?logo, se houver materiais a fornecer.
- Pol?tica de acesso a nomes/telefones da rede e permiss?es administrativas.
- Defini??o exata de limites hor?rios (por exemplo, inclus?o de 18h00), validade dos c?digos e contagem de prazo de saque.
- Tratamento de mudan?as de indicador e de compras em processamento durante altera??o de pre?o.
- Fonte da receita e valida??o da viabilidade pelo respons?vel, conforme p?gina 8 do PDF.

Pode-se avan?ar com interface e simula??o identificada enquanto as regras pendentes s?o decididas. Transa??es reais dependem do provedor e das pol?ticas de concilia??o.
