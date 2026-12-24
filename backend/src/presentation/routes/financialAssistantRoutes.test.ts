import express from 'express';
import request from 'supertest';
import { PostgresRecipeRepository } from '../../infrastructure/repositories/PostgresRecipeRepository';
import { PostgresIngredientRepository } from '../../infrastructure/repositories/PostgresIngredientRepository';
import { getInactiveRecipeIds } from '../../domain/services/recipeAccess';
import router from './financialAssistantRoutes';
import { recordAssistantUsage } from '../../infrastructure/services/assistantUsageService';
jest.mock('../../infrastructure/services/assistantUsageService', () => ({
  ...jest.requireActual('../../infrastructure/services/assistantUsageService'),
  recordAssistantUsage: jest.fn().mockResolvedValue(undefined),
}));

jest.mock('../../infrastructure/repositories/PostgresRecipeRepository', () => ({
  PostgresRecipeRepository: jest.fn().mockImplementation(() => ({ findAll: jest.fn() })),
}));
jest.mock('../../infrastructure/repositories/PostgresIngredientRepository', () => ({
  PostgresIngredientRepository: jest.fn().mockImplementation(() => ({ findAll: jest.fn() })),
}));
jest.mock('../../domain/services/recipeAccess', () => ({ getInactiveRecipeIds: jest.fn() }));

const app = express();
app.use(express.json());
app.use((req, _res, next) => { (req as any).userId = 'test-user'; next(); });
app.use(router);
const originalKey = process.env.OPENAI_API_KEY;
beforeEach(() => {
  (recordAssistantUsage as jest.Mock).mockClear();
  delete process.env.OPENAI_API_KEY;
  (getInactiveRecipeIds as jest.Mock).mockResolvedValue(new Set());
  (PostgresRecipeRepository as jest.Mock).mock.results[0].value.findAll.mockResolvedValue([]);
  (PostgresIngredientRepository as jest.Mock).mock.results[0].value.findAll.mockResolvedValue([]);
});
afterAll(() => {
  if (originalKey === undefined) delete process.env.OPENAI_API_KEY;
  else process.env.OPENAI_API_KEY = originalKey;
});

test('pedido de preço sem receita oferece exemplo hipotético e pede custo real', async () => {
  const response = await request(app).post('/').send({ message: 'Quanto cobra por 20 brigadeiros', currency: 'BRL' });
  expect(response.status).toBe(200);
  expect(response.body.data.context).toMatchObject({ quantity: 20, draftName: 'brigadeiro' });
  expect(response.body.data.reply).toContain('Exemplo ilustrativo para 20 unidades');
  expect(response.body.data.reply).toContain('60,00');
  const next = await request(app).post('/').send({ message: 'Me dar um exemplo', context: response.body.data.context });
  expect(next.body.data.reply).toContain('Exemplo ilustrativo para 20 unidades');
});

test('continua com o custo real informado', async () => {
  const response = await request(app).post('/').send({ message: 'Custo total R$ 40',
    context: { draftName: 'brigadeiro', quantity: 20 } });
  expect(response.status).toBe(200);
  expect(response.body.data.reply).toContain('Custo por unidade:');
  expect(response.body.data.reply).toContain('2,00');
});

test('responde dúvidas do aplicativo com IA e preserva o contexto da conversa', async () => {
  process.env.OPENAI_API_KEY = 'test-key';
  const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({
    ok: true, json: async () => ({ status: 'completed', output: [{ type: 'message',
      content: [{ type: 'output_text', text: 'Informe o rendimento e adicione os ingredientes.' }] }] }),
  } as Response);
  try {
    const first = await request(app).post('/').send({ message: 'Como cadastrar receitas?' });
    expect(first.body.data.reply).toContain('Informe o rendimento');
    expect(first.body.data.context.history).toHaveLength(2);
    await request(app).post('/').send({ message: 'Pode explicar melhor?', context: first.body.data.context });
    const lastCall = fetchMock.mock.calls[fetchMock.mock.calls.length - 1];
    const payload = JSON.parse((lastCall[1] as RequestInit).body as string);
    expect(JSON.parse(payload.input).recentTurns[0].text).toBe('Como cadastrar receitas?');
    expect(JSON.parse(payload.input).reference.some((r: { title: string }) => r.title === 'Cadastrar receitas')).toBe(true);
  } finally {
    fetchMock.mockRestore();
    delete process.env.OPENAI_API_KEY;
  }
});

test('mantém orientação local quando a IA está indisponível', async () => {
  process.env.OPENAI_API_KEY = 'test-key';
  const fetchMock = jest.spyOn(global, 'fetch').mockRejectedValue(new Error('offline'));
  try {
    const response = await request(app).post('/').send({ message: 'Como cadastrar receitas?' });
    expect(response.status).toBe(200);
    expect(response.body.data.reply).toContain('Nova receita');
  } finally {
    fetchMock.mockRestore();
    delete process.env.OPENAI_API_KEY;
  }
});

test('prepara ingredientes e continua rascunho sem executar gravações', async () => {
  process.env.OPENAI_API_KEY = 'test-key';
  const draft = { kind: 'ingredients', sales: [], recipe: null, purchases: [
    { name: 'Trigo', packageCount: 1, quantityPerPackage: 1, unit: 'kg', price: 7, priceType: 'total' },
    { name: 'Leite condensado', packageCount: 2, quantityPerPackage: null, unit: null, price: null, priceType: null },
  ] };
  const fetchMock = jest.spyOn(global, 'fetch').mockResolvedValue({ ok: true,
    json: async () => ({ status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify(draft) }] }] }),
  } as Response);
  try {
    const first = await request(app).post('/').send({ message: 'Comprei 1 kg de trigo por 7 reais e 2 latas de leite condensado', localDate: '2026-12-18' });
    expect(first.status).toBe(200);
    expect(first.body.data.actions).toEqual([]);
    expect(first.body.data.reply).toContain('Leite condensado: informe');
    draft.purchases[1] = { ...draft.purchases[1], quantityPerPackage: 395, unit: 'g', price: 6, priceType: 'package' };
    const next = await request(app).post('/').send({ message: 'Cada lata tem 395g e custou 6 reais', context: first.body.data.context, localDate: '2026-12-18' });
    expect(next.body.data.actions).toHaveLength(2);
    expect(next.body.data.actions[1].payload).toMatchObject({ purchaseQuantity: 790, purchasePrice: 12 });
    const payload = JSON.parse((fetchMock.mock.calls[1][1] as RequestInit).body as string);
    expect(JSON.parse(payload.input).previousDraft.purchases).toHaveLength(2);
    expect(fetchMock.mock.calls.every(call => call[0] === 'https://api.openai.com/v1/responses')).toBe(true);
  } finally { fetchMock.mockRestore(); delete process.env.OPENAI_API_KEY; }
});

test('records the exact successful question and reply for the admin history', async () => {
  const response = await request(app).post('/').send({ message: ' Como cadastrar receitas? ', platform: 'web' });
  expect(response.status).toBe(200);
  expect(recordAssistantUsage).toHaveBeenCalledWith('test-user', 'question', 'web',
    { question: 'Como cadastrar receitas?', reply: response.body.data.reply });
});

test('does not record invalid questions', async () => {
  const response = await request(app).post('/').send({ message: '' });
  expect(response.status).toBe(400);
  expect(recordAssistantUsage).not.toHaveBeenCalled();
});

test('does not record admin impersonation in the user history', async () => {
  const impersonated = express();
  impersonated.use(express.json());
  impersonated.use((req, _res, next) => {
    (req as any).userId = 'test-user';
    (req as any).impersonated = true;
    next();
  });
  impersonated.use(router);
  const response = await request(impersonated).post('/').send({ message: 'Como cadastrar receitas?' });
  expect(response.status).toBe(200);
  expect(recordAssistantUsage).not.toHaveBeenCalled();
});

test('a recording failure does not prevent the assistant from replying', async () => {
  (recordAssistantUsage as jest.Mock).mockRejectedValueOnce(new Error('database offline'));
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    const response = await request(app).post('/').send({ message: 'Como cadastrar receitas?' });
    expect(response.status).toBe(200);
    expect(response.body.data.reply).toBeTruthy();
    expect(log).toHaveBeenCalledWith('[Assistant] Question metric:', expect.any(Error));
  } finally { log.mockRestore(); }
});
