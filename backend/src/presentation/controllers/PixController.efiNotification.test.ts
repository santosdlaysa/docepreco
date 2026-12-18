import express from 'express';
import request from 'supertest';
import { PixController } from './PixController';
import { pool } from '../../infrastructure/database/connection';
import { PostgresUserRepository } from '../../infrastructure/repositories/PostgresUserRepository';
import { notifyPixRequest } from '../../infrastructure/services/telegramService';
import { issueEfiSubscriptionPix } from '../../infrastructure/services/efiSubscriptionPix';

jest.mock('../../infrastructure/database/connection', () => ({ pool: { query: jest.fn(), connect: jest.fn() } }));
jest.mock('../../infrastructure/repositories/PostgresUserRepository');
jest.mock('../../infrastructure/services/telegramService', () => ({ notifyPixRequest: jest.fn(), notifyPremiumEvent: jest.fn() }));
jest.mock('../../infrastructure/services/pushService', () => ({ sendPushNotifications: jest.fn() }));
jest.mock('../../infrastructure/services/efiSubscriptionPix', () => ({
  usesEfiForSubscriptionPix: () => true, issueEfiSubscriptionPix: jest.fn(), reconcileEfiSubscriptionPix: jest.fn(),
}));
jest.mock('../../infrastructure/services/subscriptionPixExpiration', () => ({
  expireSubscriptionPixRequests: jest.fn(), subscriptionPixDeadlineSql: 'NOW()', subscriptionPixManualSql: 'FALSE',
}));
jest.mock('../../infrastructure/services/winbackService', () => ({
  getActiveOffer: jest.fn().mockResolvedValue(null), applyDiscount: (cents: number) => cents, attachPixRequest: jest.fn(),
}));
jest.mock('../../infrastructure/services/pixPromoService', () => ({ getLivePixPromo: jest.fn().mockResolvedValue(null) }));
jest.mock('./PlanConfigController', () => ({ getPixAmountCents: jest.fn().mockResolvedValue({ monthly: 3999 }) }));

const app = express();
app.use(express.json());
app.post('/pix', (req, res) => {
  Object.assign(req, { userId: 'user-1' });
  return new PixController().createRequest(req, res, true);
});

beforeEach(() => {
  jest.clearAllMocks();
  (pool.query as jest.Mock).mockResolvedValue({ rows: [] });
  (pool.connect as jest.Mock).mockResolvedValue({
    query: jest.fn().mockImplementation(async (sql: string) => ({
      rows: sql.includes('INSERT INTO pix_requests') ? [{ id: 'request-1' }] : [],
    })), release: jest.fn(),
  });
  jest.mocked(PostgresUserRepository.prototype.findById).mockResolvedValue({ companyName: 'Doces', email: 'test@example.com' } as never);
});

it.each([true, false])('notifica somente na primeira emissão (%s)', async firstIssue => {
  jest.mocked(issueEfiSubscriptionPix).mockResolvedValue({ id: 'request-1', first_issue: firstIssue } as never);
  const response = await request(app).post('/pix').send({ planTier: 'premium', cycle: 'monthly' });
  expect(response.status).toBe(201);
  expect(response.body.data).not.toHaveProperty('first_issue');
  if (firstIssue) expect(notifyPixRequest).toHaveBeenCalledWith('Doces', 'test@example.com', 'Plano Premium mensal', 3999);
  else expect(notifyPixRequest).not.toHaveBeenCalled();
});

it('mantém o QR disponível se o aviso falhar', async () => {
  jest.mocked(issueEfiSubscriptionPix).mockResolvedValue({ id: 'request-1', first_issue: true } as never);
  jest.mocked(notifyPixRequest).mockRejectedValueOnce(new Error('Telegram indisponível'));
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    expect((await request(app).post('/pix').send({ planTier: 'premium', cycle: 'monthly' })).status).toBe(201);
  } finally { log.mockRestore(); }
});
