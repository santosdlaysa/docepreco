import { prepareActionDraft, ActionDraft, wantsAssistantAction, interpretAssistantAction } from './assistantActions';

const empty: ActionDraft = { kind: 'ingredients', purchases: [], sales: [], recipe: null };
const wheat = { name: 'Trigo', packageCount: 1, quantityPerPackage: 1, unit: 'kg', price: 7, priceType: 'total' as const };
const milk = { name: 'Leite condensado', packageCount: 2, quantityPerPackage: null, unit: null, price: null, priceType: null };
const ingredient = { id: 'mine', name: 'Leite condensado', unit: 'g' } as any;
const recipe = { id: 'my-recipe', name: 'Brigadeiro', isProduct: true } as any;
const today = '2026-12-18';

test('compra do exemplo pede dados das latas sem disponibilizar salvamento parcial', () => {
  const result = prepareActionDraft({ ...empty, purchases: [wheat, milk] }, [], [], today);
  expect(result.reply).toContain('Trigo: 1 kg');
  expect(result.reply).toContain('7,00');
  expect(result.reply).toContain('Leite condensado: informe');
  expect(result.actions).toEqual([]);
});

test('compra com embalagens converte quantidade e preço por lata corretamente', () => {
  const result = prepareActionDraft({ ...empty, purchases: [wheat, { ...milk, quantityPerPackage: 395, unit: 'g', price: 6, priceType: 'package' }] }, [ingredient], [], today);
  expect(result.actions).toHaveLength(2);
  expect(result.actions[1]).toMatchObject({ method: 'PUT', path: '/ingredients/mine',
    payload: { purchaseQuantity: 790, purchasePrice: 12, unit: 'g' } });
  expect(result.reply).toContain('Atualizar custo');
  expect(result.reply).toContain('Não registra uma compra no financeiro');
});

test('venda usa receita da conta e valor total para calcular o preço unitário', () => {
  const draft: ActionDraft = { ...empty, kind: 'sales', sales: [{ name: 'Brigadeiros', custom: false, quantity: 20,
    price: 60, priceType: 'total', date: null, paymentMethod: 'pix', clientName: 'Ana' }] };
  const result = prepareActionDraft(draft, [], [recipe], today);
  expect(result.actions[0]).toMatchObject({ path: '/sales', payload: { recipeId: 'my-recipe', quantitySold: 20,
    salePrice: 3, saleDate: today, paymentMethod: 'pix', clientName: 'Ana' } });
  expect(prepareActionDraft(draft, [], [], today).actions).toEqual([]);
  expect(prepareActionDraft({ ...draft, sales: [{ ...draft.sales[0], priceType: null }] }, [], [recipe], today).actions).toEqual([]);
});

test('venda avulsa é explícita e não exige receita', () => {
  const result = prepareActionDraft({ ...empty, kind: 'sales', sales: [{ name: 'Doce avulso', custom: true,
    quantity: 2, price: 4, priceType: 'unit', date: today, paymentMethod: null, clientName: null }] }, [], [], today);
  expect(result.actions[0].payload.recipeId).toBeNull();
  expect(result.reply).toContain('sem lucro calculado');
});

test('receita usa ingredientes existentes e exige rendimento e acréscimo explícitos', () => {
  const draft: ActionDraft = { ...empty, kind: 'recipe', recipe: { name: 'Brigadeiro', yield: 20, markup: null,
    ingredients: [{ name: 'Leite condensado', quantity: 395, unit: 'g' }] } };
  expect(prepareActionDraft(draft, [ingredient], [], today).actions).toEqual([]);
  const result = prepareActionDraft({ ...draft, recipe: { ...draft.recipe!, markup: 50 } }, [ingredient], [], today);
  expect(result.actions[0].payload).toMatchObject({ yield: 20, profitMargin: 50, ingredients: [{ ingredientId: 'mine', quantityUsed: 395, unit: 'g' }] });
  expect(prepareActionDraft({ ...draft, recipe: { ...draft.recipe!, markup: 50 } }, [], [], today).actions).toEqual([]);
});

test('dúvidas e simulações continuam sendo perguntas, sem iniciar gravações', () => {
  expect(wantsAssistantAction('Como cadastrar uma venda?')).toBe(false);
  expect(wantsAssistantAction('Me dê um exemplo de compra')).toBe(false);
  expect(wantsAssistantAction('Comprei 1 kg de trigo por 7,00')).toBe(true);
  expect(wantsAssistantAction('Quero lançar uma venda')).toBe(true);
  expect(wantsAssistantAction('Cada lata tem 395g e custou 6 reais', empty)).toBe(true);
});

test('descontos e custos adicionais são revisados sem inventar seu escopo', () => {
  const sale = prepareActionDraft({ ...empty, kind: 'sales', sales: [{ name: 'Brigadeiro', custom: false,
    quantity: 20, price: 3, priceType: 'unit', discount: 5, date: today, paymentMethod: 'pix', clientName: null }] }, [], [recipe], today);
  expect(sale.actions[0].payload.discount).toBe(5);
  expect(sale.reply).toContain('55,00');
  const draft: ActionDraft = { ...empty, kind: 'recipe', recipe: { name: 'Brigadeiro', yield: 20, markup: 50,
    ingredients: [{ name: 'Leite condensado', quantity: 395, unit: 'g' }], additionalCosts: [{ name: 'Embalagem', value: 5, costType: null }] } };
  expect(prepareActionDraft(draft, [ingredient], [], today).actions).toEqual([]);
  draft.recipe!.additionalCosts![0].costType = 'recipe';
  expect(prepareActionDraft(draft, [ingredient], [], today).actions[0].payload.additionalCosts).toEqual([{ name: 'Embalagem', value: 5, costType: 'recipe' }]);
});

test('não inventa um rascunho quando a API falha', async () => {
  const original = process.env.OPENAI_API_KEY;
  process.env.OPENAI_API_KEY = 'test';
  const mock = jest.spyOn(global, 'fetch').mockRejectedValue(new Error('offline'));
  try { expect(await interpretAssistantAction('Comprei trigo', [], null, today)).toBeNull(); }
  finally { mock.mockRestore(); if (original === undefined) delete process.env.OPENAI_API_KEY; else process.env.OPENAI_API_KEY = original; }
});
