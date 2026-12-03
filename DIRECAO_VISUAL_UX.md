# Fórmula 1 World — Direção visual e UX

Status: proposta para revisão; identidade final e decisões pendentes pertencem ao usuário.
Escopo: interface responsiva participante + administração. Valores e regras funcionais abaixo reproduzem a especificação; protótipo/simulação deve exibir aviso claro de ambiente demonstrativo.

## Conceito

Uma experiência de cockpit financeiro: informação operacional clara, hierarquia firme e sensação de precisão. Usar linguagem visual de automobilismo apenas como referência editorial abstrata (ritmo, grids, números, linhas de pista), sem presumir logotipos, cores oficiais, fotografias licenciadas ou afiliação com equipes/campeonato. A marca “Fórmula 1 World” e nomes de equipes aparecem conforme a especificação, mas uso de marcas e materiais oficiais depende de autorização.

## Direção de arte

- Interface premium e utilitária; fundo grafite profundo, superfícies carvão, texto branco suave e acento vermelho controlado para ações/alertas. Verde apenas para estados concluídos; âmbar para pendências; vermelho não deve ser a única sinalização de erro.
- Tipografia: sans-serif contemporânea de alta legibilidade para interface; números tabulares para valores, taxas e contadores. Títulos compactos com peso forte, sem fontes de corrida decorativas.
- Cards com bordas discretas, raio moderado e sombras mínimas. Evitar textura granulada, brilho neon, bandeiras quadriculadas como fundo, excesso de ícones e fotografia genérica de carros.
- Contraste acessível, foco visível, alvos confortáveis no mobile, rótulos sempre presentes e status acompanhado por texto/ícone.

## Mapa de telas

### Participante

1. **Acesso** — entrar, cadastrar, recuperar acesso; origem/indicador visível quando houver. Cadastro sem indicador e recuperação são decisões pendentes (D01).
2. **Visão geral** — resumo das três carteiras; Dividendos disponível/bloqueado; cadastros/ativos; compras hoje/ontem; pacotes ativos, progresso do teto e próxima liberação; atalhos Produtos, Depositar, Saques, Códigos, Rede e Suporte.
3. **Produtos** — lista comparável de pacotes com preço integral, desconto/preço final, taxa e crédito diário previstos conforme especificação, teto de 200% e status. Reforçar que valores são regras cadastradas, sem promessa de resultado/garantia.
4. **Detalhe e confirmação da compra** — pacote, preço integral, desconto, total, carteira escolhida ou Pix, resumo do que cada opção implica e confirmação explícita. Uma única origem de pagamento por compra; sem combinar carteiras.
5. **Depósitos** — valor, geração Pix, instrução de pagamento, status e histórico; explicar que depósito credita apenas Compra, não ativa pacote nem gera bônus.
6. **Carteiras e extrato** — Compra (uso em compras), Dividendos (bloqueado/liberado e previsões por pacote) e Equipe (disponível); lançamentos com origem, data, bruto/taxa/líquido quando aplicável.
7. **Saques** — escolher Dividendos ou Equipe, informar bruto, mostrar taxa e líquido antes da confirmação, CPF/chave Pix, janela operacional e prazo; acompanhar status.
8. **Rede** — resumo de indicados, ativos, volume e árvore com busca/filtros e níveis expansíveis; distinguir profundidade da rede do limite de seis níveis pagos. Visibilidade de nomes/telefones sujeita a política ainda pendente.
9. **Códigos** — inserir e resgatar, explicar crédito para Compra e restrições; listar resultado e histórico.
10. **Suporte** — lista de tickets, detalhe/conversa, abertura e acompanhamento; solicitação de alteração do CPF Pix.
11. **Conta e segurança** — dados pessoais, link de indicação, senha e configurações permitidas.

### Administração

1. **Visão geral operacional** — indicadores com período e origem claros; filas de depósitos, saques e tickets; atividades recentes.
2. **Usuários** — busca, perfil, rede, pacotes, carteiras e extratos; visão administrativa da conta claramente marcada e atribuída ao administrador real.
3. **Produtos e promoções** — versões, disponibilidade e descontos; confirmação antes de publicar alteração e indicação de que vale para novas compras (proposta D07).
4. **Carteiras, tetos e lançamentos** — consulta de bloqueado/liberado, consumo de teto, excedentes e histórico; ajustes por evento rastreável.
5. **Compras e depósitos** — filtros por status e meio de pagamento, preço integral/desconto/pago, confirmação Pix e conciliação.
6. **Saques** — pedidos, bruto, taxa, líquido, janela, prazo e resultado; estados incertos destacados.
7. **Rede e códigos** — vínculos, qualificação, alocações/perdas com motivo, limites e resgates.
8. **Suporte e auditoria** — tickets, solicitações de CPF; trilha de administrador, data, ação e valores anteriores/novos.

## Fluxos principais

### Compra de pacote

Produtos → detalhe → escolher Pix ou uma carteira suficiente → revisar preço integral/desconto/preço pago e condições → confirmar. Carteira: débito e aquisição na mesma operação; Pix: aguardando pagamento, depois confirmação e ativação única. Só aquisição confirmada ativa pacote e apura indicação direta. Mostrar recibo/histórico após sucesso.

### Depósito

Depositar → informar valor → gerar cobrança Pix → instruções/QR e validade fornecida pela integração → aguardando confirmação → crédito em Compra e recibo. Estados expirado, pagamento tardio, devolvido e inconclusivo seguem a política D08, ainda pendente.

### Saque

Carteira Dividendos ou Equipe → inserir bruto → validar mínimo/janela/saldo liberado → discriminar taxa e líquido → informar/revisar CPF Pix → confirmar reserva → acompanhamento. Se pedido estiver fora da janela ou abaixo do mínimo, explicar motivo e oferecer edição; não sugerir uso do saldo Compra.

### Código promocional

Códigos → inserir → validar validade, disponibilidade global e uso prévio → revisar valor e destino Compra → confirmar → recibo. Em corrida pelo último uso, uma resposta inequívoca: resgatado ou esgotado, sem crédito duplicado.

### Rede e rendimentos

Dashboard → pacote → progresso do teto, créditos lançados, bloqueados/liberados e relógio do ciclo individual → detalhe do lançamento. Rede → árvore inteira navegável; destacar que apenas seis níveis recebem unilevel. Qualificação por pacote individual e motivos de comissão perdida ficam explicáveis sem prometer recuperação futura.

### Tickets

Suporte → selecionar assunto → descrição/anexo opcional → enviar → protocolo e estado. Solicitação de troca de CPF deve indicar análise manual e não permitir alteração direta enquanto política não definir o processo.

## Estados e mensagens

Aplicar a cada tela os quatro estados, mantendo estrutura e contexto:

- **Carregando:** skeletons com rótulos/forma dos dados e texto curto; evitar indicadores infinitos sem explicação.
- **Vazio:** explicar por que ainda não há itens e oferecer ação pertinente (ex.: sem pacotes → Produtos; sem tickets → Abrir ticket).
- **Erro:** preservar dados já digitados, dizer o que falhou e permitir tentar novamente; erros financeiros mostram referência/status e evitam afirmar que a operação falhou quando o resultado é incerto.
- **Bloqueado:** explicar regra que impede a ação, saldo/tipo necessário ou horário; apontar caminho para resolver. Bloqueio de saldo, ciclo, qualificação, código vencido/esgotado e pacote encerrado devem ter mensagens próprias.
- **Disponível/concluído:** confirmação textual, valor e origem/destino, data e identificador consultável. Para Pix/saque, separar “solicitado”, “em processamento” e “pago”.

## Composição responsiva

- Desktop: navegação lateral compacta; conteúdo em grid; dados financeiros e atividade em colunas; rede em painel expansível.
- Mobile: barra superior simples, navegação inferior para as áreas principais, cards empilhados e tabelas convertidas em linhas-cartão com rótulos. Ações primárias fixas apenas quando não encobrem conteúdo.
- Prioridade da tela inicial: saldo utilizável e bloqueado claramente distintos → pacotes/tetos e liberação → atividade → métricas de rede.
- Em admin, tabelas densas com filtros acima, cabeçalho fixo e detalhe em painel lateral/tela própria; ações financeiras destrutivas ou irreversíveis ficam visualmente separadas e exigem resumo do impacto.

## Textos e salvaguardas de conteúdo

- Marcar qualquer ambiente com dados simulados como “DEMONSTRAÇÃO — valores e operações fictícios”. Não exibir Pix real ou instruções de pagamento em simulação.
- Preferir “taxa cadastrada”, “crédito calculado pela regra” e “teto do pacote” a linguagem de promessa. Não chamar estimativa de garantia, lucro ou retorno certo.
- Não inventar prazos, taxas, preços ou disponibilidade. Se indisponíveis na fonte/sistema, mostrar “não informado”/“aguardando configuração”.
- Separar regras confirmadas de propostas pendentes; decisões D01–D08 não devem ser apresentadas como aprovadas.

## Dependências para fechar o design

- Identidade visual aprovada, logotipo e autorização para nomes, escudos, imagens e outros materiais de marcas/equipes.
- Definição do formato de entrega inicial (protótipo navegável, versão local ou produção).
- Decisões D01–D08, em especial sequência dos eventos (D05), precisão/arredondamento (D06) e falhas financeiras (D08).
- Provedor Pix, política de privacidade e permissão de exibição de dados pessoais na rede.
- Fonte da receita e validação de viabilidade pelo responsável antes de preparar operação financeira real, conforme especificação.

## Ajustes recomendados para próxima revisão

1. Aprovar nome, marca, paleta e uso de propriedade intelectual antes de desenhar telas finais.
2. Validar decisões pendentes junto ao responsável do negócio; refletir no protótipo sem preencher lacunas por suposição.
3. Criar protótipo navegável começando por Dashboard → Produtos/Compra → Carteiras/Depósito/Saque → Rede/Códigos/Tickets e depois Admin.
4. Manter fixture demonstrativa identificada e sem integração com dinheiro real até haver provedor, políticas e validação operacional.
