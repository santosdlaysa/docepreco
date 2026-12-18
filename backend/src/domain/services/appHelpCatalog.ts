export type AppHelpTopic = {
  title: string;
  aliases: string[];
  answer: string;
};

// Customer-facing guidance. Keep labels aligned with the app and review when screens change.
export const appHelpCatalog = {
  overview: {
    title: 'Conhecer o DocePreço',
    aliases: ['como usar o docepreco', 'como funciona o aplicativo', 'como usar o app', 'comecar no docepreco'],
    answer: 'Comece cadastrando seus ingredientes e preços. Depois crie uma receita com rendimento e quantidades para consultar custos e preços. Registre vendas e acompanhe o faturamento em Vendas. O menu também reúne encomendas, relatórios e outras ferramentas disponíveis no seu plano.',
  },
  cash: {
    title: 'Usar o caixa',
    aliases: ['abrir caixa', 'fechar caixa', 'sangria', 'suprimento', 'movimento de caixa'],
    answer: 'Na versão web, abra Caixa pelo menu. Informe o valor de abertura para iniciar uma sessão. Com o caixa aberto, consulte as vendas e registre sangrias ou suprimentos. Ao fechar, confira o valor informado e a diferença apresentada.',
  },
  recipes: {
    title: 'Cadastrar receitas',
    aliases: ['cadastrar receita', 'criar receita', 'nova receita', 'adicionar receita', 'registrar receita'],
    answer: 'Na tela inicial, toque em Nova receita ou abra Receitas e use a opção de adicionar. Informe o nome e o rendimento, adicione os ingredientes com as quantidades e unidades utilizadas. Se necessário, inclua custos adicionais e ajuste o preço sugerido. Confira o resumo e toque em Salvar receita. Cadastre os ingredientes antes ou use Cadastrar novo ingrediente durante o preenchimento.',
  },
  recipeEdit: {
    title: 'Editar uma receita',
    aliases: ['editar receita', 'alterar receita', 'corrigir receita', 'excluir receita', 'apagar receita'],
    answer: 'Abra Receitas e selecione a receita. Use a opção de editar para alterar nome, rendimento, ingredientes ou custos e salve as alterações. Para excluir, use a lixeira nos detalhes e confira a confirmação antes de prosseguir.',
  },
  ingredients: {
    title: 'Cadastrar ingredientes',
    aliases: ['cadastrar ingrediente', 'novo ingrediente', 'adicionar ingrediente', 'preco ingrediente', 'custo ingrediente'],
    answer: 'Abra Ingredientes e toque em adicionar, ou use Cadastrar ingrediente no início. Informe o nome, a quantidade comprada, a unidade de medida e o valor total pago pela compra. Por exemplo, para 1 kg de farinha por R$ 8, informe 1 kg e R$ 8. Confira e toque em Salvar.',
  },
  ingredientEdit: {
    title: 'Atualizar preço de ingrediente',
    aliases: ['editar ingrediente', 'alterar ingrediente', 'atualizar preco ingrediente', 'historico de preco', 'historico de ingrediente'],
    answer: 'Abra Ingredientes e selecione o ingrediente para editar os dados. Atualize a quantidade, unidade e valor total pago conforme a compra e salve. Na lista de ingredientes também há acesso ao histórico de preços.',
  },
  bases: {
    title: 'Receitas base e sub-receitas',
    aliases: ['sub receita', 'receita base', 'cadastrar receita base', 'juntar receita', 'recheio reutilizar'],
    answer: 'Em Receitas, selecione a categoria de bases para cadastrar uma preparação reutilizável, como um recheio. Ao criar ou editar outra receita, use Adicionar receita para juntar e informe a quantidade utilizada. Confira o rendimento de cada base.',
  },
  yield: {
    title: 'Informar o rendimento da receita',
    aliases: ['rendimento receita', 'rendimento da receita', 'o que e rendimento', 'quantas unidades rende'],
    answer: 'Rendimento é a quantidade de unidades que a receita inteira produz. Ao criar ou editar a receita, informe essa quantidade no campo Rendimento. Por exemplo, se a receita rende 20 brigadeiros, informe 20. O app usa esse número para calcular o custo por unidade.',
  },
  additionalCosts: {
    title: 'Incluir custos adicionais',
    aliases: ['custos adicionais', 'incluir embalagem', 'custo embalagem', 'mao de obra receita', 'energia receita'],
    answer: 'Ao criar ou editar uma receita, procure Custos adicionais. Inclua os gastos que fazem parte da produção, como embalagem, energia e mão de obra. Confira se cada valor se refere à receita ou à unidade conforme o campo e revise o custo calculado.',
  },
  missingRecipe: {
    title: 'Receita não aparece',
    aliases: ['receita nao aparece', 'receitas sumiram', 'receita sumiu', 'nao encontro receita'],
    answer: 'Abra Receitas e confira a busca e a categoria selecionada, incluindo receitas base. Verifique se está na conta correta e se o cadastro foi salvo. Se continuar ausente, atualize a lista e procure o suporte com o nome da receita.',
  },
  missingProfit: {
    title: 'Lucro não aparece',
    aliases: ['lucro nao aparece', 'lucro indisponivel', 'sem lucro calculado', 'por que nao mostra lucro'],
    answer: 'Confira se a venda foi registrada usando uma receita cadastrada e se ela tem rendimento e custos dos ingredientes preenchidos. Vendas avulsas sem custo entram no faturamento e ficam fora do lucro parcial. Consulte os detalhes da receita para revisar os custos.',
  },
  pricing: {
    title: 'Calcular preço de venda',
    aliases: ['precificar', 'formar preco', 'calcular preco', 'preco sugerido', 'acrescimo sobre custo', 'como cobrar', 'definir preco'],
    answer: 'Abra uma receita cadastrada e confira o rendimento, as quantidades e os preços dos ingredientes. Inclua os custos adicionais e ajuste o acréscimo sobre o custo. Confira o custo por unidade e o preço sugerido antes de salvar. Considere também taxas, embalagem, energia, perdas e seu trabalho.',
  },
  sales: {
    title: 'Registrar uma venda',
    aliases: ['registrar venda', 'cadastrar venda', 'lancar venda', 'nova venda', 'fazer venda', 'venda avulsa', 'produto avulso'],
    answer: 'No início, toque em Registrar venda. Escolha Receita para vender um item cadastrado ou Produto avulso para informar um nome manualmente. Preencha quantidade, preço unitário, data e forma de pagamento. Cliente e notas são opcionais. Confira o total e toque em Salvar venda.',
  },
  salesFilter: {
    title: 'Filtrar vendas por data',
    aliases: ['filtrar vendas', 'filtro de vendas', 'vendas por data', 'vendas de ontem', 'vendas de dias', 'historico de vendas'],
    answer: 'Abra Vendas e toque em Filtrar vendas por data. Informe a data inicial e, se quiser um intervalo, a data final. Toque em Aplicar filtro. Também pode usar Hoje, Todas, Mês ou Semana para consultar períodos rápidos.',
  },
  saleEdit: {
    title: 'Editar ou excluir uma venda',
    aliases: ['editar venda', 'alterar venda', 'corrigir venda', 'excluir venda', 'apagar venda'],
    answer: 'Abra Vendas e selecione a venda para editar os dados. Confira quantidade, preço e data e salve as alterações. Para excluir, mantenha a venda pressionada na lista do app e confira a confirmação. Revise o estoque após alterações.',
  },
  profit: {
    title: 'Entender o lucro das vendas',
    aliases: ['lucro das vendas', 'lucro parcial', 'lucro do dia', 'faturamento e lucro', 'calcular lucro', 'como funciona o lucro'],
    answer: 'O faturamento soma as vendas registradas. O lucro estimado usa o valor vendido e os custos atuais das receitas, considerando as despesas do período. Vendas avulsas sem custo entram no faturamento e ficam fora do lucro parcial. Para estimar o lucro do produto, cadastre a receita e selecione-a ao vender.',
  },
  orders: {
    title: 'Cadastrar encomendas',
    aliases: ['cadastrar encomenda', 'criar encomenda', 'nova encomenda', 'pedido cliente', 'registrar pedido', 'encomendas'],
    answer: 'Abra Encomendas e escolha adicionar. Informe o cliente, os produtos, as quantidades, os preços e os dados de entrega ou retirada. Confira os valores e o pagamento e toque em Salvar encomenda. Você também pode salvar como rascunho.',
  },
  orderStatus: {
    title: 'Acompanhar uma encomenda',
    aliases: ['status encomenda', 'entregar encomenda', 'editar encomenda', 'alterar encomenda', 'pagamento encomenda'],
    answer: 'Abra Encomendas e selecione o pedido. Confira os dados do cliente, a entrega e o pagamento. Use a edição para atualizar as informações e o andamento disponível. Salve depois de conferir os valores.',
  },
  clients: {
    title: 'Cadastrar clientes',
    aliases: ['cadastrar cliente', 'novo cliente', 'adicionar cliente', 'lista de clientes', 'aniversario cliente'],
    answer: 'Abra Clientes e toque em adicionar. Informe o nome e os dados de contato que desejar, como telefone, e-mail, aniversário e endereço. Confira as informações e toque em Salvar cliente.',
  },
  production: {
    title: 'Planejar produção',
    aliases: ['producao inteligente', 'planejar producao', 'plano de producao', 'lista de compras', 'quanto comprar', 'ingredientes para encomendas'],
    answer: 'Abra Produção inteligente no início. Escolha o período de entrega e toque em Gerar plano de produção. O plano reúne encomendas pendentes e em produção, mostra receitas e compara ingredientes necessários com o estoque. Você pode compartilhar a lista de compras e conferir as pendências.',
  },
  stock: {
    title: 'Consultar estoque',
    aliases: ['estoque', 'baixa de estoque', 'saldo de ingrediente', 'quantidade em estoque'],
    answer: 'Abra Estoque no início para consultar as quantidades disponíveis. Confira os ingredientes e suas unidades de medida. O controle de estoque permite acompanhar as baixas relacionadas às vendas de receitas. Consulte também Compras para registrar entradas de ingredientes, quando disponível no seu plano.',
  },
  finance: {
    title: 'Consultar o financeiro',
    aliases: ['financeiro', 'dre', 'resultado financeiro', 'fluxo financeiro', 'margem do negocio'],
    answer: 'Abra Financeiro no início, se disponível no seu plano. Escolha o período para consultar o resultado, o demonstrativo e o resultado por produto. Compras afetam o caixa, enquanto o custo dos produtos vendidos entra no demonstrativo. Confira também as despesas lançadas.',
  },
  expenses: {
    title: 'Registrar despesas',
    aliases: ['cadastrar despesa', 'nova despesa', 'lancar despesa', 'despesa recorrente', 'gastos fixos'],
    answer: 'Abra Financeiro e depois Despesas. Adicione uma despesa, informe descrição, valor, data, categoria e tipo de custo. Se for recorrente, confira os dados de recorrência. Toque em Salvar despesa.',
  },
  purchases: {
    title: 'Registrar compras',
    aliases: ['registrar compra', 'cadastrar compra', 'nova compra', 'entrada de ingrediente', 'nota de compra'],
    answer: 'Abra Financeiro e depois Compras. Adicione uma compra e informe fornecedor, data e ingredientes com quantidade e valor total. Confira desconto, frete e demais dados, se houver, e toque em Salvar compra.',
  },
  reports: {
    title: 'Consultar relatórios',
    aliases: ['relatorio', 'relatorios', 'graficos de vendas', 'analise de vendas'],
    answer: 'No início, abra Relatórios para consultar gráficos e análises do negócio. Confira o período e os dados exibidos. Para ver os lançamentos individuais, abra Vendas e use o filtro de data.',
  },
  store: {
    title: 'Configurar a loja online',
    aliases: ['loja online', 'ativar loja', 'configurar loja', 'link da loja', 'vitrine online'],
    answer: 'Abra Loja Online no início, se disponível no seu plano. Entre nas configurações da loja e complete os dados solicitados, incluindo a cidade. Cadastre os produtos e confira a vitrine e o link para seus clientes.',
  },
  storeProduct: {
    title: 'Adicionar produto à loja',
    aliases: ['produto na loja', 'adicionar produto loja', 'cadastrar produto loja', 'editar produto loja'],
    answer: 'Abra Loja Online e toque em Adicionar. Preencha os dados do produto e confira preço e disponibilidade antes de salvar. Para alterar um produto, selecione-o na lista da loja.',
  },
  seasons: {
    title: 'Preços sazonais',
    aliases: ['epocas', 'preco sazonal', 'sazonalidade', 'ajuste sazonal'],
    answer: 'Abra Épocas no início para consultar ou cadastrar um período sazonal. Informe os dados e o ajuste de preço desejado, confira as datas e salve. Revise os preços antes de divulgar seus produtos.',
  },
  tips: {
    title: 'Dicas de vendas',
    aliases: ['dicas de vendas', 'modelo de story', 'story instagram', 'divulgar produto'],
    answer: 'Abra Dicas de vendas no início, se disponível no seu plano. Explore as orientações de preço e os modelos de divulgação para redes sociais. Confira os dados e adapte o texto ao seu produto antes de compartilhar.',
  },
  settings: {
    title: 'Configurações da conta',
    aliases: ['perfil', 'configuracoes da conta', 'alterar dados da conta', 'trocar nome da empresa', 'configuracoes'],
    answer: 'Abra o ícone de perfil no início. Confira as opções de dados da conta e preferências disponíveis. Para moeda e unidades, procure as respectivas configurações e salve as alterações.',
  },
  password: {
    title: 'Alterar ou recuperar senha',
    aliases: ['alterar senha', 'trocar senha', 'esqueci senha', 'recuperar senha'],
    answer: 'Se estiver conectado, abra o perfil e procure Alterar senha. Se não conseguir entrar, use a opção de recuperar senha na tela de acesso e siga as instruções recebidas. Confira o e-mail cadastrado e a pasta de spam.',
  },
  units: {
    title: 'Unidades de medida',
    aliases: ['unidade de medida', 'trocar unidade', 'converter gramas', 'sistema de unidades', 'kg para gramas'],
    answer: 'Nas configurações de unidades, confira o sistema de medidas usado no app. Ao cadastrar ingredientes e receitas, escolha unidades compatíveis, como g e kg ou ml e L. Informe a quantidade na unidade selecionada.',
  },
  currency: {
    title: 'Alterar moeda',
    aliases: ['alterar moeda', 'trocar moeda', 'configurar moeda', 'moeda do app'],
    answer: 'Abra o perfil e procure as configurações de moeda. Selecione a moeda desejada e salve. Confira os valores apresentados nas receitas e vendas após a alteração.',
  },
  pdf: {
    title: 'Configurar PDF',
    aliases: ['pdf', 'exportar receita', 'imprimir receita', 'personalizar pdf'],
    answer: 'Procure as configurações de PDF no menu do app para ajustar a apresentação. Abra a receita e confira as opções de compartilhamento ou exportação disponíveis. Revise os dados antes de enviar o arquivo.',
  },
  plan: {
    title: 'Consultar plano',
    aliases: ['meu plano', 'assinatura', 'premium', 'plano master', 'cancelar plano', 'renovar plano', 'custa plano'],
    answer: 'Abra o perfil e entre em Meu plano para consultar sua assinatura e as opções disponíveis. Se a assinatura foi feita pela App Store ou Google Play, confira também as assinaturas na loja do aparelho para gerenciá-la.',
  },
  support: {
    title: 'Falar com suporte',
    aliases: ['suporte', 'atendimento', 'falar com atendente', 'contato do suporte', 'problema no app'],
    answer: 'Use a opção de suporte no app para entrar em contato com a equipe. Descreva o que aconteceu, em qual tela e, se possível, envie uma imagem sem dados sensíveis.',
  },
  notifications: {
    title: 'Consultar notificações',
    aliases: ['notificacao', 'notificacoes', 'sino de notificacoes', 'alertas'],
    answer: 'Toque no sino na tela inicial para abrir as notificações. Confira os avisos disponíveis e marque os que já leu conforme as opções da tela.',
  },
  referrals: {
    title: 'Indicar o DocePreço',
    aliases: ['indicacao', 'indicar aplicativo', 'convidar amigo', 'codigo de indicacao'],
    answer: 'Abra a opção de indicação no perfil para conferir o convite e as condições disponíveis. Compartilhe o link apresentado se quiser convidar outra pessoa.',
  },
} satisfies Record<string, AppHelpTopic>;

export type AppHelpTopicId = keyof typeof appHelpCatalog;

const helpExamples: Partial<Record<AppHelpTopicId, string>> = {
  recipes: 'Por exemplo, para cadastrar um brigadeiro que rende 20 unidades, abra Nova receita, escreva Brigadeiro, informe rendimento 20 e adicione as quantidades de leite condensado, chocolate e manteiga usadas no lote. Confira o custo e toque em Salvar receita.',
  ingredients: 'Por exemplo, se você comprou 1 kg de açúcar por R$ 5, abra Cadastrar ingrediente, informe Açúcar, quantidade 1, unidade kg e valor total R$ 5. Depois toque em Salvar.',
  sales: 'Por exemplo, para registrar 3 brigadeiros a R$ 4 cada, abra Registrar venda, selecione a receita ou Produto avulso, informe quantidade 3 e preço unitário R$ 4. Confira a data, a forma de pagamento e o total de R$ 12 antes de salvar.',
  yield: 'Se uma receita de brigadeiro produz 20 unidades, informe 20 em Rendimento. Se o lote custou R$ 40, o custo por unidade será R$ 2.',
  profit: 'Se uma receita custa R$ 2 por unidade e você vende 10 unidades por R$ 3 cada, o faturamento é R$ 30 e a diferença sobre o custo é R$ 10, antes de outras despesas.',
  missingProfit: 'Se você registrar uma venda avulsa de R$ 10 sem custo, ela entra no faturamento. Para calcular o resultado de um produto, cadastre a receita com seus custos e selecione-a ao vender.',
};

export function appHelpExample(topic: AppHelpTopicId): string | undefined {
  return helpExamples[topic];
}

export function isAppHelpTopic(value: unknown): value is AppHelpTopicId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(appHelpCatalog, value);
}
