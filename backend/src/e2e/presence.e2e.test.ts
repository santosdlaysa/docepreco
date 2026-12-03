import express from 'express';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { listOnlineUsers, recordPresence } from '../presentation/controllers/PresenceController';
import { adminMiddleware } from '../presentation/middleware/adminMiddleware';
import { authWithoutActivityMiddleware } from '../presentation/middleware/authMiddleware';

const mockQuery = jest.fn();
jest.mock('../infrastructure/database/connection', () => ({
  pool: { query: (...args: unknown[]) => mockQuery(...args) },
}));

const userId = '11111111-1111-1111-1111-111111111111';
const otherId = '22222222-2222-2222-2222-222222222222';
const jwtSecret = 'presence-test-jwt';
const adminSecret = 'presence-test-admin';

function createApp() {
  const app = express();
  app.use(express.json());
  app.post('/auth/presence', authWithoutActivityMiddleware, recordPresence);
  app.get('/admin/online-users', adminMiddleware, listOnlineUsers);
  return app;
}

function bearer(impersonated = false) {
  return `Bearer ${jwt.sign({ userId, imp: impersonated }, jwtSecret, { expiresIn: '1h' })}`;
}

describe('Presença online', () => {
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
  beforeEach(() => {
    mockQuery.mockReset();
    mockQuery.mockResolvedValue({ rows: [] });
  });

  it('exige autenticação para gravar ou listar presença', async () => {
    const app = createApp();
    await request(app).post('/auth/presence').expect(401);
    await request(app).get('/admin/online-users').expect(401);
    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('atualiza a conta do token sem registrar outro usuário ou mexer no último acesso', async () => {
    await request(createApp())
      .post('/auth/presence')
      .set('Authorization', bearer())
      .send({ userId: otherId })
      .expect(204);

    expect(mockQuery).toHaveBeenCalledTimes(1);
    expect(mockQuery).toHaveBeenCalledWith(expect.stringContaining('SET last_presence_at = NOW()'), [userId]);
    expect(mockQuery.mock.calls[0][0]).toContain('COALESCE(is_active, TRUE)');
    expect(mockQuery.mock.calls[0][0]).toContain("INTERVAL '10 seconds'");
  });

  it('ignora sessões impersonadas pelo administrador', async () => {
    await request(createApp())
      .post('/auth/presence')
      .set('Authorization', bearer(true))
      .expect(204);

    expect(mockQuery).not.toHaveBeenCalled();
  });

  it('retorna ao admin a atividade dos últimos 60 segundos sem cache', async () => {
    const users = [{
      id: userId, companyName: 'Confeitaria teste', email: 'teste@example.com',
      lastSignalAt: '2026-12-03T14:00:00.000Z',
    }];
    mockQuery.mockResolvedValueOnce({ rows: users });

    await request(createApp())
      .get('/admin/online-users')
      .set('x-admin-secret', adminSecret)
      .expect('Cache-Control', 'no-store')
      .expect(200, { success: true, data: { users, windowSeconds: 60 } });

    expect(mockQuery).toHaveBeenCalledWith(
      expect.stringContaining("last_presence_at > NOW() - ($1::integer * INTERVAL '1 second')"),
      [60],
    );
  });
});
