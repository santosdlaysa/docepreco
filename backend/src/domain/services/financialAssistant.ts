import { Recipe } from '../entities/Recipe';
import { Ingredient } from '../entities/Ingredient';
import { calculateRecipe } from './recipeCalculator';
import { CalculationResult } from '../entities/Calculation';

export type FinancialContext = { recipeId?: string; quantity?: number; salePrice?: number; margin?: number;
  draftName?: string; totalCost?: number; targetProfit?: number };
export type FinancialIntent = FinancialContext & { query?: string };

export function normalizeFinancialText(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

/** Conservative fallback when the language service is unavailable. */
export function parseFinancialQuestion(message: string, recipes: Pick<Recipe, 'id' | 'name'>[]): FinancialIntent {
  const normalized = normalizeFinancialText(message);
  let matches = recipes.filter(r => {
    const name = normalizeFinancialText(r.name);
    return !!name && (normalized.includes(name) ||
      normalized.split(' ').some(word => word.length > 3 && word.replace(/s$/, '') === name));
  })
    .sort((a, b) => b.name.length - a.name.length);
  const product = message.match(/\b(\d+)\s+(?:(?:unidades?|un)\s+(?:de\s+)?)?([a-zÀ-ÿ]+)\b/i);
  const quantity = message.match(/\b(\d+)\s*(?:unidades?|un\b|por[cç][oõ]es|geladinhos?|bolos?|doces?|copos?|brigadeiros?)\b/i)
    ?? (product && !/^(reais|real|por|de|r)$/i.test(product[2]) ? product : null);
  const price = message.match(/(?:vender|vendo|cobrar|pre[cç]o(?:\s+de)?|por)\s*(?:a\s+)?R\$\s*(\d+(?:[.,]\d+)?)/i);
  const margin = message.match(/margem\s*(?:de\s*)?(\d+(?:[.,]\d+)?)\s*%/i);
  const cost = message.match(/(?:custo\s+total|gastei|custou)\s*(?:de\s*)?R\$\s*(\d+(?:[.,]\d+)?)/i);
  const number = (s: string | undefined) => s ? Number(s.replace(',', '.')) : undefined;
  const isPricing = /\b(cobra|cobro|cobrar|vender|vendo|preco|valor|custa|custo)\b/.test(normalized);
  const productWord = product?.[2] && normalizeFinancialText(product[2]).replace(/s$/, '');
  if (!matches.length && isPricing && productWord && !/^(unidade|un|reai|real|por|de|r)$/.test(productWord)) {
    const candidates = recipes.filter(r => normalizeFinancialText(r.name).split(' ')[0].replace(/s$/, '') === productWord);
    if (candidates.length === 1) matches = candidates;
  }
  const draftName = !matches.length && isPricing && product && quantity && !/^(reais|real|por|de|r|unidades?|un)$/i.test(product[2])
    ? product[2].replace(/s$/i, '') : undefined;
  return { recipeId: matches[0]?.id, quantity: number(quantity?.[1]), salePrice: number(price?.[1]),
    margin: number(margin?.[1]), totalCost: number(cost?.[1]), draftName };
}

/** An explicitly hypothetical example when the actual production cost is unknown. */
export function pricingExample(quantity = 20, currency = 'BRL'): string {
  const units = Number.isSafeInteger(quantity) && quantity > 0 && quantity <= 100000 ? quantity : 20;
  const fmt = (n: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency }).format(n);
  return `Exemplo ilustrativo para ${units} unidades: se o custo total fosse ${fmt(units * 2)}, cada unidade custaria ${fmt(2)}. Com acréscimo de 50% sobre o custo, o preço seria ${fmt(3)} por unidade. Vendendo todas, o faturamento seria ${fmt(units * 3)} e o resultado antes de outras despesas seria ${fmt(units)}. Para calcular seu preço real, informe o custo total do lote ou selecione uma receita cadastrada.`;
}

export function isExampleFollowUp(message: string): boolean {
  return /^(me (?:de|da|dar|diz) (?:um |uma )?exemplo|(?:um )?exemplo|pode dar (?:um )?exemplo|mostre (?:um )?exemplo|quero (?:um )?exemplo)$/
    .test(normalizeFinancialText(message));
}

export function financialSimulation(recipe: Recipe, ingredients: Ingredient[], context: FinancialContext, computed?: CalculationResult) {
  const byId = new Map(ingredients.map(i => [i.id, i]));
  const missing = recipe.ingredients.filter(i => {
    const item = byId.get(i.ingredientId);
    return !item || !Number.isFinite(item.purchasePrice) || item.purchasePrice <= 0 || item.purchaseQuantity <= 0;
  });
  // Sub-recipes require their own cost calculation. Do not silently omit them.
  if (missing.length || (recipe.subRecipes.length && !computed) || (!recipe.ingredients.length && !recipe.subRecipes.length) || recipe.yield <= 0) {
    return { complete: false as const, missing: missing.map(i => i.ingredientName || 'Ingrediente sem custo'),
      hasSubRecipes: recipe.subRecipes.length > 0 };
  }
  const calculation = computed ?? calculateRecipe(recipe, byId);
  const quantity = Number.isSafeInteger(context.quantity) && context.quantity! > 0 && context.quantity! <= 100000
    ? context.quantity! : recipe.yield;
  // Existing recipe percentage is a markup on cost. An explicitly requested margin is on revenue.
  const margin = context.margin !== undefined && context.margin >= 0 && context.margin < 100 ? context.margin : undefined;
  const suggested = margin === undefined ? calculation.suggestedPrice : calculation.costPerUnit / (1 - margin / 100);
  const round = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;
  const price = round(context.salePrice !== undefined && context.salePrice > 0 && context.salePrice <= 1000000 ? context.salePrice : suggested);
  const unitProfit = price - calculation.costPerUnit;
  const targetUnits = context.targetProfit && unitProfit > 0 ? Math.ceil(context.targetProfit / unitProfit) : null;
  return { complete: true as const, quantity, targetUnits, costPerUnit: round(calculation.costPerUnit),
    totalCost: round(calculation.costPerUnit * quantity), suggestedPrice: round(suggested),
    salePrice: round(price), revenue: round(price * quantity), result: round((price - calculation.costPerUnit) * quantity),
    ingredients: [...recipe.ingredients.map(i => ({ name: byId.get(i.ingredientId)?.name || i.ingredientName || '', quantity: i.quantityUsed * quantity / recipe.yield, unit: i.unit })),
      ...recipe.subRecipes.map(i => ({ name: i.subRecipeName || 'Sub-receita', quantity: i.quantityUsed * quantity / recipe.yield, unit: i.unit }))] };
}
