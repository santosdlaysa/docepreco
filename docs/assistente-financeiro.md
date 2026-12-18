# Assistente DocePreço

O atalho na tela inicial do app e a opção no menu web ajudam clientes a usar o DocePreço e a simular custos, preços e resultados.

## Orientação sobre funcionalidades

O catálogo em `backend/src/domain/services/appHelpCatalog.ts` reúne instruções de uso para receitas, ingredientes, vendas, encomendas, produção, estoque, financeiro, loja e configurações. Atualize os textos quando os fluxos ou rótulos mudarem.

O assistente identifica o assunto da pergunta e responde com a orientação cadastrada. Pode pedir esclarecimentos quando não reconhece o assunto. Pedidos sobre código e informações internas não são atendidos. As orientações não executam ações na conta.

## Simulações e configuração

Configure `OPENAI_API_KEY` no backend para interpretação de perguntas menos diretas e sugestões de ingredientes. O modelo usa `RECIPE_AI_MODEL`, com padrão `gpt-4.1-mini`. A chave permanece no servidor. A pergunta pode ser enviada à OpenAI, assim como nomes de receitas nas simulações financeiras.

Sem a chave ou quando a API estiver indisponível, as orientações reconhecidas localmente e as simulações simples continuam disponíveis. Sugestões de ingredientes novos dependem da API.

Os cálculos usam os custos cadastrados ou os valores fornecidos na conversa. Embalagens, taxas, perdas, mão de obra e despesas precisam ser incluídos nos custos para que o resultado as considere. Receitas com sub-receitas aninhadas além de um nível exigem revisão do cadastro. Nenhuma venda ou receita é criada pela conversa.
