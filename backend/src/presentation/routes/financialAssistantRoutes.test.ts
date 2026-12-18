import express from 'express';
import request from 'supertest';
import { PostgresRecipeRepository } from '../../infrastructure/repositories/PostgresRecipeRepository';
import { getInactiveRecipeIds } from '../../domain/services/recipeAccess';
import router from './financialAssistantRoutes';

jest.mock('../../infrastructure/repositories/PostgresRecipeRepository', () => ({
  PostgresRecipeRepository: jest.fn().mockImplementation(() => ({ findAll: jest.fn() })),
}));
jest.mock('../../infrastructure/repositories/PostgresIngredientRepository', () => ({
  PostgresIngredientRepository: jest.fn().mockImplementation(() => ({})),
}));
jest.mock('../../domain/services/recipeAccess', () => ({ getInactiveRecipeIds: jest.fn() }));

const app = express();
app.use(express.json());
app.use((req, _res, next) => { (req as any).userId = 'test-user'; next(); });
app.use(router);
const originalKey = process.env.OPENAI_API_KEY;
beforeEach(() => {
  delete process.env.OPENAI_API_KEY;
  (getInactiveRecipeIds as jest.Mock).mockResolvedValue(new Set());
  (PostgresRecipeRepository as jest.Mock).mock.results[0].value.findAll.mockResolvedValue([]);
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
