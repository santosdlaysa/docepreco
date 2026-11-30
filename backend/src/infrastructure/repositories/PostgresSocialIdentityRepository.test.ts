import { pool } from '../database/connection';
import { PostgresSocialIdentityRepository } from './PostgresSocialIdentityRepository';

jest.mock('../database/connection', () => ({ pool: { connect: jest.fn() } }));
jest.mock('bcryptjs', () => ({ hash: jest.fn().mockResolvedValue('hash') }));

describe('Cadastro social no Postgres', () => {
  const query = jest.fn();
  const release = jest.fn();
  const repository = new PostgresSocialIdentityRepository();
  const identity = {
    provider: 'apple' as const,
    subject: 'apple-subject',
    email: 'doces@example.com',
    displayName: 'Doces',
    platform: 'ios' as const,
  };

  beforeEach(() => {
    query.mockReset();
    (pool.connect as jest.Mock).mockResolvedValue({ query, release });
  });

  it('não insere nenhuma conta na primeira etapa sem telefone', async () => {
    query.mockResolvedValue({ rows: [] });

    await expect(repository.findOrCreateUser(identity)).resolves.toEqual({ userId: null, isNew: false });
    expect(query).toHaveBeenCalledWith('ROLLBACK');
    expect(query.mock.calls.every(([sql]) => !sql.includes('INSERT'))).toBe(true);
  });

  it('grava o telefone no mesmo INSERT que cria a conta', async () => {
    query
      .mockResolvedValueOnce({ rows: [] }) // BEGIN
      .mockResolvedValueOnce({ rows: [] }) // vínculo existente
      .mockResolvedValueOnce({ rows: [] }) // conta existente
      .mockResolvedValueOnce({ rows: [{ id: 'new-user' }] }) // criação
      .mockResolvedValueOnce({ rows: [] }) // vínculo
      .mockResolvedValueOnce({ rows: [{ user_id: 'new-user' }] }) // confirmação do vínculo
      .mockResolvedValueOnce({ rows: [] }); // COMMIT

    await expect(repository.findOrCreateUser({ ...identity, phone: '5592999999999' }))
      .resolves.toEqual({ userId: 'new-user', isNew: true });

    expect(query).toHaveBeenCalledWith(
      expect.stringMatching(/INSERT INTO users \(company_name, email, password_hash, signup_platform, phone\)\s+VALUES \(\$1, \$2, \$3, \$4, \$5\)/),
      ['Doces', identity.email, 'hash', 'ios', '5592999999999'],
    );
    expect(query).toHaveBeenLastCalledWith('COMMIT');
  });
});
