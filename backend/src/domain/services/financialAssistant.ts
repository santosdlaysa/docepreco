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
  const matches = recipes.filter(r => normalized.includes(normalizeFinancialText(r.name)))
    .sort((a, b) => b.name.length - a.name.length);
  const quantity = message.match(/\b(\d+)\s*(?:unidades?|un\b|por[cç][oõ]es|geladinhos?|bolos?|doces?|copos?)\b/i);
  const price = message.match(/(?:vender|vendo|cobrar|pre[cç]o(?:\s+de)?|por)\s*(?:a\s+)?R\$\s*(\d+(?:[.,]\d+)?)/i);
  const margin = message.match(/margem\s*(?:de\s*)?(\d+(?:[.,]\d+)?)\s*%/i);
  const number = (s: string | undefined) => s ? Number(s.replace(',', '.')) : undefined;
  return { recipeId: matches[0]?.id, quantity: number(quantity?.[1]), salePrice: number(price?.[1]), margin: number(margin?.[1]) };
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
