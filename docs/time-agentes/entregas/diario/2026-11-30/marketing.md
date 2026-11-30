# Marketing — ativação até a primeira receita

**Data:** 30/11/2026 · **Prioridade:** P1 · **Status:** plano pronto; público e envio não autorizados/verificados.

## Ação proposta

Oferecer ajuda pontual a pessoas que já criaram conta, ainda não têm receita cadastrada e podem receber comunicação pelo canal escolhido. A hipótese a testar é que uma orientação curta sobre ingredientes, rendimento e custos adicionais reduz a dificuldade de começar. Não há evidência atual para afirmar que essa é a principal causa de abandono.

- **Público:** conta ativa, sem receita cadastrada no momento da seleção, sem atendimento técnico aberto e com consentimento válido para o canal. Revalidar tudo imediatamente antes de qualquer contato; não usar lista antiga.
- **Canal e oferta:** ajuda educativa, sem desconto, prazo ou promessa comercial. Canal depende de permissão confirmada; não selecionar usuários automaticamente.
- **Ação desejada:** cadastrar os ingredientes, criar uma receita própria e conferir o resultado calculado.
- **Critério de saída:** interromper após primeira receita, recusa, pedido para não receber contato ou abertura de incidente de suporte.
- **Prazo sugerido:** observar sete dias completos a partir de uma eventual exposição; é proposta de teste, não prazo de campanha aprovado.
- **Critério de sucesso proposto:** a taxa de primeira receita em sete dias supera a do grupo de experiência habitual, sem aumento de recusas ou reclamações. Definir tamanho de amostra e comparação antes de iniciar; com volume insuficiente, marcar como inconclusivo.

## Medição e lacunas

Indicador proposto: contas elegíveis que criaram a primeira receita em sete dias / contas elegíveis expostas. Comparar com uma coorte de experiência habitual, se houver volume e atribuição confiáveis; divulgar tamanho da amostra e incerteza.

No código consultado há contagem de receitas e eventos de conversão para bloqueio/visualização/clique/checkout, mas não encontrei um evento explícito de “primeira receita criada”. A contagem atual de receitas não reconstrói necessariamente a primeira criação histórica. Antes de avaliar efeito, validar histórico/coorte, consentimento, entrega de mensagens e forma de atribuição. Sem esses dados, não chamar visitas, respostas ou cadastros de ativação.

**Fontes:** `mobile/src/presentation/screens/BeginnerGuideScreen.tsx`, `CreateRecipeScreen.tsx`, `mobile/src/data/api/conversionApi.ts`, `backend/src/infrastructure/services/conversionService.ts` e materiais de ativação de 25/11. Nenhum contato, publicação ou investimento foi feito.
# Plano de execução: primeira receita

## Experimento proposto

Trabalhar apenas com contas criadas há até sete dias, sem receita salva, e validar consentimento antes de qualquer contato. Separar aleatoriamente o público elegível entre grupo de contato e grupo de controle, mantendo a experiência normal para o controle. Enviar uma única mensagem pelo canal autorizado e interromper contatos após a primeira receita, recusa ou reclamação.

## Medição e decisão

Indicador principal: proporção que salva a primeira receita em até sete dias, analisada por intenção de tratar. Proposta inicial de sucesso: aumento relativo de 15% frente ao controle, sem aumento material em descadastros, reclamações ou falhas de entrega. Esse limite é uma hipótese para planejar o teste, não um resultado; ajustar após conhecer a linha de base e dimensionar a amostra. Se a amostra não permitir conclusão, classificar como inconclusivo. Antes de iniciar, confirmar que o evento de primeira receita é registrado de forma confiável.

## Material produzido

Carrossel educativo em cinco telas, com instruções de cadastro de ingredientes, rendimento, custos adicionais e salvamento. A chamada final orienta começar na tela de ingredientes e tocar em “Montar receita e calcular preço”. Revisar a arte para remover nomes e valores reais de clientes antes de qualquer publicação.
