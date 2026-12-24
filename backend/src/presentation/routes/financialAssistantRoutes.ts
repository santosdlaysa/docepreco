import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { AuthRequest } from '../middleware/authMiddleware';
import { PostgresRecipeRepository } from '../../infrastructure/repositories/PostgresRecipeRepository';
import { PostgresIngredientRepository } from '../../infrastructure/repositories/PostgresIngredientRepository';
import { getInactiveRecipeIds } from '../../domain/services/recipeAccess';
import { FinancialContext, financialSimulation, normalizeFinancialText, isExampleFollowUp, pricingExample, parseFinancialQuestion } from '../../domain/services/financialAssistant';
import { appHelpCatalog, appHelpExample, isAppHelpTopic } from '../../domain/services/appHelpCatalog';
import { interpretAppHelp } from '../../infrastructure/services/appHelpInterpreter';
import { interpretFinancialQuestion, suggestIngredients } from '../../infrastructure/services/financialQuestionInterpreter';
import { CalculateRecipeUseCase } from '../../application/use-cases/calculation/CalculateRecipeUseCase';
import { answerDocePrecoQuestion, asksForInternals, recentConversation } from '../../infrastructure/services/docePrecoConversation';
import { interpretAssistantAction, prepareActionDraft, wantsAssistantAction } from '../../infrastructure/services/assistantActions';
import { assistantPlatform, recordAssistantUsage } from '../../infrastructure/services/assistantUsageService';

const router = Router();
const recipes = new PostgresRecipeRepository();
const ingredients = new PostgresIngredientRepository();
const limiter = rateLimit({ windowMs: 60 * 60 * 1000, max: 60, standardHeaders: true, legacyHeaders: false,
  keyGenerator: req => (req as AuthRequest).userId || req.ip || 'anonymous',
  message: { success: false, error: 'Limite de consultas atingido. Tente novamente mais tarde.' } });

router.post('/visit', async (req: AuthRequest, res) => {
  if (!req.impersonated) {
    try {
      await recordAssistantUsage(req.userId!, 'open', assistantPlatform(req.body?.platform ?? (req.headers.origin ? 'web' : 'mobile')));
    } catch (error) {
      console.error('[Assistant] Visit metric:', error);
    }
  }
  res.json({ success: true });
});

router.post('/', limiter, async (req: AuthRequest, res) => {
  const message = typeof req.body?.message === 'string' ? req.body.message.trim() : '';
  if (!message || message.length > 1000) {
    res.status(400).json({ success: false, error: 'Escreva uma pergunta de até 1000 caracteres.' }); return;
  }
  // The mobile app already sends the returned context on the next turn.
  const history = recentConversation(req.body?.context?.history);
  const sendJson = res.json.bind(res);
  res.json = (body: any) => {
    if (body?.success && body.data?.context && typeof body.data.reply === 'string') {
      body.data.context.history = recentConversation([
        ...history, { role: 'user', text: message }, { role: 'assistant', text: body.data.reply },
      ]);
    }
    if (body?.success && typeof body.data?.reply === 'string' && !req.impersonated) {
      void recordAssistantUsage(req.userId!, 'question', assistantPlatform(req.body?.platform ?? (req.headers.origin ? 'web' : 'mobile')),
        { question: message, reply: body.data.reply })
        .catch(error => console.error('[Assistant] Question metric:', error));
    }
    return sendJson(body);
  };
  try {
    const userId = req.userId!;
    const raw = req.body?.context ?? {};
    const currency = typeof req.body?.currency === 'string' && /^[A-Z]{3}$/.test(req.body.currency) ? req.body.currency : 'BRL';
    if (normalizeFinancialText(message).match(/^(cancelar|cancela|esqueca|deixa pra la)$/)) {
      res.json({ success: true, data: { context: {}, reply: 'Rascunho descartado. Nenhum cadastro foi salvo.' } }); return;
    }
    if (!asksForInternals(message) && wantsAssistantAction(message, raw.actionDraft)) {
      const localDate = typeof req.body?.localDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.localDate)
        ? req.body.localDate : new Date().toISOString().slice(0, 10);
      const [owned, all, inactive] = await Promise.all([ingredients.findAll(userId), recipes.findAll(userId), getInactiveRecipeIds(userId)]);
      const available = all.filter(r => !inactive.has(r.id));
      const draft = await interpretAssistantAction(message, history, raw.actionDraft, localDate,
        { ingredients: owned.slice(0, 200).map(i => i.name), recipes: available.slice(0, 200).map(r => r.name) });
      if (!draft) {
        res.json({ success: true, data: { context: { actionDraft: raw.actionDraft },
          reply: 'Não consegui preparar o cadastro agora. Nada foi salvo. Tente novamente ou use o cadastro pelo menu.' } }); return;
      }
      if (draft.kind !== 'none') {
        const preparation = prepareActionDraft(draft, owned, available, localDate, currency);
        res.json({ success: true, data: { context: { actionDraft: draft }, reply: preparation.reply, actions: preparation.actions } }); return;
      }
    }
    if (isExampleFollowUp(message) && (raw.helpTopic === 'pricing' || raw.recipeId || raw.draftName || raw.quantity)) {
      const quantity = Number.isSafeInteger(raw.quantity) && raw.quantity > 0 && raw.quantity <= 100000 ? raw.quantity : 20;
      const context = {
        helpTopic: 'pricing', quantity,
        ...(typeof raw.recipeId === 'string' ? { recipeId: raw.recipeId.slice(0, 100) } : {}),
        ...(typeof raw.draftName === 'string' ? { draftName: raw.draftName.slice(0, 100) } : {}),
      };
      res.json({ success: true, data: { context, reply: pricingExample(quantity, currency) } }); return;
    }
    const previousTopic: unknown = raw.helpTopic;
    if (isExampleFollowUp(message) && isAppHelpTopic(previousTopic)) {
      const example = appHelpExample(previousTopic);
      const reply = await answerDocePrecoQuestion(message, history, previousTopic);
      res.json({ success: true, data: { context: { helpTopic: previousTopic }, reply: reply ?? example
        ?? `Qual etapa de ${appHelpCatalog[previousTopic].title.toLowerCase()} você gostaria de ver em um exemplo?` } }); return;
    }
    const help = await interpretAppHelp(message, raw.helpTopic);
    if (help.kind === 'help') {
      const topic = appHelpCatalog[help.topic];
      const reply = await answerDocePrecoQuestion(message, history, help.topic);
      res.json({ success: true, data: { context: { helpTopic: help.topic }, reply: reply ?? topic.answer } });
      return;
    }
    const [all, inactive] = await Promise.all([recipes.findAll(userId), getInactiveRecipeIds(userId)]);
    const available = all.filter(r => !inactive.has(r.id));
    // A recipe name can be a follow-up to a financial question or a list of choices.
    if (help.kind === 'unknown') {
      const normalized = normalizeFinancialText(message);
      const recipeName = available.some(r => normalizeFinancialText(r.name) === normalized);
      const financialFollowUp = (raw.recipeId || raw.draftName) &&
        /\b(vender|venda|cobrar|preco|custo|lucro|margem|unidades|meta)\b/.test(normalized) &&
        /\d/.test(normalized);
      if (!recipeName && !financialFollowUp) {
        const reply = asksForInternals(message) ? null : await answerDocePrecoQuestion(message, history, raw.helpTopic);
        res.json({ success: true, data: { context: {}, reply: reply ?? 'Posso ajudar a usar as funcionalidades do DocePreço e a simular custos e preços. Qual tela ou tarefa você quer conhecer? Por exemplo, cadastrar receitas, registrar vendas, consultar estoque ou planejar a produção.' } });
        return;
      }
    }
    const number = (v: unknown, max: number) => typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= max ? v : undefined;
    const previous: FinancialContext = {
      recipeId: available.some(r => r.id === raw.recipeId) ? raw.recipeId : undefined,
      quantity: number(raw.quantity, 100000), salePrice: number(raw.salePrice, 1000000), margin: number(raw.margin, 99),
      draftName: typeof raw.draftName === 'string' ? raw.draftName.slice(0, 100) : undefined,
      totalCost: number(raw.totalCost, 100000000),
      targetProfit: number(raw.targetProfit, 100000000),
    };
    const localIntent = parseFinancialQuestion(message, available);
    if (localIntent.draftName && localIntent.quantity) {
      const options = available.filter(r => normalizeFinancialText(r.name).split(' ')[0].replace(/s$/, '') === localIntent.draftName);
      if (options.length > 1) {
        res.json({ success: true, data: { context: { quantity: localIntent.quantity },
          reply: 'Encontrei mais de uma receita parecida. Qual delas você quer usar para calcular o preço?',
          choices: options.slice(0, 30).map(r => r.name) } }); return;
      }
    }
    const intent = await interpretFinancialQuestion(message, available, previous);
    const changed = (!!intent.recipeId && intent.recipeId !== previous.recipeId) ||
      (!!intent.draftName && intent.draftName !== previous.draftName);
    const context: FinancialContext = { ...(changed ? (!previous.recipeId && !previous.draftName ? { quantity: previous.quantity } : {}) : previous),
      ...Object.fromEntries(Object.entries(intent).filter(([, v]) => v !== undefined)) };
    if (intent.recipeId) { delete context.draftName; delete context.totalCost; }
    if (intent.draftName) delete context.recipeId;
    if (previous.quantity && intent.quantity && previous.quantity !== intent.quantity && !intent.totalCost) delete context.totalCost;
    if (context.draftName && !context.recipeId) {
      const fmt = (n: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency }).format(n);
      const wantsIngredients = /\b(ingredientes|ingrediente|materiais|material)\b/.test(normalizeFinancialText(message));
      const suggestion = wantsIngredients && (changed || intent.quantity) ? await suggestIngredients(context.draftName, context.quantity) : null;
      const lines = [`Simulação de ${context.draftName}`];
      if (suggestion) lines.push(`Sugestão inicial de ingredientes e materiais, a conferir:\n${suggestion}`);
      if (!context.quantity) lines.push('Quantas unidades você pretende produzir?');
      else if (!context.totalCost) {
        lines.push(pricingExample(context.quantity, currency));
        lines.push('Qual foi o custo total do seu lote, incluindo ingredientes, embalagem e demais gastos?');
      }
      else {
        const unit = context.totalCost / context.quantity;
        lines.push(`Custo por unidade: ${fmt(unit)}. Custo do lote: ${fmt(context.totalCost)}.`);
        if (context.margin !== undefined) lines.push(`Preço sugerido por unidade com margem de ${context.margin}% sobre a venda: ${fmt(unit / (1 - context.margin / 100))}.`);
        if (context.salePrice !== undefined) lines.push(`Resultado estimado do lote ao vender por ${fmt(context.salePrice)} a unidade: ${fmt((context.salePrice - unit) * context.quantity)}.`);
        if (context.targetProfit) {
          const price = context.salePrice ?? (context.margin !== undefined ? unit / (1 - context.margin / 100) : undefined);
          if (price === undefined) lines.push('Informe o preço de venda por unidade ou a margem desejada para calcular a meta.');
          else if (price <= unit) lines.push('Com esse preço não há lucro por unidade para alcançar a meta.');
          else lines.push(`Para atingir ${fmt(context.targetProfit)} de resultado estimado, venda pelo menos ${Math.ceil(context.targetProfit / (price - unit))} unidades.`);
        }
        if (context.margin === undefined && context.salePrice === undefined) lines.push('Qual margem percentual sobre a venda você deseja, ou por quanto pretende vender cada unidade?');
      }
      if (!suggestion && changed) lines.push('Confira os ingredientes da receita e inclua embalagens, energia, mão de obra, perdas e taxas nos custos.');
      lines.push('Esta é uma simulação com os valores informados. Nenhum cadastro foi alterado.');
      res.json({ success: true, data: { context, reply: lines.join('\n\n') } }); return;
    }
    const recipe = available.find(r => r.id === context.recipeId);
    if (!recipe) {
      res.json({ success: true, data: { context: { helpTopic: 'pricing', quantity: context.quantity }, reply: available.length
        ? 'Qual receita você quer analisar? Informe o nome de uma receita cadastrada.'
        : 'Ainda não há receitas disponíveis. Cadastre uma receita com ingredientes, rendimento e custos para fazer a simulação.',
        choices: available.slice(0, 30).map(r => r.name) } }); return;
    }
    const owned = await ingredients.findAll(userId);
    // Validate all costs before using the existing calculator, including one level of sub-recipes.
    const subs = await Promise.all(recipe.subRecipes.map(s => recipes.findById(s.subRecipeId, userId)));
    const valid = (r: typeof recipe) => r.yield > 0 && r.ingredients.every(i => {
      const item = owned.find(x => x.id === i.ingredientId);
      return !!item && item.purchasePrice > 0 && item.purchaseQuantity > 0;
    });
    const validSubs = subs.every(s => s && !inactive.has(s.id) && valid(s) && s.subRecipes.length === 0 && s.ingredients.length > 0);
    if (!valid(recipe) || !validSubs || (!recipe.ingredients.length && !recipe.subRecipes.length)) {
      res.json({ success: true, data: { context, reply: `Para calcular ${recipe.name}, confira o rendimento e os preços e quantidades de todos os ingredientes, inclusive das sub-receitas. Não é possível estimar o custo com segurança enquanto faltarem dados.` } }); return;
    }
    const calculation = await new CalculateRecipeUseCase(recipes, ingredients).execute(recipe.id, userId);
    const simulation = financialSimulation(recipe, owned, context, calculation);
    if (!simulation.complete) throw new Error('Incomplete calculation');
    let formatter: Intl.NumberFormat;
    try { formatter = new Intl.NumberFormat('pt-BR', { style: 'currency', currency }); }
    catch { formatter = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }); }
    const fmt = (n: number) => formatter.format(n);
    const list = simulation.ingredients.map(i => `• ${i.name}: ${Number(i.quantity.toFixed(3)).toLocaleString('pt-BR')} ${i.unit}`).join('\n');
    const reply = [
      `${recipe.name} para ${simulation.quantity} unidade(s)`,
      `Custo por unidade: ${fmt(simulation.costPerUnit)}`,
      `Custo total estimado: ${fmt(simulation.totalCost)}`,
      `Preço sugerido por unidade: ${fmt(simulation.suggestedPrice)}`,
      `Venda simulada por unidade: ${fmt(simulation.salePrice)}`,
      `Faturamento simulado: ${fmt(simulation.revenue)}`,
      `Resultado estimado sobre os custos cadastrados: ${fmt(simulation.result)}`,
      ...(context.targetProfit ? [simulation.targetUnits === null
        ? 'Não há resultado positivo por unidade para alcançar a meta com esse preço.'
        : `Para atingir ${fmt(context.targetProfit)} de resultado estimado, venda pelo menos ${simulation.targetUnits} unidades.`] : []),
      ...(simulation.result < 0 ? ['Atenção: o preço simulado está abaixo do custo.'] : []),
      `Ingredientes e bases necessários para essa quantidade:\n${list}`,
      'Confira embalagens, mão de obra, energia, perdas, taxas e despesas que ainda não estejam nos custos cadastrados. A simulação depende desses dados.',
    ].join('\n\n');
    res.json({ success: true, data: { context, reply, simulation } });
  } catch {
    res.status(500).json({ success: false, error: 'Não foi possível calcular agora. Confira os dados da receita e tente novamente.' });
  }
});
export default router;
