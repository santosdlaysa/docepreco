import express from 'express';
import jwt from 'jsonwebtoken';
import request from 'supertest';
import checkinRoutes from '../presentation/routes/checkinRoutes';

const mockQuery = jest.fn();
jest.mock('../infrastructure/database/connection', () => ({
  pool: { query: (...args: unknown[]) => mockQuery(...args) },
}));

const app = express();
app.use(checkinRoutes);
const endpoint = '/admin/checkin/entries';
const userId = '11111111-1111-1111-1111-111111111111';
const adminEmail = process.env.ADMIN_EMAIL || 'santosdlaysa@gmail.com';
const jwtSecret = 'checkin-admin-test-jwt';
const adminSecret = 'checkin-admin-test-secret';

function bearer() {
  return `Bearer ${jwt.sign({ userId }, jwtSecret, { expiresIn: '1h' })}`;
}

describe('Lista de check-ins no admin', () => {
  const originalJwtSecret = process.env.JWT_SECRET;
  const originalAdminSecret = process.env.DOCEPRECO_ADMIN_SECRET;

  beforeAll(() => {
    process.env.JWT_SECRET = jwtSecret;
    process.env.DOCEPRECO_ADMIN_SECRET = adminSecret;
  });

  afterAll(() => {
    if (originalJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalJwtSecret;
    if (originalAdminSecret === undefined) delete process.env.DOCEPRECO_ADMIN_SECRET;
    else process.env.DOCEPRECO_ADMIN_SECRET = originalAdminSecret;
  });

  beforeEach(() => mockQuery.mockReset());

  it('nega acesso sem autenticação e com JWT de usuário comum', async () => {
    await request(app).get(endpoint).expect(401);
    expect(mockQuery).not.toHaveBeenCalled();

    mockQuery.mockResolvedValueOnce({ rows: [{ email: 'confeitaria@example.com' }] });
    await request(app).get(endpoint).set('Authorization', bearer()).expect(401);
    expect(mockQuery).toHaveBeenCalledTimes(1);
  });

  it('lista também quem ainda não foi premiado e usa o dia da campanha por padrão', async () => {
    const day = '2026-12-03';
    const checkins = [
      { userId, companyName: 'Confeitaria teste', email: 'teste@example.com', rewarded: false },
      { userId: '22222222-2222-2222-2222-222222222222', companyName: null, email: 'premio@example.com', rewarded: true },
    ];
    mockQuery
      .mockResolvedValueOnce({ rows: [{ email: adminEmail }] })
      .mockResolvedValueOnce({ rows: [{ day, today: day, total: 2, checkins }] });

    await request(app).get(endpoint).set('Authorization', bearer())
      .expect('Cache-Control', 'no-store')
      .expect(200, { success: true, data: { day, today: day, total: 2, checkins, page: 1, pageSize: 50 } });

    expect(mockQuery).toHaveBeenNthCalledWith(2, expect.stringContaining('America/Sao_Paulo'), [null, 50, 0]);
    expect(mockQuery.mock.calls[1][0]).toContain('FROM activity_checkins c');
    expect(mockQuery.mock.calls[1][0]).toContain('r.user_id = c.user_id AND r.day = c.day');
  });

  it('filtra por data e pagina a lista sem alterar a contagem do dia', async () => {
    const day = '2026-11-30';
    const today = '2026-12-03';
    const checkins = [{ userId, companyName: null, email: 'teste@example.com', rewarded: false }];
    mockQuery.mockResolvedValueOnce({ rows: [{ day, today, total: 51, checkins }] });

    await request(app).get(endpoint).query({ day, page: '2' }).set('x-admin-secret', adminSecret)
      .expect(200, { success: true, data: { day, today, total: 51, checkins, page: 2, pageSize: 50 } });
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining('LIMIT $2 OFFSET $3'), [day, 50, 50]);
  });

  it.each([
    { day: '2026-02-29' },
    { day: '0000-01-01' },
    { day: '03/12/2026' },
    { day: ['2026-11-30', '2026-12-01'] },
    { page: '0' },
    { page: '1.5' },
  ])('rejeita filtros inválidos (%j)', async (query) => {
    await request(app).get(endpoint).query(query).set('x-admin-secret', adminSecret).expect(400);
    expect(mockQuery).not.toHaveBeenCalled();
  });
});
