import { Request, Response } from 'express';
import type StripeClient from 'stripe';
// eslint-disable-next-line @typescript-eslint/no-require-imports
const Stripe = require('stripe');

import { PostgresUserRepository } from '../../infrastructure/repositories/PostgresUserRepository';
import { PostgresPushTokenRepository } from '../../infrastructure/repositories/PostgresPushTokenRepository';
import { notifyPremiumEvent } from '../../infrastructure/services/telegramService';
import { sendPushNotifications } from '../../infrastructure/services/pushService';
import { pool } from '../../infrastructure/database/connection';
import { AuthRequest } from '../middleware/authMiddleware';
import { isValidEmail, INVALID_ACCOUNT_EMAIL_ERROR } from '../../domain/services/email';

import { getUserRecipeLimit } from '../../domain/services/premium';

const userRepo = new PostgresUserRepository();
const pushTokenRepo = new PostgresPushTokenRepository();

function getStripe(): InstanceType<typeof StripeClient> {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw new Error('STRIPE_SECRET_KEY not configured');
  return new Stripe(key, { apiVersion: '2026-05-27.dahlia' });
}

// Preços em centavos (BRL) por plano/tier (para fallback apenas)
const PRICES: Record<string, Record<string, number>> = {
  premium: { monthly: 1999, annual: 12000 },
  master:  { monthly: 3999, annual: 30000 },
};

const PLAN_DAYS: Record<string, number> = { monthly: 30, annual: 365 };

const PLAN_NAMES: Record<string, Record<string, string>> = {
  premium: { monthly: 'DocePreço Premium Mensal', annual: 'DocePreço Premium Anual' },
  master:  { monthly: 'DocePreço Master Mensal',  annual: 'DocePreço Master Anual' },
};

// Origens da web do confeiteiro para onde o checkout pode voltar. Sem isso o
// Stripe volta para a página do backend feita para o app ("volte ao app").
const WEB_RETURN_ORIGINS = (process.env.WEB_APP_ORIGINS ?? 'https://www.doceprecoapp.com.br,https://doceprecoapp.com.br,https://docepreco.site,https://www.docepreco.site')
  .split(',')
  .map(o => o.trim())
  .filter(Boolean);

/** Valida a URL de retorno enviada pela web (evita open redirect). */
export function safeWebReturnUrl(raw: unknown): URL | null {
  if (typeof raw !== 'string' || !raw) return null;
  try {
    const url = new URL(raw);
    const isLocalDev = process.env.NODE_ENV !== 'production' && ['localhost', '127.0.0.1'].includes(url.hostname);
    if (!WEB_RETURN_ORIGINS.includes(url.origin) && !isLocalDev) return null;
    url.hash = '';
    url.searchParams.delete('checkout');
    url.searchParams.delete('session_id');
    return url;
  } catch {
    return null;
  }
}

/**
 * URLs de retorno do checkout. Web: volta para a própria página com
 * ?checkout=success|cancel (a web faz o polling do plano). App: páginas do backend.
 */
function checkoutReturnUrls(baseUrl: string, web: URL | null): { success_url: string; cancel_url: string } {
  if (!web) {
    return {
      success_url: `${baseUrl}/api/stripe/success?session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: `${baseUrl}/api/stripe/cancel`,
    };
  }
  const success = new URL(web.toString());
  success.searchParams.set('checkout', 'success');
  const cancel = new URL(web.toString());
  cancel.searchParams.set('checkout', 'cancel');
  // {CHECKOUT_SESSION_ID} precisa ir literal (sem encode) para o Stripe substituir.
  return { success_url: `${success.toString()}&session_id={CHECKOUT_SESSION_ID}`, cancel_url: cancel.toString() };
}

// Stripe Price IDs for subscriptions (recurring billing)
const STRIPE_PRICE_IDS: Record<string, Record<string, string>> = {
  premium: {
    monthly: 'price_1UIZ3O3CuHnNAoVB2p6yrUJW',
    annual: 'price_1Th8Vn3CuHnNAoVBMOJUX7cK',
  },
  master: {
    monthly: 'price_1UIZ413CuHnNAoVB2xoEAAYx',
    annual: 'price_1Th8WI3CuHnNAoVBWXYBleVj',
  },
};
const DOCEPRECO_STRIPE_PRICE_IDS = new Set(Object.values(STRIPE_PRICE_IDS).flatMap(prices => Object.values(prices)));

/**
 * Fim do período pago da assinatura.
 *
 * Da API 2025-03-31.basil em diante a Stripe tirou `current_period_end` do
 * objeto Subscription e passou a expô-lo em cada item — nesta conta a versão é
 * 2026-05-27.dahlia, então `subscription.current_period_end` vem `undefined`.
 * Lemos os itens e mantemos o campo antigo como fallback para assinaturas
 * criadas em versões anteriores.
 */
export function periodEndOf(subscription: any): Date | null {
  const items: any[] = subscription?.items?.data ?? [];
  const fromItems = items
    .map(i => i?.current_period_end)
    .filter((v: any) => typeof v === 'number');

  const epoch = fromItems.length
    ? Math.max(...fromItems)
    : (typeof subscription?.current_period_end === 'number' ? subscription.current_period_end : null);

  return epoch ? new Date(epoch * 1000) : null;
}

/** Id da assinatura de uma fatura, nas duas formas que a API já usou. */
function subscriptionIdOf(invoice: any): string | null {
  const parent = invoice?.parent;
  if (parent?.type === 'subscription_details' || parent?.subscription_details) {
    const sub = parent.subscription_details?.subscription;
    if (sub) return typeof sub === 'string' ? sub : sub.id;
  }
  const legacy = invoice?.subscription;
  if (legacy) return typeof legacy === 'string' ? legacy : legacy.id;
  return null;
}

/** Só liberamos acesso enquanto a assinatura está de fato valendo. */
const ACTIVE_STATUSES = ['active', 'trialing'];

/**
 * Renovação desligada? O portal marca `cancel_at_period_end` — e, em versões
 * mais novas da API, pode marcar `cancel_at` com a data do fim do período.
 */
export function isCancelScheduled(subscription: any): boolean {
  return !!subscription?.cancel_at_period_end || typeof subscription?.cancel_at === 'number';
}

async function cancelRenewalForDispute(disputeId: string): Promise<void> {
  const stripe = getStripe();
  // Confirma o resultado atual antes de processar uma entrega atrasada ou repetida.
  const dispute = await stripe.disputes.retrieve(disputeId, { expand: ['charge'] });
  if (dispute.status !== 'lost') return;

  const charge = typeof dispute.charge === 'string' ? await stripe.charges.retrieve(dispute.charge) : dispute.charge;
  if (!charge || charge.payment_method_details?.type !== 'card' || charge.amount_captured <= 0
    || dispute.currency !== charge.currency || dispute.amount < charge.amount_captured) return;

  const paymentIntent = charge.payment_intent ?? dispute.payment_intent;
  if (!paymentIntent) return;

  const invoicePayments = stripe.invoicePayments.list({
    payment: { type: 'payment_intent', payment_intent: typeof paymentIntent === 'string' ? paymentIntent : paymentIntent.id },
    status: 'paid',
    expand: ['data.invoice'],
  });
  const subscriptionIds = new Set<string>();
  for await (const payment of invoicePayments) {
    const invoice = typeof payment.invoice === 'string' ? await stripe.invoices.retrieve(payment.invoice) : payment.invoice;
    const subscriptionId = subscriptionIdOf(invoice);
    if (subscriptionId) subscriptionIds.add(subscriptionId);
  }

  for (const subscriptionId of subscriptionIds) {
    const subscription = await stripe.subscriptions.retrieve(subscriptionId);
    if (isCancelScheduled(subscription) || ['canceled', 'incomplete_expired'].includes(subscription.status)
      || !subscription.items.data.some(item => DOCEPRECO_STRIPE_PRICE_IDS.has(item.price.id))) continue;

    await stripe.subscriptions.update(subscription.id, { cancel_at_period_end: true }, {
      idempotencyKey: `dispute-cancel-renewal-${dispute.id}-${subscription.id}`,
    });
    console.log(`[Stripe] Renovação de ${subscription.id} cancelada pela contestação ${dispute.id}`);
  }
}

/** Cliente do Stripe da conta: o salvo no webhook ou, na falta, o achado pelo e-mail. */
async function stripeCustomerIdOf(stripe: any, userId: string, email?: string | null): Promise<string | null> {
  const saved = await pool.query(`SELECT stripe_customer_id FROM users WHERE id = $1`, [userId]);
  let customerId: string | null = saved.rows[0]?.stripe_customer_id ?? null;
  if (!customerId && email) {
    const found = await stripe.customers.list({ email, limit: 1 });
    customerId = found.data[0]?.id ?? null;
    if (customerId) {
      await pool.query(`UPDATE users SET stripe_customer_id = $2 WHERE id = $1`, [userId, customerId]);
    }
  }
  return customerId;
}

/** Assinatura que está valendo agora para o cliente, se houver. */
async function activeSubscriptionOf(stripe: any, customerId: string): Promise<any | null> {
  const subs = await stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 10 });
  return subs.data.find((s: any) => ACTIVE_STATUSES.includes(s.status)) ?? null;
}

/** Se a última fatura da assinatura já foi paga (fatura de teste grátis conta como paga). */
async function latestInvoicePaid(subscription: any): Promise<boolean> {
  const latest = subscription?.latest_invoice;
  if (!latest) return true;
  if (typeof latest === 'object') return latest.status === 'paid';
  try {
    const invoice = await getStripe().invoices.retrieve(latest);
    return invoice.status === 'paid';
  } catch (e: any) {
    console.warn(`[Stripe] Falha ao buscar fatura ${latest}:`, e?.message ?? e);
    // Sem confirmação não liberamos; o invoice.paid cobre o caso quando o pagamento entrar.
    return false;
  }
}

/** Push confirmando que a renovação foi cancelada ou reativada no portal. */
async function notifyRenewalChange(userId: string, cancelled: boolean, subscription: any): Promise<void> {
  try {
    const tokens = await pushTokenRepo.findByUserId(userId);
    if (tokens.length === 0) return;
    const end = typeof subscription.cancel_at === 'number' ? new Date(subscription.cancel_at * 1000) : periodEndOf(subscription);
    const until = end ? end.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' }) : null;
    await sendPushNotifications(
      tokens.map((t: any) => t.token),
      cancelled ? 'Renovação cancelada' : 'Renovação reativada ✨',
      cancelled
        ? `Você não será mais cobrado.${until ? ` Seu acesso continua até ${until}.` : ''}`
        : 'Sua assinatura voltará a ser renovada automaticamente.',
      { screen: 'MyPlan' }
    );
    console.log(`[Stripe] Renovação ${cancelled ? 'cancelada' : 'reativada'} por ${userId} (${subscription.id})`);
  } catch (e: any) {
    console.warn('[Stripe] Falha ao avisar mudança de renovação:', e?.message ?? e);
  }
}

export class StripeController {
  async recipeCapacity(req: AuthRequest, res: Response): Promise<void> {
    try { res.json({ success: true, data: { limit: await getUserRecipeLimit(req.userId!) } }); }
    catch { res.status(500).json({ success: false, error: 'Não foi possível consultar o limite.' }); }
  }

  async createRecipeSlotCheckout(req: AuthRequest, res: Response): Promise<void> {
    try {
      const user = await userRepo.findById(req.userId!);
      if (!user) { res.status(404).json({ success: false, error: 'Conta não encontrada.' }); return; }
      if (!isValidEmail(user.email)) { res.status(400).json({ success: false, error: INVALID_ACCOUNT_EMAIL_ERROR }); return; }
      const session = await getStripe().checkout.sessions.create({
        mode: 'payment', payment_method_types: ['card'], customer_email: user.email,
        line_items: [{ price_data: { currency: 'brl', unit_amount: 1099,
          product_data: { name: 'DocePreço — +1 espaço permanente para receita' } }, quantity: 1 }],
        metadata: { userId: req.userId!, product: 'recipe_slot' },
        ...checkoutReturnUrls(process.env.APP_BASE_URL ?? 'https://docepreco.onrender.com', safeWebReturnUrl(req.body?.returnUrl)),
      });
      res.json({ success: true, data: { url: session.url } });
    } catch { res.status(500).json({ success: false, error: 'Não foi possível abrir o pagamento. Tente novamente.' }); }
  }

  /**
   * Creates a Stripe Checkout Session and returns the URL.
   * POST /api/stripe/create-checkout
   * Body: { plan: 'monthly' | 'annual', tier: 'premium' | 'master' }
   */
  async createCheckout(req: AuthRequest, res: Response): Promise<void> {
    const userId = req.userId;
    if (!userId) {
      res.status(401).json({ success: false, error: 'Unauthorized' });
      return;
    }

    const { plan, tier, returnUrl } = req.body as {
      plan?: 'monthly' | 'annual';
      tier?: 'premium' | 'master';
      returnUrl?: string;
    };

    if (!plan || !tier || !PRICES[tier]?.[plan]) {
      res.status(400).json({ success: false, error: 'Invalid plan or tier' });
      return;
    }

    const user = await userRepo.findById(userId);
    if (!user) {
      res.status(404).json({ success: false, error: 'User not found' });
      return;
    }

    // Sem isso o Stripe devolve "Invalid email address: ..." como erro 500 genérico
    // e o usuário fica sem entender por que o checkout nunca abre.
    if (!isValidEmail(user.email)) {
      console.error(`[Stripe] Checkout bloqueado: e-mail inválido na conta ${userId} — ${user.email}`);
      res.status(400).json({ success: false, error: INVALID_ACCOUNT_EMAIL_ERROR, code: 'INVALID_ACCOUNT_EMAIL' });
      return;
    }

    try {
      const stripe = getStripe();
      const baseUrl = process.env.APP_BASE_URL ?? 'https://docepreco.onrender.com';
      const priceId = STRIPE_PRICE_IDS[tier]?.[plan];

      if (!priceId) {
        res.status(400).json({ success: false, error: 'Price ID not configured' });
        return;
      }

      // Get trial days from plan config
      let trialDays = 0;
      try {
        const settings = await pool.query(
          `SELECT key, value FROM app_settings WHERE key IN ($1, $2)`,
          [`plan_${tier}_free_days`, 'plan_new_user_trial_tier']
        );
        const settingsMap: Record<string, string> = {};
        for (const row of settings.rows) settingsMap[row.key] = row.value;

        const masterDays = parseInt(settingsMap['plan_master_free_days'] || '3');
        const premiumDays = parseInt(settingsMap['plan_premium_free_days'] || '2');
        trialDays = tier === 'master' ? masterDays : premiumDays;
      } catch (e) {
        console.warn('[Stripe] Failed to get trial config:', e);
      }

      const session = await stripe.checkout.sessions.create({
        mode: 'subscription',
        payment_method_types: ['card'],
        customer_email: user.email,
        line_items: [
          {
            price: priceId,
            quantity: 1,
          },
        ],
        subscription_data: {
          metadata: { userId, plan, tier },
          ...(trialDays > 0 && { trial_period_days: trialDays }),
        },
        metadata: { userId, plan, tier },
        ...checkoutReturnUrls(baseUrl, safeWebReturnUrl(returnUrl)),
      });

      res.json({ success: true, data: { url: session.url } });
    } catch (error: any) {
      console.error('[Stripe] createCheckout error:', error?.message ?? error);
      // A mensagem crua do Stripe vem em inglês e vaza detalhe interno — o log acima já a guarda.
      res.status(500).json({ success: false, error: 'Não foi possível abrir o pagamento. Tente novamente.' });
    }
  }

  /**
   * Abre o portal de cobrança do Stripe, onde a pessoa vê a assinatura, troca o
   * cartão e cancela. É o caminho oficial — a Stripe espera que o cancelamento
   * aconteça por lá (ou via API), não numa tela própria.
   * POST /api/stripe/portal
   */
  async portal(req: AuthRequest, res: Response): Promise<void> {
    const userId = req.userId;
    if (!userId) {
      res.status(401).json({ success: false, error: 'Unauthorized' });
      return;
    }

    try {
      const user = await userRepo.findById(userId);
      if (!user) {
        res.status(404).json({ success: false, error: 'User not found' });
        return;
      }

      const stripe = getStripe();
      const customerId = await stripeCustomerIdOf(stripe, userId, user.email);

      if (!customerId) {
        res.status(404).json({ success: false, error: 'Não encontramos uma assinatura de cartão nesta conta.' });
        return;
      }

      const baseUrl = process.env.APP_BASE_URL ?? 'https://docepreco.onrender.com';
      // Web volta para a própria página; app usa a página do backend. Não é a
      // página de "pagamento confirmado": quem acabou de cancelar via aquilo.
      const returnUrl = safeWebReturnUrl(req.body?.returnUrl)?.toString() ?? `${baseUrl}/api/stripe/portal-return`;

      // flow 'cancel': abre direto na confirmação do cancelamento, em vez da
      // página inicial do portal (onde a pessoa ainda teria de achar o botão).
      let flowData: any;
      if (req.body?.flow === 'cancel') {
        const current = await activeSubscriptionOf(stripe, customerId);
        if (!current) {
          res.status(404).json({ success: false, error: 'Não encontramos uma assinatura ativa para cancelar.' });
          return;
        }
        if (isCancelScheduled(current)) {
          res.status(409).json({ success: false, error: 'A renovação desta assinatura já está cancelada.' });
          return;
        }
        flowData = {
          type: 'subscription_cancel',
          subscription_cancel: { subscription: current.id },
          after_completion: { type: 'redirect', redirect: { return_url: returnUrl } },
        };
      }

      const session = await stripe.billingPortal.sessions.create({
        customer: customerId,
        return_url: returnUrl,
        ...(flowData && { flow_data: flowData }),
      });

      res.json({ success: true, data: { url: session.url } });
    } catch (error: any) {
      console.error('[Stripe] portal error:', error?.message ?? error);
      res.status(500).json({ success: false, error: 'Não foi possível abrir o gerenciamento da assinatura.' });
    }
  }

  /**
   * Situação da assinatura de cartão — sobretudo se a renovação foi cancelada no
   * portal, que não muda o plano local (o acesso segue até o fim do período).
   * GET /api/stripe/subscription
   */
  async subscription(req: AuthRequest, res: Response): Promise<void> {
    const userId = req.userId;
    if (!userId) {
      res.status(401).json({ success: false, error: 'Unauthorized' });
      return;
    }

    try {
      const user = await userRepo.findById(userId);
      const stripe = getStripe();
      const customerId = await stripeCustomerIdOf(stripe, userId, user?.email);
      if (!customerId) {
        res.json({ success: true, data: null });
        return;
      }

      const current = await activeSubscriptionOf(stripe, customerId);
      if (!current) {
        res.json({ success: true, data: null });
        return;
      }

      const cancelAt = typeof current.cancel_at === 'number' ? new Date(current.cancel_at * 1000) : periodEndOf(current);
      res.json({
        success: true,
        data: {
          status: current.status,
          cancelScheduled: isCancelScheduled(current),
          periodEnd: (isCancelScheduled(current) ? cancelAt : periodEndOf(current))?.toISOString() ?? null,
        },
      });
    } catch (error: any) {
      console.error('[Stripe] subscription status error:', error?.message ?? error);
      res.status(500).json({ success: false, error: 'Não foi possível consultar a assinatura.' });
    }
  }

  /**
   * Stripe webhook — called automatically by Stripe after payment.
   * POST /api/stripe/webhook
   * Requires raw body (configured in server.ts before express.json).
   */
  async webhook(req: Request, res: Response): Promise<void> {
    const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
    if (!webhookSecret) {
      console.error('[Stripe] STRIPE_WEBHOOK_SECRET not configured');
      res.status(500).json({ error: 'Webhook secret not configured' });
      return;
    }

    let event: any;
    try {
      const stripe = getStripe();
      const sig = req.headers['stripe-signature'] as string;
      event = stripe.webhooks.constructEvent(req.body, sig, webhookSecret);
    } catch (err) {
      console.warn('[Stripe] Webhook signature verification failed:', err);
      res.status(400).json({ error: 'Invalid signature' });
      return;
    }

    if (event.type === 'charge.dispute.closed' && event.data.object.status === 'lost') {
      try {
        await cancelRenewalForDispute(event.data.object.id);
        res.json({ received: true });
      } catch (error) {
        console.error(`[Stripe] Falha ao cancelar renovação pela contestação (${event.id}):`,
          error instanceof Error ? error.message : 'Erro desconhecido');
        res.status(500).json({ error: 'Não foi possível processar a contestação.' });
      }
      return;
    }

    // Signed, paid checkout only; session primary key makes retries idempotent.
    if (['checkout.session.completed', 'checkout.session.async_payment_succeeded'].includes(event.type)
      && event.data.object?.metadata?.product === 'recipe_slot') {
      const session = event.data.object;
      if (session.mode !== 'payment' || session.payment_status !== 'paid'
        || session.amount_total !== 1099 || session.currency !== 'brl' || !session.metadata.userId) {
        res.json({ received: true }); return;
      }
      try {
        await pool.query(`INSERT INTO recipe_slot_purchases (checkout_session_id, user_id, amount_cents)
          VALUES ($1, $2, 1099) ON CONFLICT (checkout_session_id) DO NOTHING`, [session.id, session.metadata.userId]);
        res.json({ received: true });
      } catch { res.status(500).json({ error: 'Não foi possível liberar o espaço.' }); }
      return;
    }

    // Handle both one-time payment and subscription events
    const isCheckoutCompleted = event.type === 'checkout.session.completed';
    const isSubscriptionEvent = ['customer.subscription.created', 'customer.subscription.updated'].includes(event.type);
    // Renovação: é a fatura paga que marca o novo ciclo (docs.stripe.com/billing/subscriptions/webhooks).
    const isInvoicePaid = ['invoice.paid', 'invoice.payment_succeeded'].includes(event.type);

    if (!isCheckoutCompleted && !isSubscriptionEvent && !isInvoicePaid) {
      res.json({ received: true });
      return;
    }

    let userId: string | undefined;
    let plan: string | undefined;
    let tier: string | undefined;
    let premiumUntil: Date | null = null;
    let amountCents: number | null = null;
    let currency = 'BRL';

    try {
      if (isCheckoutCompleted) {
        const session = event.data.object;
        ({ userId, plan, tier } = (session.metadata ?? {}) as any);

        if (!userId || !plan || !tier) {
          console.warn('[Stripe] Webhook missing metadata:', session.metadata);
          res.json({ received: true });
          return;
        }

        // Ancoramos no período real da assinatura para que checkout, subscription
        // e fatura cheguem todos à mesma data — é o que torna o webhook idempotente.
        if (session.subscription) {
          const subId = typeof session.subscription === 'string' ? session.subscription : session.subscription.id;
          try {
            premiumUntil = periodEndOf(await getStripe().subscriptions.retrieve(subId));
          } catch (e: any) {
            console.warn(`[Stripe] Falha ao buscar assinatura ${subId} do checkout:`, e?.message ?? e);
          }
        }
        if (!premiumUntil) {
          const days = PLAN_DAYS[plan] ?? 30;
          premiumUntil = new Date();
          premiumUntil.setDate(premiumUntil.getDate() + days);
        }

        amountCents = typeof session.amount_total === 'number'
          ? session.amount_total
          : (PRICES[tier]?.[plan] ?? null);
        currency = (session.currency ?? 'brl').toUpperCase();

        console.log(`[Stripe] Checkout completed for ${userId} (${tier} ${plan})`);
      } else if (isSubscriptionEvent) {
        // For subscriptions, get metadata from subscription object
        const subscription = event.data.object;
        const metadata = subscription.metadata ?? {};
        ({ userId, plan, tier } = metadata as any);

        if (!userId || !plan || !tier) {
          console.warn('[Stripe] Subscription webhook missing metadata:', metadata);
          res.json({ received: true });
          return;
        }

        // Cancelar (ou reativar) a renovação no portal só muda essa marca — o plano
        // local não muda, então avisamos a pessoa de que o pedido foi recebido.
        const prev = event.data.previous_attributes ?? {};
        if (event.type === 'customer.subscription.updated' && ('cancel_at_period_end' in prev || 'cancel_at' in prev)) {
          const cancelled = isCancelScheduled(subscription);
          if (cancelled !== isCancelScheduled({ ...subscription, ...prev })) {
            await notifyRenewalChange(userId, cancelled, subscription);
            if (cancelled) {
              res.json({ received: true });
              return;
            }
          }
        }

        // 'updated' também chega em cancelamento/inadimplência — aí não se libera nada.
        if (!ACTIVE_STATUSES.includes(subscription.status)) {
          console.log(`[Stripe] Subscription ${subscription.id} em status '${subscription.status}' — sem liberar acesso`);
          res.json({ received: true });
          return;
        }

        // Na virada do ciclo (fim do teste ou renovação) o Stripe avança o período e
        // manda 'updated' ainda como 'active' antes de cobrar. Se a cobrança falhar,
        // nada foi pago — quem libera o novo ciclo é a fatura paga (invoice.paid).
        if (!(await latestInvoicePaid(subscription))) {
          console.log(`[Stripe] Assinatura ${subscription.id} com fatura em aberto — aguardando pagamento`);
          res.json({ received: true });
          return;
        }

        premiumUntil = periodEndOf(subscription);

        console.log(`[Stripe] Subscription event (${event.type}) for ${userId} (${tier} ${plan})`);
      } else if (isInvoicePaid) {
        const invoice = event.data.object;
        const subId = subscriptionIdOf(invoice);

        if (!subId) {
          // Fatura avulsa (não é assinatura) — nada a liberar por aqui.
          res.json({ received: true });
          return;
        }

        // O snapshot do metadata vem na fatura; se faltar, buscamos a assinatura.
        const snapshot = invoice?.parent?.subscription_details?.metadata ?? {};
        ({ userId, plan, tier } = snapshot as any);

        // Buscamos a assinatura de qualquer forma: é dela que saem o período pago
        // e o status atual — a fatura sozinha não diz até quando liberar.
        let subscription: any = null;
        try {
          subscription = await getStripe().subscriptions.retrieve(subId);
        } catch (e: any) {
          console.warn(`[Stripe] Falha ao buscar assinatura ${subId}:`, e?.message ?? e);
        }

        if ((!userId || !plan || !tier) && subscription?.metadata) {
          ({ userId, plan, tier } = subscription.metadata as any);
        }

        if (!userId || !plan || !tier) {
          console.warn(`[Stripe] Fatura paga da assinatura ${subId} sem metadata — nada a liberar`);
          res.json({ received: true });
          return;
        }

        if (subscription && !ACTIVE_STATUSES.includes(subscription.status)) {
          console.log(`[Stripe] Assinatura ${subId} em status '${subscription.status}' — sem liberar acesso`);
          res.json({ received: true });
          return;
        }

        premiumUntil = periodEndOf(subscription ?? {});
        if (!premiumUntil) {
          // Último recurso: o período da linha da fatura.
          const lineEnd = invoice?.lines?.data?.[0]?.period?.end;
          if (typeof lineEnd === 'number') premiumUntil = new Date(lineEnd * 1000);
        }

        amountCents = typeof invoice.amount_paid === 'number' ? invoice.amount_paid : null;
        currency = (invoice.currency ?? 'brl').toUpperCase();

        console.log(`[Stripe] Fatura paga (${event.type}) de ${userId} (${tier} ${plan}) — assinatura ${subId}`);
      }

      if (!userId || !plan || !tier) {
        res.json({ received: true });
        return;
      }

      const user = await userRepo.findById(userId);
      if (!user) {
        console.warn(`[Stripe] Webhook: user ${userId} not found`);
        res.json({ received: true });
        return;
      }

      const planTier = tier === 'master' ? 'master' : 'premium';

      if (!premiumUntil) {
        const days = PLAN_DAYS[plan] ?? 30;
        premiumUntil = new Date();
        premiumUntil.setDate(premiumUntil.getDate() + days);
      }

      await userRepo.updatePlanTier(userId, planTier, premiumUntil, 'card');

      // Guardamos o cliente do Stripe para abrir o portal de cobrança depois sem
      // depender de procurar por e-mail (que muda e pode repetir entre contas).
      const customer = event.data.object?.customer;
      if (customer) {
        const customerId = typeof customer === 'string' ? customer : customer.id;
        await pool.query(
          `UPDATE users SET stripe_customer_id = $2 WHERE id = $1 AND stripe_customer_id IS DISTINCT FROM $2`,
          [userId, customerId]
        );
      }

      // Uma mesma cobrança chega como checkout.session.completed, customer.subscription.*
      // e invoice.paid. Como os três agora apontam para o mesmo fim de período, um
      // registro já gravado significa que o ciclo foi processado: o acesso acima é
      // idempotente, mas o histórico e o push não podem sair repetidos.
      const already = await pool.query(
        `SELECT 1 FROM premium_events
          WHERE user_id = $1 AND source = 'stripe' AND expiration_at = $2
          LIMIT 1`,
        [userId, premiumUntil]
      );
      if ((already.rowCount ?? 0) > 0) {
        console.log(`[Stripe] Ciclo até ${premiumUntil.toISOString()} já registrado para ${userId} — evento ignorado`);
        res.json({ received: true });
        return;
      }

      amountCents = amountCents ?? (PRICES[planTier]?.[plan] ?? null);

      // A fatura diz o motivo da cobrança; nos demais eventos, só a compra é inicial.
      const billingReason = isInvoicePaid ? event.data.object?.billing_reason : null;
      const isFirstCharge = isCheckoutCompleted
        || event.type === 'customer.subscription.created'
        || billingReason === 'subscription_create';
      const eventType = isFirstCharge ? 'INITIAL_PURCHASE' : 'RENEWAL';

      await pool.query(
        `INSERT INTO premium_events (user_id, event_type, source, platform, product_id, expiration_at, store, amount_cents, currency)
         VALUES ($1, $2, 'stripe', 'card', $3, $4, 'STRIPE', $5, $6)`,
        [userId, eventType, `stripe_${planTier}_${plan}`, premiumUntil, amountCents, currency]
      );

      const tokens = await pushTokenRepo.findByUserId(userId);
      if (tokens.length > 0) {
        await sendPushNotifications(
          tokens.map((t: any) => t.token),
          isFirstCharge ? 'Pagamento aprovado! 🎉' : 'Assinatura renovada ✨',
          isFirstCharge
            ? 'Seu pagamento via cartão foi confirmado. Aproveite o DocePreço!'
            : 'Sua assinatura foi renovada automaticamente.',
          { screen: 'Home' }
        );
      }

      notifyPremiumEvent(user.companyName, eventType, 'card');
      console.log(`[Stripe] Premium granted to ${userId} (${planTier} ${plan}) until ${premiumUntil.toISOString()}`);
      res.json({ received: true });
    } catch (error) {
      console.error('[Stripe] Webhook processing error:', error);
      res.status(500).json({ error: 'Internal error' });
    }
  }

  /**
   * Check if user has a valid payment method saved in Stripe.
   * Used to validate if user can activate trial.
   * GET /api/stripe/has-payment-method
   */
  async hasPaymentMethod(req: AuthRequest, res: Response): Promise<void> {
    const userId = req.userId;
    if (!userId) {
      res.status(401).json({ success: false, error: 'Unauthorized' });
      return;
    }

    try {
      const user = await userRepo.findById(userId);
      if (!user) {
        res.status(404).json({ success: false, error: 'User not found' });
        return;
      }

      const stripe = getStripe();

      // Find or create Stripe customer for this user
      const customers = await stripe.customers.list({
        email: user.email,
        limit: 1,
      });

      if (customers.data.length === 0) {
        // No Stripe customer exists yet — no payment method
        res.json({ success: true, data: { hasPaymentMethod: false } });
        return;
      }

      const customerId = customers.data[0].id;

      // Check if customer has saved payment methods
      const paymentMethods = await stripe.paymentMethods.list({
        customer: customerId,
        limit: 1,
      });

      const hasPaymentMethod = paymentMethods.data.length > 0;
      res.json({ success: true, data: { hasPaymentMethod } });
    } catch (error: any) {
      console.error('[Stripe] hasPaymentMethod error:', error?.message ?? error);
      res.status(500).json({ success: false, error: error?.message ?? 'Failed to check payment method' });
    }
  }

  /** Simple success page shown after payment in the browser. */
  success(_req: Request, res: Response): void {
    res.send(`<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Pagamento confirmado</title>
<style>
  body{font-family:sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#FFF6F0;color:#3D2233;text-align:center;padding:24px}
  .icon{font-size:64px;margin-bottom:16px}
  h1{font-size:24px;margin:0 0 8px}
  p{color:#9A7E8C;font-size:16px;margin:0 0 32px}
  .btn{background:#EA4B92;color:#fff;border:none;border-radius:14px;padding:14px 32px;font-size:16px;font-weight:700;cursor:pointer;text-decoration:none}
  .tip{background:#F0FDF4;border:1.5px solid #86EFAC;border-radius:12px;padding:14px 20px;font-size:15px;font-weight:600;color:#15803D}
</style>
</head>
<body>
  <div class="icon">🎉</div>
  <h1>Pagamento confirmado!</h1>
  <p>O pagamento foi recebido. Seu acesso será atualizado após a confirmação.</p>
  <p style="font-size:14px;color:#9A7E8C;margin-bottom:32px">Feche esta aba e volte ao app — seu acesso será ativado automaticamente.</p>
  <div class="tip">Feche esta aba do navegador</div>
</body>
</html>`);
  }

  /** Volta do portal de cobrança (app): neutra, pois a pessoa pode ter cancelado. */
  portalReturn(_req: Request, res: Response): void {
    res.send(`<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Assinatura atualizada</title>
<style>
  body{font-family:sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#FFF6F0;color:#3D2233;text-align:center;padding:24px}
  .icon{font-size:64px;margin-bottom:16px}
  h1{font-size:24px;margin:0 0 8px}
  p{color:#9A7E8C;font-size:16px;margin:0 0 32px}
  .tip{background:#F0FDF4;border:1.5px solid #86EFAC;border-radius:12px;padding:14px 20px;font-size:15px;font-weight:600;color:#15803D}
</style>
</head>
<body>
  <div class="icon">✅</div>
  <h1>Tudo certo!</h1>
  <p>As alterações na sua assinatura foram salvas. Se você cancelou a renovação, não haverá novas cobranças e o acesso continua até o fim do período já pago.</p>
  <div class="tip">Feche esta aba e volte ao app</div>
</body>
</html>`);
  }

  /** Simple cancel page shown if user cancels on Stripe. */
  cancel(_req: Request, res: Response): void {
    res.send(`<!DOCTYPE html>
<html lang="pt-BR">
<head><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Pagamento cancelado</title>
<style>
  body{font-family:sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#FFF6F0;color:#3D2233;text-align:center;padding:24px}
  .icon{font-size:64px;margin-bottom:16px}
  h1{font-size:24px;margin:0 0 8px}
  p{color:#9A7E8C;font-size:16px;margin:0 0 32px}
  .btn{background:#EA4B92;color:#fff;border:none;border-radius:14px;padding:14px 32px;font-size:16px;font-weight:700;cursor:pointer;text-decoration:none}
</style>
</head>
<body>
  <div class="icon">😕</div>
  <h1>Pagamento cancelado</h1>
  <p>Nenhuma cobrança foi feita. Feche esta aba e tente novamente no app.</p>
  <div class="tip">Feche esta aba do navegador</div>
</body>
</html>`);
  }
}
