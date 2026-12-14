
import { Response } from 'express';
import { pool } from '../../infrastructure/database/connection';
import { issueEfiSubscriptionPix, reconcileEfiSubscriptionPix } from '../../infrastructure/services/efiSubscriptionPix';
import { createMpPixPayment } from '../../infrastructure/services/mercadoPagoService';
import { PostgresUserRepository } from '../../infrastructure/repositories/PostgresUserRepository';
import { AuthRequest } from '../middleware/authMiddleware';
import { getPixAmountCents } from './PlanConfigController';
import { PixController } from './PixController';

jest.mock('../../infrastructure/database/connection', () => ({ pool: { query: jest.fn(), connect: jest.fn() } }));
jest.mock('../../infrastructure/services/subscriptionPixExpiration', () => ({
  expireSubscriptionPixRequests: jest.fn(),
  subscriptionPixDeadlineSql: 'expires_at',
  subscriptionPixManualSql: 'manual_confirmation',
}));
jest.mock('../../infrastructure/services/efiSubscriptionPix', () => ({
  ...jest.requireActual('../../infrastructure/services/efiSubscriptionPix'),
  issueEfiSubscriptionPix: jest.fn(),
  reconcileEfiSubscriptionPix: jest.fn(),
}));
jest.mock('../../infrastructure/services/mercadoPagoService', () => ({ createMpPixPayment: jest.fn() }));
jest.mock('../../infrastructure/repositories/PostgresUserRepository');
jest.mock('../../infrastructure/services/telegramService', () => ({ notifyPixRequest: jest.fn() }));
jest.mock('../../infrastructure/services/pushService', () => ({ sendPushNotifications: jest.fn() }));
jest.mock('../../infrastructure/services/winbackService', () => ({
  getActiveOffer: jest.fn().mockResolvedValue(null),
  applyDiscount: jest.fn((cents) => cents),
}));
jest.mock('../../infrastructure/services/pixPromoService', () => ({ getLivePixPromo: jest.fn().mockResolvedValue(null) }));
jest.mock('./PlanConfigController', () => ({ getPixAmountCents: jest.fn() }));

const userId = '2d87d2d5-7877-40a9-aad0-ef95918a030b';
const id = '4eaea05c-8d37-4c99-a1c6-7365b77fabc1';
const controller = new PixController();
const previousProvider = process.env.WEB_SUBSCRIPTION_PIX_PROVIDER;
const qr = { id, status: 'pending', mp_qr_code: 'pix-code', mp_qr_code_base64: 'qr-image' };
const transactionQuery = jest.fn();
const query = jest.mocked(pool.query);

function makeResponse() {
  return { status: jest.fn().mockReturnThis(), json: jest.fn() };
}

beforeEach(() => {
  jest.clearAllMocks();
  process.env.WEB_SUBSCRIPTION_PIX_PROVIDER = 'efi';
  query.mockReset().mockResolvedValue({ rows: [] } as never);
  transactionQuery.mockResolvedValue({ rows: [{ id, status: 'pending' }] });
  jest.mocked(pool.connect).mockResolvedValue({ query: transactionQuery, release: jest.fn() } as never);
  jest.mocked(getPixAmountCents).mockResolvedValue({ monthly: 1999, annual: 19990, masterMonthly: 3999, masterAnnual: 39990 });
  jest.mocked(issueEfiSubscriptionPix).mockResolvedValue(qr);
});

afterEach(() => {
  if (previousProvider === undefined) delete process.env.WEB_SUBSCRIPTION_PIX_PROVIDER;
  else process.env.WEB_SUBSCRIPTION_PIX_PROVIDER = previousProvider;
});

it.each([
  ['Mensal', 'premium', 'monthly', 1999],
  ['Anual', 'premium', 'annual', 19990],
  ['Mensal', 'master', 'monthly', 3999],
])('issues Efí Pix from an installed app for %s %s using the server price', async (planLabel, planTier, cycle, price) => {
  const res = makeResponse();
  await controller.createRequest({ userId, body: { planLabel, planTier, amountCents: 1 } } as AuthRequest, res as unknown as Response);

  expect(issueEfiSubscriptionPix).toHaveBeenCalledWith(id, price);
  expect(transactionQuery).toHaveBeenCalledWith(expect.stringContaining('efi_cycle'),
    expect.arrayContaining([userId, planTier, price, cycle]));
  expect(res.status).toHaveBeenCalledWith(201);
  expect(res.json).toHaveBeenCalledWith({ success: true, data: qr });
  expect(createMpPixPayment).not.toHaveBeenCalled();
});

it('continues issuing Efí Pix from the web checkout with the explicit cycle', async () => {
  const res = makeResponse();
  await controller.createRequest({ userId, body: { cycle: 'monthly', planTier: 'master' } } as AuthRequest,
    res as unknown as Response, true);

  expect(issueEfiSubscriptionPix).toHaveBeenCalledWith(id, 3999);
  expect(res.status).toHaveBeenCalledWith(201);
});

it('keeps presenting a pending Mercado Pago QR after the provider changes', async () => {
  query.mockResolvedValueOnce({ rows: [{
    id, status: 'pending', mp_payment_id: 'existing', mp_qr_code: 'old-pix', mp_qr_code_base64: 'old-qr',
    amount_cents: 3999, plan_tier: 'master', efi_cycle: null,
  }] } as never);
  const res = makeResponse();
  await controller.createRequest({ userId, body: { planLabel: 'Mensal', planTier: 'master' } } as AuthRequest, res as unknown as Response);

  expect(res.json).toHaveBeenCalledWith(expect.objectContaining({
    data: expect.objectContaining({ id, mp_qr_code: 'old-pix', alreadyExists: true }),
  }));
  expect(issueEfiSubscriptionPix).not.toHaveBeenCalled();
});

it('issues the upgrade difference via Efí after checking pending payments', async () => {
  jest.mocked(PostgresUserRepository.prototype.findById).mockResolvedValue({ planTier: 'premium', premiumUntil: null } as never);
  query.mockResolvedValueOnce({ rows: [{ amount_cents: 1999 }] } as never);
  const res = makeResponse();
  await controller.createUpgradeRequest({ userId } as AuthRequest, res as unknown as Response);

  expect(reconcileEfiSubscriptionPix).toHaveBeenCalledWith(userId);
  expect(issueEfiSubscriptionPix).toHaveBeenCalledWith(id, 2000);
  expect(res.json).toHaveBeenCalledWith({ success: true, data: { ...qr, diff_cents: 2000, master_cents: 3999 } });
  expect(createMpPixPayment).not.toHaveBeenCalled();
});
