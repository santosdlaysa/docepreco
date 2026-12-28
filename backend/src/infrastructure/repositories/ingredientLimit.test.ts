jest.mock('../database/connection', () => ({ pool: { connect: jest.fn() } }));

import { pool } from '../database/connection';
import { PostgresIngredientRepository } from './PostgresIngredientRepository';
import { IngredientLimitError } from '../../domain/services/premium';
import { CreateIngredientDTO } from '../../domain/entities/Ingredient';

const data: CreateIngredientDTO = { name: 'Farinha', purchaseQuantity: 1, purchasePrice: 5, unit: 'kg' };
const query = jest.fn();
const release = jest.fn();

beforeEach(() => {
  jest.clearAllMocks();
  query.mockReset();
  (pool.connect as jest.Mock).mockResolvedValue({ query, release });
});

it.each([
  [false, null, 4, true],
  [false, null, 5, false],
  [false, null, 9, false],
  [true, new Date('2000-01-01'), 5, false],
  [true, null, 50, true],
  [true, new Date('2099-01-01'), 50, true],
])('respeita acesso ativo e quantidade %s %s %s', async (premium, until, count, allowed) => {
  query.mockImplementation(async (sql: string) => {
    if (sql.includes('FOR UPDATE')) return { rows: [{ is_premium: premium, premium_until: until }] };
    if (sql.includes('COUNT(*)')) return { rows: [{ count }] };
    if (sql.includes('INSERT INTO ingredients')) return { rows: [{ id: 'i1', purchase_quantity: '1', purchase_price: '5', unit: 'kg' }] };
    return { rows: [] };
  });
  const operation = new PostgresIngredientRepository().create(data, 'u1');
  if (allowed) await expect(operation).resolves.toMatchObject({ id: 'i1' });
  else await expect(operation).rejects.toBeInstanceOf(IngredientLimitError);
  const statements = query.mock.calls.map(([sql]) => String(sql));
  expect(statements[0]).toBe('BEGIN');
  expect(statements[1]).toContain('FOR UPDATE');
  expect(statements.at(-1)).toBe(allowed ? 'COMMIT' : 'ROLLBACK');
  expect(statements.some(sql => sql.includes('INSERT INTO ingredients'))).toBe(allowed);
  expect(release).toHaveBeenCalledTimes(1);
});
