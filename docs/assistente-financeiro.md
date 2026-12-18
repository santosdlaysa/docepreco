# Assistente financeiro

Disponível no app, pelo atalho na tela inicial, e no menu do web. O assistente consulta as receitas ativas da conta e simula custos, preços, quantidades e metas de resultado. Para receitas novas, pode sugerir ingredientes como rascunho e pedir o custo total informado pela pessoa.

## Configuração

Configure `OPENAI_API_KEY` no ambiente do backend. O modelo usa `RECIPE_AI_MODEL`, com padrão `gpt-4.1-mini`. A chave permanece no servidor. A API recebe a pergunta e nomes das receitas disponíveis para interpretar a solicitação. Sugestões de ingredientes podem exigir uma segunda chamada.

Se a OpenAI estiver indisponível, perguntas simples sobre receitas cadastradas ainda podem ser reconhecidas localmente. Sugestões de novas receitas dependem da API.

## Limites das estimativas

Os cálculos usam os custos cadastrados ou os valores fornecidos na conversa. Embalagens, taxas, perdas, mão de obra e despesas precisam ser incluídas nesses custos para que o resultado as considere. Receitas com sub-receitas aninhadas além de um nível exigem revisão do cadastro. Nenhuma venda ou receita é criada pela conversa.
