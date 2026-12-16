import { pool } from '../database/connection';
import { cancelEfiPixCharge, createEfiPixCharge, getEfiPixCharge } from './efiPixService';
import { issueEfiSubscriptionPix, reconcileEfiSubscriptionPix } from './efiSubscriptionPix';

jest.mock('../database/connection', () => ({ pool: { query: jest.fn(), connect: jest.fn() } }));
jest.mock('./efiPixService');

const id = 'f6db23b2-ecc6-46cb-bea0-d5de9ae255bf';
const txid = id.replace(/-/g, '');
const paidAt = '2026-12-14T12:00:00Z';
const query = jest.mocked(pool.query);
const connect = jest.mocked(pool.connect);
const getCharge = jest.mocked(getEfiPixCharge);
const cancelCharge = jest.mocked(cancelEfiPixCharge);
const createCharge = jest.mocked(createEfiPixCharge);
const previousEnvironment = process.env.EFI_PIX_ENVIRONMENT;

beforeEach(() => {
  jest.resetAllMocks();
  process.env.EFI_PIX_ENVIRONMENT = 'sandbox';
  jest.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
  if (previousEnvironment === undefined) delete process.env.EFI_PIX_ENVIRONMENT;
  else process.env.EFI_PIX_ENVIRONMENT = previousEnvironment;
});

function mockPending(pastDeadline = false) {
  query.mockResolvedValueOnce({ rows: [{ id, amount_cents: 3999, past_deadline: pastDeadline }] } as never);
}

function mockPayment(valor = '39.99') {
  getCharge.mockResolvedValue({ txid, status: 'CONCLUIDA', calendario: { criacao: paidAt, expiracao: 1500 },
    pix: [{ txid, valor, horario: paidAt }] });
}

test('issues a 25 minute charge and returns a QR image without replacing an existing provider charge', async () => {
  const charge = { txid, status: 'ATIVA' as const, pixCopiaECola: 'pix-copy-paste',
    calendario: { criacao: new Date().toISOString(), expiracao: 1500 } };
  getCharge.mockResolvedValueOnce(null).mockResolvedValueOnce(charge);
  createCharge.mockResolvedValue(charge);
  query.mockResolvedValue({ rows: [{ id }] } as never);

  await issueEfiSubscriptionPix(id, 3999);
  await issueEfiSubscriptionPix(id, 3999);

  expect(createCharge).toHaveBeenCalledTimes(1);
  expect(createCharge).toHaveBeenCalledWith(txid, 3999, 1500);
  expect(query).toHaveBeenCalledWith(expect.stringContaining('efi_cycle IS NOT NULL'),
    [id, 'pix-copy-paste', expect.stringMatching(/^iVBOR/), expect.any(Date)]);
  expect(query.mock.calls[0][0]).toContain('mp_qr_code IS NULL AS first_issue');
  expect(query.mock.calls[0][0]).toContain('FOR UPDATE');
});

test.each([
  ['premium', 'annual', '2027-12-14T12:00:00.000Z'],
  ['master', 'monthly', '2027-01-13T12:00:00.000Z'],
])('confirms the selected %s plan once and grants the correct %s period', async (tier, cycle, expiry) => {
  mockPending();
  mockPending();
  mockPayment();
  const clientQuery = jest.fn().mockResolvedValue({ rows: [] });
  clientQuery.mockResolvedValueOnce({ rows: [] }).mockResolvedValueOnce({
    rows: [{ user_id: 'user', plan_tier: tier, coupon_id: null, efi_cycle: cycle }],
  });
  connect.mockResolvedValue({ query: clientQuery, release: jest.fn() } as never);

  await reconcileEfiSubscriptionPix();
  await reconcileEfiSubscriptionPix();

  expect(clientQuery).toHaveBeenCalledWith(expect.stringContaining('UPDATE users'), ['user', tier, new Date(expiry)]);
  expect(clientQuery.mock.calls.filter(([sql]) => String(sql).includes('INSERT INTO premium_events'))).toHaveLength(1);
  expect(clientQuery).toHaveBeenCalledWith('COMMIT');
});

test('leaves a completed Pix pending when the amount differs', async () => {
  mockPending();
  mockPayment('39.98');
  await reconcileEfiSubscriptionPix();
  expect(connect).not.toHaveBeenCalled();
  expect(query).toHaveBeenCalledTimes(1);
});

test('expires an active charge only after the provider confirms cancellation', async () => {
  mockPending(true);
  const calendario = { criacao: paidAt, expiracao: 1500 };
  getCharge.mockResolvedValue({ txid, status: 'ATIVA', calendario });
  cancelCharge.mockResolvedValue({ txid, status: 'REMOVIDA_PELO_USUARIO_RECEBEDOR', calendario });
  await reconcileEfiSubscriptionPix();
  expect(cancelCharge).toHaveBeenCalledWith(txid);
  expect(query).toHaveBeenCalledWith(expect.stringContaining("SET status = 'expired'"), [id]);
});
