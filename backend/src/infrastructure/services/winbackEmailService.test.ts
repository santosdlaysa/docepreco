import { Resend } from 'resend';
import { sendWinbackBroadcast } from './winbackEmailService';

jest.mock('resend');
jest.mock('node:timers/promises', () => ({ setTimeout: jest.fn().mockResolvedValue(undefined) }));

const resend = {
  contacts: { list: jest.fn(), segments: { add: jest.fn() } },
  segments: { list: jest.fn(), create: jest.fn(), remove: jest.fn() },
  broadcasts: { list: jest.fn(), create: jest.fn() },
};
const originalEnv = process.env;
const offer = { discountPercent: 30, validUntilLabel: '20/12/2026' };
const verifyOffers = jest.fn().mockResolvedValue(undefined);
const acceptedContact = { id: 'contact-a', email: 'Member@example.com', unsubscribed: false };
const response = (data: unknown) => ({ data, error: null, headers: {} });
const page = (data: unknown[], has_more = false) => response({ data, has_more });

beforeEach(() => {
  jest.clearAllMocks();
  process.env = {
    ...originalEnv,
    RESEND_WINBACK_OPT_IN_SEGMENT_ID: 'opt-in-segment',
    RESEND_MARKETING_POSTAL_ADDRESS: 'Rua A, 12 & sala 5',
    RESEND_MARKETING_API_KEY: 're_test',
  };
  jest.mocked(Resend).mockReturnValue(resend as unknown as Resend);
  resend.contacts.list.mockResolvedValue(page([acceptedContact]));
  resend.contacts.segments.add.mockResolvedValue(response({ id: acceptedContact.id }));
  resend.segments.list.mockResolvedValue(page([]));
  resend.segments.create.mockResolvedValue(response({ id: 'new-segment' }));
  resend.segments.remove.mockResolvedValue(response({ id: 'new-segment' }));
  resend.broadcasts.list.mockResolvedValue(page([]));
  resend.broadcasts.create.mockResolvedValue(response({ id: 'new-broadcast' }));
  verifyOffers.mockResolvedValue(undefined);
});

afterEach(() => { process.env = originalEnv; });

it('identifies missing configuration before making any Resend requests', async () => {
  delete process.env.RESEND_WINBACK_OPT_IN_SEGMENT_ID;
  delete process.env.RESEND_MARKETING_POSTAL_ADDRESS;
  await expect(sendWinbackBroadcast([acceptedContact.email], offer, verifyOffers))
    .rejects.toThrow('RESEND_WINBACK_OPT_IN_SEGMENT_ID, RESEND_MARKETING_POSTAL_ADDRESS');
  expect(Resend).not.toHaveBeenCalled();
});

it('explains that a sending-only key cannot access marketing contacts', async () => {
  delete process.env.RESEND_MARKETING_API_KEY;
  process.env.RESEND_API_KEY = 're_sending_only';
  resend.contacts.list.mockResolvedValue({ data: null, headers: {}, error: {
    name: 'restricted_api_key', message: 'This API key is restricted to only send emails.', statusCode: 401,
  } });
  await expect(sendWinbackBroadcast([acceptedContact.email], offer, verifyOffers))
    .rejects.toThrow('Configure RESEND_MARKETING_API_KEY com acesso completo');
  expect(resend.broadcasts.create).not.toHaveBeenCalled();
});

it('queues one Broadcast only for the selected and subscribed Resend contacts', async () => {
  resend.contacts.list.mockResolvedValueOnce(page([
    { id: 'outside-selection', email: 'other@example.com', unsubscribed: false },
    { id: 'opted-out', email: 'opted-out@example.com', unsubscribed: true },
  ], true)).mockResolvedValueOnce(page([acceptedContact]));

  const result = await sendWinbackBroadcast([' member@example.com ', 'opted-out@example.com', 'missing@example.com'], offer, verifyOffers);

  expect(result).toEqual({ broadcastId: 'new-broadcast', queuedEmails: new Set(['member@example.com']) });
  expect(resend.contacts.list).toHaveBeenLastCalledWith({ segmentId: 'opt-in-segment', limit: 100, after: 'opted-out' });
  expect(resend.contacts.segments.add).toHaveBeenCalledTimes(1);
  expect(resend.contacts.segments.add).toHaveBeenCalledWith({ contactId: 'contact-a', segmentId: 'new-segment' });
  expect(verifyOffers).toHaveBeenCalledWith(new Set(['member@example.com']));
  expect(resend.broadcasts.create).toHaveBeenCalledWith(expect.objectContaining({
    segmentId: 'new-segment', send: true, from: 'Precifica Doces <noreply@docepreco.site>',
    subject: expect.stringContaining('30% de desconto'),
    html: expect.stringContaining('href="{{{RESEND_UNSUBSCRIBE_URL}}}"'),
  }));
  expect(resend.broadcasts.create.mock.calls[0][0].html).toContain('Rua A, 12 &amp; sala 5');
  expect(resend.segments.remove).not.toHaveBeenCalled();
});

it('skips the provider send when none of the selected users are in the opt-in segment', async () => {
  expect(await sendWinbackBroadcast(['unknown@example.com'], offer, verifyOffers)).toEqual({
    broadcastId: null, queuedEmails: new Set(),
  });
  expect(resend.segments.create).not.toHaveBeenCalled();
  expect(resend.broadcasts.create).not.toHaveBeenCalled();
});

it('keeps segments used by queued broadcasts and clears completed campaign segments', async () => {
  const name = 'Doce Preço · Reativação · previous';
  resend.segments.list.mockResolvedValue(page([
    { id: 'completed', name }, { id: 'pending', name }, { id: 'opt-in-segment', name }, { id: 'manual', name: 'Manual' },
  ]));
  resend.broadcasts.list.mockResolvedValue(page([
    { id: 'sent', name, segment_id: 'completed', status: 'sent' },
    { id: 'queued', name, segment_id: 'pending', status: 'queued' },
    { id: 'manual-broadcast', name, segment_id: 'opt-in-segment', status: 'sent' },
  ]));

  await sendWinbackBroadcast([acceptedContact.email], offer, verifyOffers);

  expect(resend.segments.remove).toHaveBeenCalledTimes(1);
  expect(resend.segments.remove).toHaveBeenCalledWith('completed');
});

it('does not queue a Broadcast if a selected offer stops being valid', async () => {
  verifyOffers.mockRejectedValueOnce(new Error('A lista mudou'));
  await expect(sendWinbackBroadcast([acceptedContact.email], offer, verifyOffers)).rejects.toThrow('A lista mudou');
  expect(resend.broadcasts.create).not.toHaveBeenCalled();
  expect(resend.segments.remove).toHaveBeenCalledWith('new-segment');
});

it('clears an unused segment after an explicit Broadcast rejection', async () => {
  resend.broadcasts.create.mockResolvedValue({ data: null, headers: {}, error: {
    name: 'validation_error', message: 'Campaign rejected', statusCode: 403,
  } });
  await expect(sendWinbackBroadcast([acceptedContact.email], offer, verifyOffers)).rejects.toThrow('Campaign rejected');
  expect(resend.segments.remove).toHaveBeenCalledWith('new-segment');
});

it('keeps the segment if the response was lost and the Broadcast may be queued', async () => {
  resend.broadcasts.create.mockRejectedValue(new Error('Network timeout'));
  await expect(sendWinbackBroadcast([acceptedContact.email], offer, verifyOffers)).rejects.toThrow('Confira a lista de Broadcasts antes de repetir o envio');
  expect(resend.segments.remove).not.toHaveBeenCalled();
  expect(resend.broadcasts.create).toHaveBeenCalledTimes(1);
});

it('finds a queued Broadcast after a lost response without a second send', async () => {
  resend.broadcasts.create.mockRejectedValue(new Error('Network timeout'));
  resend.broadcasts.list.mockImplementationOnce(async () => page([{
    id: 'accepted-broadcast',
    name: resend.segments.create.mock.calls[0][0].name,
    segment_id: 'new-segment',
    status: 'queued',
  }]));
  expect(await sendWinbackBroadcast([acceptedContact.email], offer, verifyOffers)).toEqual({
    broadcastId: 'accepted-broadcast', queuedEmails: new Set(['member@example.com']),
  });
  expect(resend.broadcasts.create).toHaveBeenCalledTimes(1);
});
