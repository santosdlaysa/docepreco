# Suporte — revisão do fluxo de primeira receita

**Data:** 30/11/2026 · **Status:** revisão do código concluída; nenhum defeito de gravação reproduzido.

## Fluxo e evidência

- O guia de iniciante apresenta três passos e encaminha para cadastro de ingrediente, criação de receita e consulta de receitas.
- O formulário de receita requer nome, rendimento e pelo menos um ingrediente; custos adicionais são opcionais. O texto localizado confirma o botão **Salvar Receita**.
- Há contagem de receitas no guia, mas os passos “receita” e “acréscimo/margem” usam a mesma condição `recipesCount >= 1`; isso confirma existência de receita, não que a pessoa viu ou entendeu o resultado.
- O guia chama `showInterstitial()` automaticamente ao abrir. O anúncio só aparece se estiver carregado e se a conta não for Premium nem demo. É um ponto para observar em teste de onboarding; a inspeção estática não reproduz exibição em aparelho.
- Não encontrei evento explícito para criação da primeira receita no conjunto de conversão consultado.

## Orientação de triagem

Se a pessoa disser que não conseguiu salvar, pedir etapa, mensagem de erro, plataforma e versão. Não solicitar credenciais, não pedir para reinstalar ou apagar dados sem avaliar risco de perda. Se salvar mas o resultado parecer estranho, verificar unidade, quantidades, rendimento e custos informados antes de atribuir a causa ao cálculo.

## Verificação

Leitura de código e referências locais; nenhuma alteração de código foi necessária nesta revisão e não houve teste em dispositivo, produção ou conta real. Não identifiquei erro reproduzível de salvamento. Recomendação para QA futuro: testar primeiro cadastro Free, guia com anúncio disponível/indisponível, salvamento, retorno ao guia e exibição do resultado, registrando separadamente se o resultado foi visto.
