# Produção complementar — 30/11/2026

Este complemento reúne os materiais desenvolvidos pelos agentes para transformar as demandas do dia em entregas utilizáveis. São propostas e textos preparados; não representam campanha publicada, mensagens enviadas, números de produção ou resultados observados.

## Marketing — teste para ativação da primeira receita

**Público proposto:** contas criadas há até sete dias, sem receita salva, somente após confirmar consentimento para contato.

**Desenho:** separar aleatoriamente as contas elegíveis entre grupo que recebe um único contato e grupo de controle, que mantém a experiência normal. Interromper o contato após a primeira receita, recusa ou reclamação.

**Métrica principal:** proporção de pessoas que salva a primeira receita em até sete dias, comparando os grupos por intenção de tratar. A proposta inicial de sucesso é aumento relativo de 15% frente ao controle, sem aumento material de descadastros, reclamações ou falhas de entrega. Esse percentual é uma hipótese de planejamento, não um resultado; ajustar à linha de base e ao tamanho de amostra. Amostra insuficiente significa resultado inconclusivo. Confirmar antes que o evento de primeira receita esteja sendo registrado corretamente.

## Conteúdo — carrossel educativo

1. **Sua primeira receita começa com algo que você já prepara.**
2. **Separe os ingredientes.** Informe o que entra na receita e quanto você usa.
3. **Conte quanto rende.** Preencha a quantidade produzida para o DocePreço calcular com base nesses dados.
4. **Revise os custos adicionais.** Inclua outros custos da receita, se houver.
5. **Salve para calcular.** No cadastro de ingredientes, toque em “Montar receita e calcular preço” e siga o fluxo até salvar.

**Legenda:** Você não precisa começar cadastrando tudo. Escolha uma receita que já conhece, informe os ingredientes, as quantidades e o rendimento. Se fizer sentido, inclua custos adicionais. Depois, salve para consultar o cálculo feito com os dados informados. Comece pela tela de ingredientes e toque em “Montar receita e calcular preço”.

**Revisão antes de publicar:** a captura disponível contém nomes e valores reais. Sanitizar ou substituir por dados fictícios antes de usar em peça pública.

## Copy — mensagens para canal autorizado

Usar apenas com consentimento verificado. Limite proposto: uma mensagem, sem link, e interromper diante de recusa ou após a primeira receita.

**Opção A (WhatsApp):**

> Vamos montar sua primeira receita? Escolha algo que você já prepara. Cadastre os ingredientes, informe quanto usa e quantas unidades rende. Depois, salve para ver os custos calculados. Se travar em alguma etapa, responda por aqui.

**Opção B (WhatsApp):**

> Comece por uma receita conhecida: informe os ingredientes e o rendimento. Você também pode incluir custos adicionais antes de salvar. O DocePreço calcula o custo com base nos dados informados. Quer ajuda para começar?

Contar novamente os caracteres no canal e no formato final antes do envio; nenhuma mensagem foi enviada.

## Atendimento — resposta ao usuário

> Olá! Vamos identificar em que etapa isso acontece. Para montar a primeira receita, informe o nome, o rendimento e pelo menos um ingrediente ou uma base. Depois toque em Salvar Receita. O que aparece quando você tenta salvar: alguma mensagem, o botão fica carregando ou o aplicativo fecha? Se puder, envie uma captura ou gravação mostrando a etapa e a mensagem. Não envie senha nem código de acesso.

**Triagem interna:** registrar modelo, sistema operacional, versão do app, etapa exata, texto do erro e horário aproximado. Classificar como falha ao abrir, validação, salvamento ou após salvar. Não orientar limpeza de dados ou reinstalação antes de avaliar o relato.

## Comercial — abordagem contextual

Somente depois da primeira receita salva, caso a pessoa pergunte voluntariamente sobre planos e haja autorização para contato. Primeiro conferir as opções vigentes.

> Que bom que você conseguiu montar sua primeira receita. Quer que eu confira as opções atuais para ver se algum recurso atende ao que você precisa?

Se houver dificuldade para salvar a receita, direcionar primeiro ao suporte; não misturar a resolução técnica com oferta comercial.

## Suporte — roteiro reproduzível

Em ambiente de teste autorizado, tentar salvar uma receita válida; confirmar que rendimento zero e ausência de ingrediente ou subreceita exibem validações compreensíveis. Para entrada válida que falhar, correlacionar a resposta do `POST /recipes` com os registros disponíveis, protegendo dados pessoais. Confirmar se a receita aparece na lista e se os detalhes abrem.

Esta é uma proposta de roteiro baseada em revisão estática do código. Não foi executada em dispositivo, produção ou conta de cliente; não comprova correção do problema relatado.

## Financeiro e cobranças — conciliação segura

1. No painel administrativo, consultar somente **Assinaturas** e anotar data, hora, fuso, filtros e período exibido.
2. Tratar os totais do painel como assinaturas registradas, não como prova de pagamento liquidado. Para conciliar caixa, usar o relatório oficial do provedor com bruto, taxas/ajustes, estornos, líquido, lote e data.
3. Recalcular valores em centavos por moeda e conferir estornos e contestação. `app_sync` não comprova pagamento.
4. Não abrir cobrança sem status, período, valor, moeda, confirmação oficial do pagamento, estorno/contestação e consentimento/canal aplicável.

**Matriz de decisão:** assinatura paga ativa: não cobrar; renovação futura: não antecipar cobrança; expirada ou cancelada: não tratar como dívida; renovação falha: verificar pagamento posterior em fonte oficial; pendente: aguardar; comprovante ou duplicidade/contestação: pausar e conciliar; compra via Apple/Google: conferir na loja de origem; dados inconclusivos: não contatar como devedor.

O painel não foi acessado nesta rodada. Não há totais ou situação financeira atual confirmados. Se o painel continuar indisponível, solicitar pelo fluxo autorizado a restauração do acesso ou exportação agregada, sem compartilhar senha em chat. Nenhuma consulta de produção, transação ou contato de cobrança foi realizado.

## Verificações e limites

- Materiais são rascunhos internos, sujeitos a conferência do fluxo atual do app antes de publicação ou atendimento em escala.
- O teste de suporte é roteiro, não execução nem teste automatizado.
- O experimento depende de consentimento válido, instrumentação do evento e amostra suficiente.
- Valores, estados de assinatura e reconciliação financeira permanecem sem validação por indisponibilidade do painel.
- Não houve publicação, envio a clientes, alteração financeira nem teste em produção.
