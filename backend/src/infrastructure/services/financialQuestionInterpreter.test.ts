import { interpretFinancialQuestion, suggestIngredients } from './financialQuestionInterpreter';

const originalKey = process.env.OPENAI_API_KEY;
const originalFetch = global.fetch;
afterEach(() => {
  if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = originalKey;
  global.fetch = originalFetch;
});
test('interpreta a resposta estruturada da OpenAI e valida números informados', async () => {
  process.env.OPENAI_API_KEY = 'test';
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({
    status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text',
      text: JSON.stringify({ recipeId: 'r', quantity: 50, salePrice: 999, margin: null, draftName: null, totalCost: null, targetProfit: null }) }] }],
  }) }) as jest.Mock;
  const result = await interpretFinancialQuestion('50 unidades de Geladinho', [{ id: 'r', name: 'Geladinho' }], {});
  expect(result).toMatchObject({ recipeId: 'r', quantity: 50, salePrice: undefined });
  expect(global.fetch).toHaveBeenCalledTimes(1);
});
test('continua com a receita cadastrada quando a IA falha', async () => {
  process.env.OPENAI_API_KEY = 'test';
  global.fetch = jest.fn().mockRejectedValue(new Error('offline')) as jest.Mock;
  expect(await interpretFinancialQuestion('Geladinho', [{ id: 'r', name: 'Geladinho' }], {}))
    .toMatchObject({ recipeId: 'r' });
  expect(await suggestIngredients('Geladinho')).toBeNull();
});
