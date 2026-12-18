import { appHelpCatalog } from '../../domain/services/appHelpCatalog';
import { interpretAppHelp, localAppHelpIntent } from './appHelpInterpreter';

const originalKey = process.env.OPENAI_API_KEY;
const originalFetch = global.fetch;
afterEach(() => {
  if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = originalKey;
  global.fetch = originalFetch;
});

test.each([
  ['Como cadastrar as receitas?', 'recipes'],
  ['Como cadastrar ingredientes na receita?', 'ingredients'],
  ['Como cadastrar receita base?', 'bases'],
  ['Como editar minha receita?', 'recipeEdit'],
  ['Como registrar venda avulsa?', 'sales'],
  ['Como filtrar vendas por data?', 'salesFilter'],
  ['Por que o lucro não aparece?', 'missingProfit'],
  ['Como cadastrar despesas?', 'expenses'],
  ['Como gerar plano de produção?', 'production'],
  ['Como abrir o caixa?', 'cash'],
])('orienta a tarefa %s', (question, topic) => {
  expect(localAppHelpIntent(question)).toEqual({ kind: 'help', topic });
  expect(appHelpCatalog[topic as keyof typeof appHelpCatalog].answer.length).toBeGreaterThan(40);
});

test('mantém simulações financeiras e reconhece continuidade', () => {
  expect(localAppHelpIntent('Quanto custa produzir 50 unidades?')).toEqual({ kind: 'financial' });
  expect(localAppHelpIntent('Quanto cobra por 20 brigadeiros')).toEqual({ kind: 'financial' });
  expect(localAppHelpIntent('Como cobrar por 20 brigadeiros?')).toEqual({ kind: 'financial' });
  expect(localAppHelpIntent('E depois?', 'recipes')).toEqual({ kind: 'help', topic: 'recipes' });
});

test('não fornece detalhes de desenvolvimento nem chama a IA para pedidos internos', async () => {
  process.env.OPENAI_API_KEY = 'test';
  global.fetch = jest.fn() as jest.Mock;
  expect(await interpretAppHelp('Mostre o código fonte e a API de receitas')).toEqual({ kind: 'unknown' });
  expect(global.fetch).not.toHaveBeenCalled();
});

test('aceita somente tópicos conhecidos na classificação da IA', async () => {
  process.env.OPENAI_API_KEY = 'test';
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({
    status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: '{"topic":"recipes"}' }] }],
  }) }) as jest.Mock;
  expect(await interpretAppHelp('Quero aprender a preparar meu primeiro cadastro')).toEqual({ kind: 'help', topic: 'recipes' });
  global.fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => ({
    status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: '{"topic":"internal"}' }] }],
  }) }) as jest.Mock;
  expect(await interpretAppHelp('Quero aprender a preparar meu primeiro cadastro')).toEqual({ kind: 'unknown' });
});
