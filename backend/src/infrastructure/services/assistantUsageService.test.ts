import { pool } from '../database/connection';
import { getAssistantQuestions, recordAssistantUsage } from './assistantUsageService';

jest.mock('../database/connection', () => ({ pool: { query: jest.fn() } }));
const query = pool.query as jest.Mock;
beforeEach(() => { query.mockReset(); query.mockResolvedValue({ rows: [] }); });

test('stores the question and reply in the same usage event', async () => {
  await recordAssistantUsage('user-id', 'question', 'web', { question: 'Qual meu custo?', reply: 'Confira os ingredientes.' });
  expect(query.mock.calls[0][1]).toEqual(['user-id', 'question', 'web', 'Qual meu custo?', 'Confira os ingredientes.']);
});

test('visits do not store conversation text', async () => {
  await recordAssistantUsage('user-id', 'open', 'mobile', { question: 'ignored', reply: 'ignored' });
  expect(query.mock.calls[0][1]).toEqual(['user-id', 'open', 'mobile', null, null]);
});

test('paginates with a lookahead and preserves legacy events with null text', async () => {
  query.mockResolvedValue({ rows: Array.from({ length: 21 }, (_, index) => ({ id: String(index), question: null, reply: null })) });
  const result = await getAssistantQuestions(7, 2);
  expect(query.mock.calls[0][1]).toEqual([7, 21, 20]);
  expect(query.mock.calls[0][0]).toContain("e.event_type = 'question'");
  expect(query.mock.calls[0][0]).toContain("America/Manaus");
  expect(query.mock.calls[0][0]).toContain('ORDER BY e.created_at DESC, e.id DESC');
  expect(result.items).toHaveLength(20);
  expect(result.items[0]).toMatchObject({ question: null, reply: null });
  expect(result.hasMore).toBe(true);
});

test('empty pages do not offer a next page', async () => {
  expect(await getAssistantQuestions(30, 1)).toEqual({ page: 1, limit: 20, hasMore: false, items: [] });
});
