import { pool } from '../database/connection';
import { createEfiPixCharge, getEfiPixCharge, cancelEfiPixCharge } from './efiPixService';
import { issueEfiAdBannerPix, reconcileEfiAdBannerPix } from './efiAdBannerPix';

jest.mock('../database/connection', () => ({ pool: { query: jest.fn(), connect: jest.fn() } }));
jest.mock('./efiPixService');

const id = 'f6db23b2-ecc6-46cb-bea0-d5de9ae255bf';
const txid = id.replace(/-/g, '');
const query = jest.mocked(pool.query);
const getCharge = jest.mocked(getEfiPixCharge);
const createCharge = jest.mocked(createEfiPixCharge);
const cancelCharge = jest.mocked(cancelEfiPixCharge);
const previousEnv = process.env.EFI_PIX_ENVIRONMENT;
const created = '2026-12-20T12:00:00.000Z';
const calendario = { criacao: created, expiracao: 1800 };

beforeEach(() => {
  jest.resetAllMocks();
  process.env.EFI_PIX_ENVIRONMENT = 'sandbox';
});
afterEach(() => {
  if (previousEnv === undefined) delete process.env.EFI_PIX_ENVIRONMENT;
  else process.env.EFI_PIX_ENVIRONMENT = previousEnv;
  jest.restoreAllMocks();
});

test('creates a 30-minute Efí charge and returns the provider deadline and QR', async () => {
  jest.spyOn(Date, 'now').mockReturnValue(Date.parse(created));
  getCharge.mockResolvedValue(null);
  createCharge.mockResolvedValue({ txid, status: 'ATIVA', calendario, pixCopiaECola: 'copy' });
  query.mockResolvedValue({ rows: [{ id }] } as never);
  const pix = await issueEfiAdBannerPix(id, 990);
  expect(createCharge).toHaveBeenCalledWith(txid, 990, 1800, 'Anúncio DocePreço');
  expect(pix).toEqual({ copyPaste: 'copy', qrBase64: expect.any(String), expiresAt: '2026-12-20T12:30:00.000Z' });
  expect(query).toHaveBeenCalledWith(expect.stringContaining("product_type = 'ad_banner'"),
    [id, 'copy', pix.qrBase64, new Date(pix.expiresAt), txid]);
});

test('confirms the amount and activates the banner transactionally once', async () => {
  query.mockResolvedValue({ rows: [{ id, efi_txid: txid, amount_cents: 990, past_deadline: false }] } as never);
  getCharge.mockResolvedValue({ txid, status: 'CONCLUIDA', calendario, pix: [{ txid, valor: '9.90', horario: created }] });
  const clientQuery = jest.fn().mockResolvedValue({ rows: [], rowCount: 1 });
  clientQuery.mockResolvedValueOnce({}).mockResolvedValueOnce({ rows: [{ ref_id: 'banner' }] });
  jest.mocked(pool.connect).mockResolvedValue({ query: clientQuery, release: jest.fn() } as never);
  await reconcileEfiAdBannerPix(id);
  expect(clientQuery).toHaveBeenCalledWith(expect.stringContaining("status = 'pending'"), [id, txid, 990]);
  expect(clientQuery).toHaveBeenCalledWith(expect.stringContaining('UPDATE banners'), ['banner']);
  expect(clientQuery).toHaveBeenCalledWith('COMMIT');
});

test('does not activate a banner for a different amount', async () => {
  query.mockResolvedValue({ rows: [{ id, efi_txid: txid, amount_cents: 990, past_deadline: false }] } as never);
  getCharge.mockResolvedValue({ txid, status: 'CONCLUIDA', calendario, pix: [{ txid, valor: '9.89', horario: created }] });
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  await reconcileEfiAdBannerPix(id);
  expect(pool.connect).not.toHaveBeenCalled();
});

test('expires an unpaid charge after provider cancellation', async () => {
  query.mockResolvedValue({ rows: [{ id, efi_txid: txid, amount_cents: 990, past_deadline: true }] } as never);
  getCharge.mockResolvedValue({ txid, status: 'ATIVA', calendario });
  cancelCharge.mockResolvedValue({ txid, status: 'REMOVIDA_PELO_USUARIO_RECEBEDOR', calendario });
  await reconcileEfiAdBannerPix(id);
  expect(cancelCharge).toHaveBeenCalledWith(txid);
  expect(query).toHaveBeenCalledWith(expect.stringContaining("status = 'expired'"), [id, txid]);
});
