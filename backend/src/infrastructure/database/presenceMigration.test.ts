import { ensurePresenceColumns } from './presenceMigration';

const mockQuery = jest.fn();
jest.mock('./connection', () => ({
  pool: { query: (...args: unknown[]) => mockQuery(...args) },
}));

describe('colunas de presença', () => {
  beforeEach(() => mockQuery.mockReset());

  it('prepara as colunas de forma idempotente em uma única operação', async () => {
    mockQuery.mockResolvedValue({});
    await ensurePresenceColumns();
    expect(mockQuery).toHaveBeenCalledTimes(1);
    const sql = mockQuery.mock.calls[0][0];
    expect(sql).toContain('ALTER TABLE users');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS last_presence_at TIMESTAMPTZ NULL');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT TRUE');
  });

  it('propaga falhas para registro na inicialização', async () => {
    mockQuery.mockRejectedValue(new Error('permission denied'));
    await expect(ensurePresenceColumns()).rejects.toThrow('permission denied');
  });
});
