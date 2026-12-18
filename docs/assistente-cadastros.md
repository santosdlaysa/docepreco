# Cadastros pela conversa

O Assistente DocePreço prepara ingredientes, receitas e vendas a partir de mensagens. A gravação acontece somente ao tocar em **Confirmar e salvar**, após revisar o resumo. Correções por mensagem substituem o resumo pendente. Descartar limpa o rascunho.

Uma compra como “comprei 1 kg de trigo por 7 reais e 2 latas de leite condensado” prepara o trigo e pergunta os dados ausentes do leite condensado. Não presume peso da lata nem preço. Se a resposta informar 395 g por lata e 6 reais cada, o cadastro usa 790 g e valor total de 12 reais.

Ingredientes existentes têm o custo atualizado, com aviso no resumo. Esse fluxo não lança uma compra no financeiro e não movimenta estoque.

Vendas exigem quantidade e preço, distinguindo valor unitário e total. A receita precisa existir na conta. Uma venda avulsa deve ser solicitada explicitamente. Data não informada usa o dia local do aparelho, exibido no resumo. Forma de pagamento e cliente são opcionais. Desconto em dinheiro é mostrado no resumo.

Receitas exigem nome, rendimento, ingredientes já cadastrados com quantidades e unidades compatíveis e acréscimo sobre custo. Custos adicionais informados exigem valor e indicação se são por unidade ou por receita. O assistente não inventa custos ou converte margem sobre venda em acréscimo sobre custo.

O recurso usa os endpoints autenticados existentes. Permanecem suas regras de autorização, plano e validação. A revisão pode conter até 15 ingredientes ou vendas e uma receita com até 40 ingredientes. Esses limites mantêm os resumos revisáveis e a resposta dentro do orçamento configurado.

Em caso de falha durante o salvamento, o app informa quantos pedidos tiveram sucesso e orienta conferir as listas. Não repete automaticamente pedidos que podem ter sido salvos antes de uma falha de conexão.

Verificação executada com testes automatizados de extração estruturada simulada, preparação, continuação da conversa, unidades, preços, vínculo aos cadastros e restrição dos caminhos de gravação. As publicações móveis preservam o runtime de cada build. A execução real no aparelho e as respostas do modelo em produção dependem de validação posterior.
