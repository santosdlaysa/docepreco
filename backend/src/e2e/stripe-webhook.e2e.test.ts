import express from 'express';
import request from 'supertest';

/**
 * Renovação de assinatura no Stripe.
 *
 * O bug que originou estes testes: a partir da API 2025-03-31.basil o campo
 * `current_period_end` saiu do objeto Subscription e passou a viver nos itens,
 * e o webhook não tratava as faturas — que são o evento de renovação.
 */

const subscriptions = { retrieve: jest.fn(), update: jest.fn() };
const invoices = { retrieve: jest.fn() };
const disputes = { retrieve: jest.fn() };
const charges = { retrieve: jest.fn() };
const invoicePayments = { list: jest.fn() };
const constructEvent = jest.fn();

jest.mock('stripe', () => jest.fn(() => ({
  webhooks: { constructEvent },
  subscriptions,
  invoices,
  disputes,
  charges,
  invoicePayments,
})));

const query = jest.fn().mockResolvedValue({ rows: [], rowCount: 0 });
jest.mock('../infrastructure/database/connection', () => ({ pool: { query: (...a: any[]) => query(...a) } }));

const updatePlanTier = jest.fn().mockResolvedValue({});
jest.mock('../infrastructure/repositories/PostgresUserRepository', () => ({
  PostgresUserRepository: jest.fn(() => ({
    findById: jest.fn().mockResolvedValue({ id: 'u1', companyName: 'Doceria da Ana' }),
    updatePlanTier,
  })),
}));
jest.mock('../infrastructure/repositories/PostgresPushTokenRepository', () => ({
  PostgresPushTokenRepository: jest.fn(() => ({ findByUserId: jest.fn().mockResolvedValue([]) })),
}));
const notifyPremiumEvent = jest.fn();
jest.mock('../infrastructure/services/telegramService', () => ({ notifyPremiumEvent }));
jest.mock('../infrastructure/services/pushService', () => ({ sendPushNotifications: jest.fn() }));

const PERIOD_END = 1793000000; // epoch do fim do ciclo pago
const META = { userId: 'u1', plan: 'monthly', tier: 'premium' };

const makeApp = () => {
  const routes = require('../presentation/routes/stripeRoutes').default;
  const app = express();
  app.use('/api/stripe/webhook', express.raw({ type: 'application/json' }));
  app.use(express.json());
  app.use('/api', routes);
  return app;
};

const post = () => request(makeApp()).post('/api/stripe/webhook').set('stripe-signature', 'sig').send({});

beforeAll(() => {
  process.env.STRIPE_SECRET_KEY = 'sk_test';
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
});

beforeEach(() => {
  jest.clearAllMocks();
  query.mockResolvedValue({ rows: [], rowCount: 0 });
});

describe('Stripe webhook — renovação de assinatura', () => {
  it('estende o acesso quando a fatura do novo ciclo é paga', async () => {
    constructEvent.mockReturnValue({
      type: 'invoice.paid',
      data: { object: {
        billing_reason: 'subscription_cycle',
        amount_paid: 1490,
        currency: 'brl',
        parent: { type: 'subscription_details', subscription_details: { subscription: 'sub_1', metadata: META } },
      } },
    });
    subscriptions.retrieve.mockResolvedValue({
      id: 'sub_1', status: 'active', metadata: META,
      items: { data: [{ current_period_end: PERIOD_END }] },
    });

    const res = await post();

    expect(res.status).toBe(200);
    expect(updatePlanTier).toHaveBeenCalledWith('u1', 'premium', new Date(PERIOD_END * 1000), 'card');
    expect(notifyPremiumEvent).toHaveBeenCalledWith('Doceria da Ana', 'RENEWAL', 'card');
  });

  it('lê o fim do ciclo dos itens da assinatura (API nova, sem current_period_end no topo)', async () => {
    constructEvent.mockReturnValue({
      type: 'customer.subscription.updated',
      data: { object: { id: 'sub_1', status: 'active', metadata: META, items: { data: [{ current_period_end: PERIOD_END }] } } },
    });

    await post();

    expect(updatePlanTier).toHaveBeenCalledWith('u1', 'premium', new Date(PERIOD_END * 1000), 'card');
  });

  it('não libera acesso quando a assinatura foi cancelada', async () => {
    constructEvent.mockReturnValue({
      type: 'customer.subscription.updated',
      data: { object: { id: 'sub_1', status: 'canceled', metadata: META, items: { data: [{ current_period_end: PERIOD_END }] } } },
    });

    const res = await post();

    expect(res.status).toBe(200);
    expect(updatePlanTier).not.toHaveBeenCalled();
  });

  it('não regrava o plano quando apenas o cancelamento da renovação é agendado', async () => {
    constructEvent.mockReturnValue({
      type: 'customer.subscription.updated',
      data: {
        object: { id: 'sub_1', status: 'active', metadata: META, cancel_at_period_end: true },
        previous_attributes: { cancel_at_period_end: false },
      },
    });

    expect((await post()).status).toBe(200);
    expect(updatePlanTier).not.toHaveBeenCalled();
  });

  it('não renova nem registra receita quando a fatura do novo ciclo ainda não foi paga', async () => {
    // Fim do teste grátis: o Stripe avança o período antes de cobrar, e a cobrança falha.
    constructEvent.mockReturnValue({
      type: 'customer.subscription.updated',
      data: { object: {
        id: 'sub_1', status: 'active', metadata: META, latest_invoice: 'in_1',
        items: { data: [{ current_period_end: PERIOD_END }] },
      } },
    });
    invoices.retrieve.mockResolvedValue({ id: 'in_1', status: 'open' });

    const res = await post();

    expect(res.status).toBe(200);
    expect(updatePlanTier).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalledWith(expect.stringContaining('INSERT INTO premium_events'), expect.anything());
  });

  it('não duplica histórico nem aviso quando o mesmo ciclo chega em dois eventos', async () => {
    query.mockResolvedValue({ rows: [{ '?column?': 1 }], rowCount: 1 }); // ciclo já registrado
    constructEvent.mockReturnValue({
      type: 'customer.subscription.updated',
      data: { object: { id: 'sub_1', status: 'active', metadata: META, items: { data: [{ current_period_end: PERIOD_END }] } } },
    });

    await post();

    expect(updatePlanTier).toHaveBeenCalled();     // acesso continua garantido
    expect(notifyPremiumEvent).not.toHaveBeenCalled(); // mas sem repetir o aviso
  });
});

describe('Stripe webhook — contestação de assinatura', () => {
  const cardCharge = {
    id: 'ch_plan', amount_captured: 1999, currency: 'brl', payment_intent: 'pi_plan',
    payment_method_details: { type: 'card' },
  };
  const cardDispute = {
    id: 'dp_plan', status: 'lost', amount: 1999, currency: 'brl', charge: cardCharge,
  };
  const planInvoice = { parent: { type: 'subscription_details', subscription_details: { subscription: 'sub_plan' } } };
  const subscription = {
    id: 'sub_plan', status: 'active',
    items: { data: [{ price: { id: 'price_1UIZ3O3CuHnNAoVB2p6yrUJW' } }] },
  };
  const eventFor = (type: string, status = cardDispute.status) => ({
    id: 'evt_dispute', type, data: { object: { id: cardDispute.id, status } },
  });

  beforeEach(() => {
    constructEvent.mockReturnValue(eventFor('charge.dispute.closed'));
    disputes.retrieve.mockResolvedValue(cardDispute);
    charges.retrieve.mockResolvedValue(cardCharge);
    subscriptions.retrieve.mockResolvedValue(subscription);
    subscriptions.update.mockResolvedValue({ ...subscription, cancel_at_period_end: true });
    invoicePayments.list.mockImplementation(async function* () {
      yield { invoice: planInvoice };
    });
  });

  it('agenda o fim da assinatura quando a contestação é encerrada a favor do cliente', async () => {
    const response = await post();

    expect(response.status).toBe(200);
    expect(disputes.retrieve).toHaveBeenCalledWith(cardDispute.id, { expand: ['charge'] });
    expect(invoicePayments.list).toHaveBeenCalledWith({
      payment: { type: 'payment_intent', payment_intent: cardCharge.payment_intent },
      status: 'paid', expand: ['data.invoice'],
    });
    expect(subscriptions.update).toHaveBeenCalledWith('sub_plan', { cancel_at_period_end: true }, {
      idempotencyKey: 'dispute-cancel-renewal-dp_plan-sub_plan',
    });
    expect(updatePlanTier).not.toHaveBeenCalled();
    expect(query).not.toHaveBeenCalled();
  });

  it('resolve referências Stripe ainda representadas por IDs', async () => {
    disputes.retrieve.mockResolvedValueOnce({ ...cardDispute, charge: cardCharge.id });
    invoicePayments.list.mockImplementationOnce(async function* () {
      yield { invoice: 'in_plan' };
      yield { invoice: planInvoice };
    });
    invoices.retrieve.mockResolvedValueOnce({ subscription: 'sub_plan' });

    expect((await post()).status).toBe(200);
    expect(charges.retrieve).toHaveBeenCalledWith(cardCharge.id);
    expect(invoices.retrieve).toHaveBeenCalledWith('in_plan');
    expect(subscriptions.update).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['charge.dispute.created', 'needs_response'],
    ['charge.dispute.funds_withdrawn', 'under_review'],
    ['charge.dispute.closed', 'won'],
    ['charge.dispute.closed', 'warning_closed'],
  ])('ignora o evento %s com status %s', async (type, status) => {
    constructEvent.mockReturnValueOnce(eventFor(type, status));

    expect((await post()).status).toBe(200);
    expect(disputes.retrieve).not.toHaveBeenCalled();
    expect(subscriptions.update).not.toHaveBeenCalled();
  });

  it.each([
    ['resultado alterado antes da entrega', { status: 'won' }],
    ['contestação parcial', { amount: 999 }],
    ['valor em outra moeda', { currency: 'usd' }],
    ['pagamento por outro meio', { charge: { ...cardCharge, payment_method_details: { type: 'pix' } } }],
  ])('ignora %s', async (_label, disputeOverride) => {
    disputes.retrieve.mockResolvedValueOnce({ ...cardDispute, ...disputeOverride });

    expect((await post()).status).toBe(200);
    expect(invoicePayments.list).not.toHaveBeenCalled();
    expect(subscriptions.update).not.toHaveBeenCalled();
  });

  it('ignora pagamentos sem assinatura, incluindo compras avulsas', async () => {
    invoicePayments.list.mockImplementationOnce(async function* () {
      yield { invoice: { parent: null } };
    });

    expect((await post()).status).toBe(200);
    expect(subscriptions.retrieve).not.toHaveBeenCalled();
  });

  it('ignora assinaturas de outro produto da conta Stripe', async () => {
    subscriptions.retrieve.mockResolvedValueOnce({ ...subscription, items: { data: [{ price: { id: 'price_other' } }] } });

    expect((await post()).status).toBe(200);
    expect(subscriptions.update).not.toHaveBeenCalled();
  });

  it('ignora uma contestação já processada', async () => {
    subscriptions.retrieve.mockResolvedValueOnce({ ...subscription, cancel_at_period_end: true });

    expect((await post()).status).toBe(200);
    expect(subscriptions.update).not.toHaveBeenCalled();
  });

  it('pede nova entrega se o Stripe falhar ao agendar o cancelamento', async () => {
    subscriptions.update.mockRejectedValueOnce(new Error('Stripe API unavailable'));

    expect((await post()).status).toBe(500);
    expect((await post()).status).toBe(200);
    expect(subscriptions.update).toHaveBeenCalledTimes(2);
    expect(subscriptions.update.mock.calls[0]).toEqual(subscriptions.update.mock.calls[1]);
  });

  it('rejeita um evento de contestação sem assinatura válida', async () => {
    constructEvent.mockImplementationOnce(() => { throw new Error('Invalid signature'); });

    expect((await post()).status).toBe(400);
    expect(disputes.retrieve).not.toHaveBeenCalled();
    expect(subscriptions.update).not.toHaveBeenCalled();
  });
});
