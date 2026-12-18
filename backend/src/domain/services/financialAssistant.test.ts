import { financialSimulation, parseFinancialQuestion, pricingExample, isExampleFollowUp } from './financialAssistant';
import { Recipe } from '../entities/Recipe';
import { Ingredient } from '../entities/Ingredient';

const ingredient: Ingredient = { id: 'i', name: 'Leite', purchasePrice: 10, purchaseQuantity: 1000,
  unit: 'ml', createdAt: new Date(), updatedAt: new Date() };
const recipe: Recipe = { id: 'r', name: 'Geladinho de leite', yield: 10, profitMargin: 50, isProduct: true,
  ingredients: [{ ingredientId: 'i', quantityUsed: 1000, unit: 'ml' }], additionalCosts: [],
  subRecipes: [], createdAt: new Date(), updatedAt: new Date() };

test('identifica receita, quantidade e preço informado', () => {
  expect(parseFinancialQuestion('Quanto cobrar por 50 unidades de Geladinho de leite? Vou vender por R$ 4,50', [recipe]))
    .toMatchObject({ recipeId: 'r', quantity: 50, salePrice: 4.5 });
});

test('entende a pergunta de preço com produto conhecido ou novo', () => {
  expect(parseFinancialQuestion('Quanto cobra por 20 brigadeiros', []))
    .toMatchObject({ quantity: 20, draftName: 'brigadeiro' });
  expect(parseFinancialQuestion('Quanto cobra por 20 brigadeiros', [{ ...recipe, name: 'Brigadeiro gourmet' }]))
    .toMatchObject({ quantity: 20, recipeId: 'r' });
  expect(parseFinancialQuestion('Custo total R$ 40', [])).toMatchObject({ totalCost: 40, draftName: undefined });
});

test('exemplo deixa explícito que o custo é hipotético', () => {
  expect(isExampleFollowUp('Me dar um exemplo')).toBe(true);
  expect(isExampleFollowUp('Como cadastrar uma receita?')).toBe(false);
  const example = pricingExample(20);
  expect(example).toContain('Exemplo ilustrativo para 20 unidades');
  expect(example).toContain('se o custo total fosse');
  expect(example).toContain('60,00');
});
test('calcula custos, preço e lista proporcional', () => {
  const result = financialSimulation(recipe, [ingredient], { quantity: 50, salePrice: 4.5 });
  expect(result).toMatchObject({ complete: true, costPerUnit: 1, totalCost: 50, suggestedPrice: 1.5,
    revenue: 225, result: 175, ingredients: [{ name: 'Leite', quantity: 5000, unit: 'ml' }] });
});
test('margem sobre venda usa a fórmula correspondente', () => {
  expect(financialSimulation(recipe, [ingredient], { margin: 20 })).toMatchObject({ suggestedPrice: 1.25 });
});
test('calcula unidades necessárias para a meta e evita meta sem lucro', () => {
  expect(financialSimulation(recipe, [ingredient], { salePrice: 2, targetProfit: 10 })).toMatchObject({ targetUnits: 10 });
  expect(financialSimulation(recipe, [ingredient], { salePrice: 1, targetProfit: 10 })).toMatchObject({ targetUnits: null });
});
test('não calcula lucro quando faltam custos', () => {
  expect(financialSimulation(recipe, [], {})).toMatchObject({ complete: false });
  expect(financialSimulation(recipe, [{ ...ingredient, purchasePrice: 0 }], {})).toMatchObject({ complete: false });
});
