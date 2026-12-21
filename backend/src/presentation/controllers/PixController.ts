import { Request, Response } from 'express';
import { pool } from '../../infrastructure/database/connection';
import { PostgresUserRepository } from '../../infrastructure/repositories/PostgresUserRepository';
import { notifyPremiumEvent, notifyPixRequest } from '../../infrastructure/services/telegramService';
import { AuthRequest } from '../middleware/authMiddleware';
import { sendPushNotifications } from '../../infrastructure/services/pushService';
import { PostgresPushTokenRepository } from '../../infrastructure/repositories/PostgresPushTokenRepository';
import {
  createMpPixPayment,
  getMpPaymentInfo,
  createMpPreapproval,
  getMpPreapproval,
  cancelMpPreapproval,
  getMpAuthorizedPayment,
} from '../../infrastructure/services/mercadoPagoService';
import {
  closeUnpaidSubscriptionPix, expireSubscriptionPixRequests, subscriptionPixDeadlineSql, subscriptionPixManualSql,
  SUBSCRIPTION_MP_EXPIRATION_MINUTES, SUBSCRIPTION_PIX_TTL_MINUTES,
} from '../../infrastructure/services/subscriptionPixExpiration';
import { PostgresBannerRepository } from '../../infrastructure/repositories/PostgresBannerRepository';
import { PostgresCouponRepository } from '../../infrastructure/repositories/PostgresCouponRepository';
import { getActiveOffer, applyDiscount, attachPixRequest, redeemByPixRequest } from '../../infrastructure/services/winbackService';
import { getLivePixPromo } from '../../infrastructure/services/pixPromoService';
import { getActiveTier } from '../../domain/services/premium';
import { getPixAmountCents } from './PlanConfigController';
import { isValidEmail, INVALID_ACCOUNT_EMAIL_ERROR } from '../../domain/services/email';
import { issueEfiSubscriptionPix, reconcileEfiSubscriptionPix, usesEfiForSubscriptionPix } from '../../infrastructure/services/efiSubscriptionPix';

const userRepo = new PostgresUserRepository();
const pushTokenRepo = new PostgresPushTokenRepository();
const bannerRepo = new PostgresBannerRepository();
const couponRepo = new PostgresCouponRepository();
const PIX_ALREADY_PENDING = 'Estamos verificando o Pix anterior. Tente novamente em instantes.';
const LEGACY_MONTHLY_CENTS = 1000;

async function reserveSubscriptionPix(userId: string, label: string, tier: 'premium' | 'master', amountCents: number, couponId: string | null = null, manualConfirmation = false, efiCycle: 'monthly' | 'annual' | null = null) {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    // Serialize reservations for a user without holding the lock during a provider call.
    await client.query('SELECT id FROM users WHERE id = $1 FOR NO KEY UPDATE', [userId]);
    const inserted = await client.query<{ id: string; status: 'pending'; created_at: Date }>(
      `INSERT INTO pix_requests (user_id, plan_label, plan_tier, amount_cents, coupon_id, manual_confirmation, efi_cycle)
       SELECT $1::uuid, $2, $3, $4, $5, $6, $7
       WHERE NOT EXISTS (
         SELECT 1 FROM pix_requests WHERE user_id = $1 AND status = 'pending' AND product_type = 'subscription'
       )
       RETURNING id, status, created_at`,
      [userId, label, tier, amountCents, couponId, manualConfirmation, efiCycle]
    );
    await client.query('COMMIT');
    return inserted.rows[0];
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

/**
 * Valida um cupom no servidor (nunca confia no desconto vindo do app) e devolve
 * o percentual + id. Regras idênticas ao endpoint público /coupons/validate:
 * precisa existir, estar ativo, não expirado e não esgotado.
 */
async function resolveCoupon(
  code?: string | null
): Promise<{ id: string; discountPercent: number; code: string } | null> {
  if (!code || !code.trim()) return null;
  const coupon = await couponRepo.findByCode(code.trim().toUpperCase()).catch(() => null);
  if (!coupon || !coupon.isActive) return null;
  if (coupon.expiresAt && new Date(coupon.expiresAt).getTime() < Date.now()) return null;
  if (coupon.maxUses > 0 && coupon.usedCount >= coupon.maxUses) return null;
  return { id: coupon.id, discountPercent: coupon.discountPercent, code: coupon.code };
}

/** Credita o uso do cupom (used_count) — chamado só quando o pagamento é aprovado. */
async function creditCoupon(couponId: string | null | undefined): Promise<void> {
  if (!couponId) return;
  await couponRepo.incrementUsage(couponId).catch((err) => {
    console.error('[PIX] Erro ao creditar uso do cupom:', err);
  });
}

export class PixController {
  /**
   * User creates a PIX payment request (mobile).
   * POST /api/pix/request
   * Body: { planLabel?: string, amountCents?: number }
   */
  async createRequest(req: AuthRequest, res: Response, webCheckout = false): Promise<void> {
    const userId = req.userId;
    if (!userId) {
      res.status(401).json({ success: false, error: 'Unauthorized' });
      return;
    }

    const { planLabel, amountCents, planTier, couponCode, manualConfirmation, cycle } = req.body as {
      planLabel?: string;
      amountCents?: number;
      planTier?: 'premium' | 'master';
      couponCode?: string;
      manualConfirmation?: boolean;
      cycle?: 'monthly' | 'annual';
    };
    const tier: 'premium' | 'master' = planTier === 'master' ? 'master' : 'premium';
    const useEfi = usesEfiForSubscriptionPix() && manualConfirmation !== true;
    let requestedCycle = cycle;
    if (useEfi && cycle === undefined && !webCheckout) {
      // Installed versions send the plan label instead of a separate cycle.
      const legacyLabel = typeof planLabel === 'string' ? planLabel.trim().toLowerCase() : planLabel;
      if (legacyLabel === 'mensal' || legacyLabel === undefined) requestedCycle = 'monthly';
      if (legacyLabel === 'anual') requestedCycle = 'annual';
    }
    const efiCycle = useEfi && (requestedCycle === 'monthly' || requestedCycle === 'annual') ? requestedCycle : null;
    const validTier = planTier === 'premium' || planTier === 'master' || (!webCheckout && planTier === undefined);
    if (useEfi && (!efiCycle || !validTier || (tier === 'master' && efiCycle !== 'monthly'))) {
      res.status(400).json({ success: false, error: 'Selecione um plano e um período válidos.' });
      return;
    }

    // Desconto aplicado SEMPRE no servidor (o app só informa o código do cupom —
    // nunca o valor com desconto). O QR do Mercado Pago cobra o valor final.
    // Precedência: oferta win-back automática > cupom digitado (não empilham).
    // Promoção global (ex.: Black Friday) também entra na disputa: vale o MAIOR
    // desconto entre win-back, promoção e cupom — nunca empilham.
    const rawWinbackOffer = await getActiveOffer(userId).catch(() => null);
    const promo = await getLivePixPromo().catch(() => null);
    const rawCoupon = await resolveCoupon(couponCode);
    const best = Math.max(
      rawWinbackOffer?.discountPercent ?? 0,
      promo?.discountPercent ?? 0,
      rawCoupon?.discountPercent ?? 0
    );
    const winbackOffer = rawWinbackOffer && rawWinbackOffer.discountPercent === best ? rawWinbackOffer : null;
    const usePromo = !winbackOffer && promo && promo.discountPercent === best ? promo : null;
    const coupon = !winbackOffer && !usePromo ? rawCoupon : null;
    let baseCents = amountCents ?? 0;
    if (efiCycle) {
      try {
        const prices = await getPixAmountCents();
        baseCents = tier === 'master'
          ? (efiCycle === 'annual' ? prices.masterAnnual : prices.masterMonthly)
          : prices[efiCycle];
        if (tier === 'premium' && efiCycle === 'monthly') {
          const latest = await pool.query<{ amount_cents: number; plan_tier: string; efi_cycle: string | null }>(
            `SELECT amount_cents, plan_tier FROM pix_requests
             WHERE user_id = $1 AND product_type = 'subscription' AND efi_cycle IS NULL
             ORDER BY created_at DESC LIMIT 1`, [userId],
          );
          const previous = latest.rows[0];
          if (previous?.amount_cents === LEGACY_MONTHLY_CENTS && previous.plan_tier !== 'master') {
            baseCents = LEGACY_MONTHLY_CENTS;
          }
        }
      } catch (error) {
        console.error('[PIX Efí] Falha ao consultar o valor do plano:', error);
        res.status(503).json({ success: false, error: 'Não foi possível consultar o valor do plano.' });
        return;
      }
    }
    let discountPercent = 0;
    let discountSuffix = '';
    let couponId: string | null = null;
    if (winbackOffer) {
      discountPercent = winbackOffer.discountPercent;
      discountSuffix = ` • Volta com ${discountPercent}% OFF`;
    } else if (usePromo) {
      discountPercent = usePromo.discountPercent;
      discountSuffix = ` • ${usePromo.title} ${discountPercent}% OFF`;
    } else if (coupon) {
      discountPercent = coupon.discountPercent;
      couponId = coupon.id;
      discountSuffix = ` • Cupom ${coupon.code} (${discountPercent}% OFF)`;
    }
    const finalCents = applyDiscount(baseCents, discountPercent);
    const label = efiCycle ? `Plano ${tier === 'master' ? 'Master' : 'Premium'} ${efiCycle === 'annual' ? 'anual' : 'mensal'}` : (planLabel ?? 'Mensal');
    const finalLabel = `${label}${discountSuffix}`;

    if (useEfi && (!Number.isSafeInteger(finalCents) || finalCents < 1)) {
      res.status(400).json({ success: false, error: 'O valor do Pix precisa ser maior que zero.' });
      return;
    }

    try {
      await expireSubscriptionPixRequests(userId);
      await reconcileEfiSubscriptionPix(userId);
      // Check if user already has a pending request
      const existing = await pool.query(
        `SELECT id, status, plan_label, plan_tier, amount_cents, mp_qr_code, mp_qr_code_base64, mp_payment_id, efi_cycle,
                (${subscriptionPixDeadlineSql} <= NOW()) AS past_deadline,
                ${subscriptionPixManualSql} AS requires_manual_review,
                (created_at > NOW() - INTERVAL '1 minute') AS recently_created
         FROM pix_requests WHERE user_id = $1 AND status = 'pending' AND product_type = 'subscription'
         ORDER BY created_at DESC LIMIT 1`,
        [userId]
      );
      let pending = existing.rows[0];
      if (pending?.efi_cycle || (useEfi && !pending)) {
        if (pending && (pending.past_deadline || pending.efi_cycle !== efiCycle || pending.amount_cents !== finalCents || pending.plan_tier !== tier)) {
          res.status(409).json({ success: false, error: PIX_ALREADY_PENDING });
          return;
        }
        const request = pending ?? await reserveSubscriptionPix(userId, finalLabel, tier, finalCents, couponId, false, efiCycle);
        if (!request) {
          res.status(409).json({ success: false, error: PIX_ALREADY_PENDING });
          return;
        }
        if (winbackOffer) await attachPixRequest(winbackOffer.id, request.id);
        try {
          const { first_issue: firstIssue, ...data } = await issueEfiSubscriptionPix(request.id, finalCents);
          if (firstIssue) {
            try {
              const user = await userRepo.findById(userId);
              await notifyPixRequest(user?.companyName ?? 'Usuário', user?.email ?? '', finalLabel, finalCents);
            } catch (notificationError) {
              console.error('[PIX Efí] Falha ao notificar solicitação:', notificationError);
            }
          }
          res.status(pending ? 200 : 201).json({ success: true, data });
        } catch (error) {
          console.error('[PIX Efí] Falha ao gerar o Pix:', error);
          res.status(503).json({ success: false, error: 'Não foi possível gerar o Pix agora. Tente novamente.' });
        }
        return;
      }
      if (pending?.requires_manual_review || (manualConfirmation === true && pending)) {
        if (manualConfirmation === true && pending.requires_manual_review) {
          res.json({ success: true, data: { id: pending.id, status: pending.status, alreadyExists: true } });
          return;
        }
        res.status(409).json({ success: false, error: PIX_ALREADY_PENDING });
        return;
      }
      if (pending?.mp_payment_id) {
        if (pending.past_deadline) {
          res.status(409).json({ success: false, error: PIX_ALREADY_PENDING });
          return;
        }
        if (!pending.mp_qr_code || pending.amount_cents !== finalCents || pending.plan_tier !== tier) {
          if (!await closeUnpaidSubscriptionPix(pending.id, pending.mp_payment_id)) {
            res.status(409).json({ success: false, error: PIX_ALREADY_PENDING });
            return;
          }
          pending = undefined;
        }
      }
      if (pending) {
        const row = pending;
        if (!row.mp_payment_id && row.recently_created) {
          res.status(409).json({ success: false, error: PIX_ALREADY_PENDING });
          return;
        }
        // Pedido pendente ainda com o valor certo e QR pronto → devolve como está.
        // Se o valor mudou (ex.: usuário acabou de aplicar um cupom) ou falta o QR,
        // regenera a cobrança com o valor final para o cupom valer de fato.
        const needsRegen = !row.mp_qr_code || row.amount_cents !== finalCents;
        if (!needsRegen) {
          if (winbackOffer) await attachPixRequest(winbackOffer.id, row.id);
          res.json({
            success: true,
            data: {
              id: row.id,
              status: row.status,
              alreadyExists: true,
              amount_cents: row.amount_cents,
              mp_qr_code: row.mp_qr_code,
              mp_qr_code_base64: row.mp_qr_code_base64,
            },
          });
          return;
        }

        let mpQrCode: string | null = null;
        let mpQrCodeBase64: string | null = null;
        try {
          const user = await userRepo.findById(userId);
          const mp = await createMpPixPayment({
            amountCents: finalCents,
            description: `DocePreço ${finalLabel} - ${tier}`,
            payerEmail: user?.email ?? 'cliente@docepreco.com',
            externalReference: row.id,
            expirationMinutes: SUBSCRIPTION_MP_EXPIRATION_MINUTES,
          });
          mpQrCode = mp.qrCode;
          mpQrCodeBase64 = mp.qrCodeBase64;
          await pool.query(
            `UPDATE pix_requests
             SET plan_label = $1, amount_cents = $2, coupon_id = $3,
                 mp_payment_id = $4, mp_qr_code = $5, mp_qr_code_base64 = $6,
                 expires_at = NOW() + INTERVAL '${SUBSCRIPTION_PIX_TTL_MINUTES} minutes'
             WHERE id = $7`,
            [finalLabel, finalCents, couponId, mp.paymentId, mpQrCode, mpQrCodeBase64, row.id]
          );
          if (winbackOffer) await attachPixRequest(winbackOffer.id, row.id);
        } catch (mpErr) {
          console.error('[PIX] Erro ao regenerar QR para pedido existente:', mpErr);
        }

        res.json({
          success: true,
          data: {
            id: row.id,
            status: row.status,
            alreadyExists: true,
            amount_cents: finalCents,
            mp_qr_code: mpQrCode,
            mp_qr_code_base64: mpQrCodeBase64,
          },
        });
        return;
      }

      const request = await reserveSubscriptionPix(userId, finalLabel, tier, finalCents, couponId, manualConfirmation === true);
      if (!request) {
        res.status(409).json({ success: false, error: PIX_ALREADY_PENDING });
        return;
      }
      const pixRequestId = request.id;
      if (winbackOffer) {
        await attachPixRequest(winbackOffer.id, pixRequestId).catch(() => {});
      }
      const user = await userRepo.findById(userId);

      // Gera pagamento PIX no Mercado Pago
      let mpQrCode: string | null = null;
      let mpQrCodeBase64: string | null = null;
      if (manualConfirmation !== true) try {
        const mp = await createMpPixPayment({
          amountCents: finalCents,
          description: `DocePreço ${finalLabel} - ${tier}`,
          payerEmail: user?.email ?? 'cliente@docepreco.com',
          externalReference: pixRequestId,
          expirationMinutes: SUBSCRIPTION_MP_EXPIRATION_MINUTES,
        });

        mpQrCode = mp.qrCode;
        mpQrCodeBase64 = mp.qrCodeBase64;

        await pool.query(
          `UPDATE pix_requests SET mp_payment_id = $1, mp_qr_code = $2, mp_qr_code_base64 = $3,
             expires_at = NOW() + INTERVAL '${SUBSCRIPTION_PIX_TTL_MINUTES} minutes' WHERE id = $4`,
          [mp.paymentId, mpQrCode, mpQrCodeBase64, pixRequestId]
        );
      } catch (mpErr) {
        console.error('[PIX] Erro ao gerar QR no Mercado Pago (continuando no modo manual):', mpErr);
      }

      // Notifica admin via Telegram
      notifyPixRequest(
        user?.companyName ?? 'Usuário',
        user?.email ?? '',
        finalLabel,
        finalCents
      );

      res.status(201).json({
        success: true,
        data: {
          ...request,
          amount_cents: finalCents,
          mp_qr_code: mpQrCode,
          mp_qr_code_base64: mpQrCodeBase64,
        },
      });
    } catch (error) {
      console.error('[PIX] Create request error:', error);
      res.status(500).json({ success: false, error: 'Internal error' });
    }
  }

  /**
   * Calcula a elegibilidade e o valor de um upgrade Premium → Master pela
   * DIFERENÇA. Regras (todas exigidas):
   * - Usuário com Premium vigente AGORA (não free, não já master).
   * - Compra do Premium feita no MESMO DIA (fuso de Brasília). Fora disso, o
   *   cliente assina o Master normalmente pelo valor cheio.
   * - Diferença = (preço Master do ciclo) − (valor exato pago hoje no Premium),
   *   tudo calculado no servidor. Nunca confia em valor enviado pelo app.
   *
   * Retorna erro estruturado (com código) ou os valores em centavos.
   */
  private async computeUpgrade(
    userId: string
  ): Promise<
    | { ok: false; status: number; error: string; message: string }
    | { ok: true; diffCents: number; masterCents: number; premiumPaidCents: number; isAnnual: boolean; label: string }
  > {
    const user = await userRepo.findById(userId);
    if (!user) return { ok: false, status: 404, error: 'USER_NOT_FOUND', message: 'Usuário não encontrado.' };

    const activeTier = getActiveTier(user);
    if (activeTier === 'master') {
      return { ok: false, status: 409, error: 'ALREADY_MASTER', message: 'Você já tem o plano Master ativo.' };
    }
    if (activeTier !== 'premium') {
      return {
        ok: false,
        status: 409,
        error: 'NO_ACTIVE_PREMIUM',
        message: 'O upgrade com diferença é só para quem está com o Premium vigente. Assine o Master normalmente.',
      };
    }

    // Compra de Premium feita HOJE (fuso de Brasília) — base para a diferença.
    // Aceita PIX avulso ('pix_premium') e Pix Automático ('pix_auto_premium').
    const premiumBuy = await pool.query(
      `SELECT amount_cents FROM premium_events
       WHERE user_id = $1
         AND source = 'pix'
         AND product_id IS NOT NULL AND product_id NOT ILIKE '%master%'
         AND amount_cents IS NOT NULL AND amount_cents > 0
         AND (created_at AT TIME ZONE 'America/Sao_Paulo')::date
             = (NOW() AT TIME ZONE 'America/Sao_Paulo')::date
       ORDER BY created_at DESC
       LIMIT 1`,
      [userId]
    );
    if (premiumBuy.rows.length === 0) {
      return {
        ok: false,
        status: 409,
        error: 'PREMIUM_NOT_TODAY',
        message: 'A diferença só vale no mesmo dia da compra do Premium. Para trocar agora, assine o Master normalmente.',
      };
    }
    const premiumPaidCents: number = premiumBuy.rows[0].amount_cents;

    // Ciclo (mensal/anual) inferido pelo valor pago — mais próximo de qual preço de tabela.
    const prices = await getPixAmountCents();
    const isAnnual = Math.abs(premiumPaidCents - prices.annual) < Math.abs(premiumPaidCents - prices.monthly);
    const masterCents = isAnnual ? prices.masterAnnual : prices.masterMonthly;
    const diffCents = masterCents - premiumPaidCents;

    if (diffCents <= 0) {
      return { ok: false, status: 400, error: 'NO_DIFFERENCE', message: 'Não há diferença a cobrar para este upgrade.' };
    }

    return {
      ok: true,
      diffCents,
      masterCents,
      premiumPaidCents,
      isAnnual,
      label: `Upgrade para Master (${isAnnual ? 'Anual' : 'Mensal'})`,
    };
  }

  /**
   * Consulta se o usuário pode fazer upgrade pela diferença e quanto seria,
   * SEM criar cobrança (dry-run). Usado para exibir o banner no paywall.
   * GET /api/pix/upgrade/preview
   */
  async previewUpgrade(req: AuthRequest, res: Response): Promise<void> {
    const userId = req.userId;
    if (!userId) {
      res.status(401).json({ success: false, error: 'Unauthorized' });
      return;
    }
    try {
      const calc = await this.computeUpgrade(userId);
      if (!calc.ok) {
        res.json({ success: true, data: { eligible: false, reason: calc.error } });
        return;
      }
      res.json({
        success: true,
        data: {
          eligible: true,
          diffCents: calc.diffCents,
          masterCents: calc.masterCents,
          premiumPaidCents: calc.premiumPaidCents,
          isAnnual: calc.isAnnual,
        },
      });
    } catch (error) {
      console.error('[PIX] Preview upgrade error:', error);
      res.status(500).json({ success: false, error: 'Internal error' });
    }
  }

  /**
   * Cria a cobrança PIX do upgrade Premium → Master pela diferença (mobile).
   * POST /api/pix/upgrade
   *
   * Ao aprovar (webhook/admin), o fluxo normal já concede 'master' por 30 dias
   * novos — é o comportamento "renovar 30 dias + diferença".
   */
  async createUpgradeRequest(req: AuthRequest, res: Response): Promise<void> {
    const userId = req.userId;
    if (!userId) {
      res.status(401).json({ success: false, error: 'Unauthorized' });
      return;
    }

    try {
      await expireSubscriptionPixRequests(userId);
      await reconcileEfiSubscriptionPix(userId);
      const calc = await this.computeUpgrade(userId);
      if (!calc.ok) {
        res.status(calc.status).json({ success: false, error: calc.error, message: calc.message });
        return;
      }
      const { diffCents, masterCents, label } = calc;

      const user = await userRepo.findById(userId);

      // Reaproveita um pedido de upgrade ainda pendente e com o mesmo valor (evita QR duplicado).
      const existing = await pool.query(
        `SELECT id, status, plan_label, amount_cents, mp_qr_code, mp_qr_code_base64, mp_payment_id, efi_cycle,
                (${subscriptionPixDeadlineSql} <= NOW()) AS past_deadline,
                ${subscriptionPixManualSql} AS requires_manual_review FROM pix_requests
         WHERE user_id = $1 AND status = 'pending' AND product_type = 'subscription' AND plan_tier = 'master'
         ORDER BY created_at DESC LIMIT 1`,
        [userId]
      );
      const pending = existing.rows[0];
      if (pending?.efi_cycle || (usesEfiForSubscriptionPix() && !pending)) {
        if (pending && (pending.past_deadline || pending.plan_label !== label || pending.amount_cents !== diffCents)) {
          res.status(409).json({ success: false, error: PIX_ALREADY_PENDING });
          return;
        }
        // Preserve the existing 30-day upgrade rule. Approval keeps any later expiration.
        const request = pending ?? await reserveSubscriptionPix(userId, label, 'master', diffCents, null, false, 'monthly');
        if (!request) {
          res.status(409).json({ success: false, error: PIX_ALREADY_PENDING });
          return;
        }
        try {
          const { first_issue: firstIssue, ...data } = await issueEfiSubscriptionPix(request.id, diffCents);
          if (firstIssue) {
            try {
              await notifyPixRequest(user?.companyName ?? 'Usuário', user?.email ?? '', label, diffCents);
            } catch (notificationError) {
              console.error('[PIX Efí] Falha ao notificar upgrade:', notificationError);
            }
          }
          res.status(pending ? 200 : 201).json({ success: true, data: { ...data, diff_cents: diffCents, master_cents: masterCents } });
        } catch (error) {
          console.error('[PIX Efí] Falha ao gerar o upgrade:', error);
          res.status(503).json({ success: false, error: 'Não foi possível gerar o Pix agora. Tente novamente.' });
        }
        return;
      }
      if (pending?.requires_manual_review) {
        res.status(409).json({ success: false, error: PIX_ALREADY_PENDING });
        return;
      }
      if (pending?.mp_payment_id && (pending.past_deadline ||
        ((pending.amount_cents !== diffCents || !pending.mp_qr_code) &&
          !await closeUnpaidSubscriptionPix(pending.id, pending.mp_payment_id)))) {
        res.status(409).json({ success: false, error: PIX_ALREADY_PENDING });
        return;
      }
      if (existing.rows.length > 0 && existing.rows[0].amount_cents === diffCents && existing.rows[0].mp_qr_code) {
        const row = existing.rows[0];
        res.json({
          success: true,
          data: {
            id: row.id,
            status: row.status,
            alreadyExists: true,
            amount_cents: row.amount_cents,
            diff_cents: diffCents,
            master_cents: masterCents,
            mp_qr_code: row.mp_qr_code,
            mp_qr_code_base64: row.mp_qr_code_base64,
          },
        });
        return;
      }

      const request = await reserveSubscriptionPix(userId, label, 'master', diffCents);
      if (!request) {
        res.status(409).json({ success: false, error: PIX_ALREADY_PENDING });
        return;
      }
      const pixRequestId = request.id;

      let mpQrCode: string | null = null;
      let mpQrCodeBase64: string | null = null;
      try {
        const mp = await createMpPixPayment({
          amountCents: diffCents,
          description: `DocePreço ${label}`,
          payerEmail: user?.email ?? 'cliente@docepreco.com',
          externalReference: pixRequestId,
          expirationMinutes: SUBSCRIPTION_MP_EXPIRATION_MINUTES,
        });
        mpQrCode = mp.qrCode;
        mpQrCodeBase64 = mp.qrCodeBase64;
        await pool.query(
          `UPDATE pix_requests SET mp_payment_id = $1, mp_qr_code = $2, mp_qr_code_base64 = $3,
             expires_at = NOW() + INTERVAL '${SUBSCRIPTION_PIX_TTL_MINUTES} minutes' WHERE id = $4`,
          [mp.paymentId, mpQrCode, mpQrCodeBase64, pixRequestId]
        );
      } catch (mpErr) {
        console.error('[PIX] Erro ao gerar QR de upgrade no Mercado Pago:', mpErr);
      }

      notifyPixRequest(user?.companyName ?? 'Usuário', user?.email ?? '', label, diffCents);

      res.status(201).json({
        success: true,
        data: {
          ...request,
          amount_cents: diffCents,
          diff_cents: diffCents,
          master_cents: masterCents,
          mp_qr_code: mpQrCode,
          mp_qr_code_base64: mpQrCodeBase64,
        },
      });
    } catch (error) {
      console.error('[PIX] Create upgrade request error:', error);
      res.status(500).json({ success: false, error: 'Internal error' });
    }
  }

  /**
   * User checks their PIX request status (mobile).
   * GET /api/pix/status
   */
  async getStatus(req: AuthRequest, res: Response): Promise<void> {
    const userId = req.userId;
    if (!userId) {
      res.status(401).json({ success: false, error: 'Unauthorized' });
      return;
    }

    try {
      await expireSubscriptionPixRequests(userId);
      await reconcileEfiSubscriptionPix(userId);
      const result = await pool.query(
        `SELECT id, status, plan_label, plan_tier, amount_cents, created_at, reviewed_at, (efi_cycle IS NOT NULL) AS automatic_confirmation,
                (SELECT amount_cents = $2 AND plan_tier <> 'master' FROM pix_requests
                 WHERE user_id = $1 AND product_type = 'subscription' AND efi_cycle IS NULL
                 ORDER BY created_at DESC LIMIT 1) AS legacy_monthly,
                CASE WHEN status = 'pending' THEN mp_qr_code END AS mp_qr_code,
                CASE WHEN status = 'pending' THEN mp_qr_code_base64 END AS mp_qr_code_base64
         FROM pix_requests
         WHERE user_id = $1 AND product_type = 'subscription'
         ORDER BY created_at DESC
         LIMIT 1`,
        [userId, LEGACY_MONTHLY_CENTS]
      );

      if (result.rows.length === 0) {
        res.json({ success: true, data: null });
        return;
      }

      res.json({ success: true, data: result.rows[0] });
    } catch (error) {
      console.error('[PIX] Get status error:', error);
      res.status(500).json({ success: false, error: 'Internal error' });
    }
  }

  /**
   * User creates a recurring subscription via Pix Automático (mobile).
   * POST /api/pix/subscription
   * Body: { planLabel?: string, amountCents: number, planTier?: 'premium'|'master', frequencyMonths?: number }
   *
   * Cria um preapproval no Mercado Pago e devolve o init_point — o link onde o
   * usuário autoriza a recorrência uma única vez (Pix Automático ou cartão).
   * As cobranças seguintes chegam pelo webhook e estendem o premium sozinhas.
   */
  async createSubscription(req: AuthRequest, res: Response): Promise<void> {
    const userId = req.userId;
    if (!userId) {
      res.status(401).json({ success: false, error: 'Unauthorized' });
      return;
    }

    const { planLabel, amountCents, planTier, frequencyMonths } = req.body as {
      planLabel?: string;
      amountCents?: number;
      planTier?: 'premium' | 'master';
      frequencyMonths?: number;
    };
    const tier: 'premium' | 'master' = planTier === 'master' ? 'master' : 'premium';
    const months = frequencyMonths === 12 ? 12 : 1;
    const label = planLabel ?? (months === 12 ? 'Anual' : 'Mensal');

    if (!amountCents || amountCents <= 0) {
      res.status(400).json({ success: false, error: 'amountCents is required' });
      return;
    }

    try {
      // Já existe assinatura em andamento → devolve ela (com o link, se ainda pendente)
      const existing = await pool.query(
        `SELECT id, status, plan_label, plan_tier, amount_cents, frequency_months, init_point
         FROM pix_subscriptions
         WHERE user_id = $1 AND status IN ('pending', 'authorized')
         ORDER BY created_at DESC LIMIT 1`,
        [userId]
      );
      if (existing.rows.length > 0) {
        const row = existing.rows[0];
        res.json({
          success: true,
          data: {
            id: row.id,
            status: row.status,
            planLabel: row.plan_label,
            planTier: row.plan_tier,
            amountCents: row.amount_cents,
            frequencyMonths: row.frequency_months,
            initPoint: row.status === 'pending' ? row.init_point : null,
            alreadyExists: true,
          },
        });
        return;
      }

      const user = await userRepo.findById(userId);
      if (!user) {
        res.status(404).json({ success: false, error: 'User not found' });
        return;
      }

      // O MP recusa o preapproval com payer_email inválido — sem esta checagem o
      // usuário só vê "Não foi possível criar a assinatura", sem a causa real.
      if (!isValidEmail(user.email)) {
        console.error(`[PIX] Assinatura bloqueada: e-mail inválido na conta ${userId} — ${user.email}`);
        res.status(400).json({ success: false, error: INVALID_ACCOUNT_EMAIL_ERROR, code: 'INVALID_ACCOUNT_EMAIL' });
        return;
      }

      const inserted = await pool.query(
        `INSERT INTO pix_subscriptions (user_id, plan_tier, plan_label, amount_cents, frequency_months)
         VALUES ($1, $2, $3, $4, $5)
         RETURNING id`,
        [userId, tier, label, amountCents, months]
      );
      const subscriptionId: string = inserted.rows[0].id;

      let mp;
      try {
        mp = await createMpPreapproval({
          amountCents,
          reason: `DocePreço ${tier === 'master' ? 'Master' : 'Premium'} ${label} (renovação automática)`,
          payerEmail: user.email,
          externalReference: subscriptionId,
          frequencyMonths: months,
          backUrl: `${process.env.APP_BASE_URL}/api/pix/subscription/return`,
        });
      } catch (mpErr) {
        // Sem preapproval não há assinatura — remove a linha para o usuário poder tentar de novo
        await pool.query(`DELETE FROM pix_subscriptions WHERE id = $1`, [subscriptionId]);
        console.error('[PIX] Erro ao criar assinatura no MP:', mpErr);
        res.status(502).json({ success: false, error: 'Não foi possível criar a assinatura no Mercado Pago. Tente novamente.' });
        return;
      }

      await pool.query(
        `UPDATE pix_subscriptions SET mp_preapproval_id = $1, init_point = $2, updated_at = NOW() WHERE id = $3`,
        [mp.preapprovalId, mp.initPoint, subscriptionId]
      );

      res.status(201).json({
        success: true,
        data: {
          id: subscriptionId,
          status: 'pending',
          planLabel: label,
          planTier: tier,
          amountCents,
          frequencyMonths: months,
          initPoint: mp.initPoint,
        },
      });
    } catch (error) {
      console.error('[PIX] Create subscription error:', error);
      res.status(500).json({ success: false, error: 'Internal error' });
    }
  }

  /**
   * User checks their subscription (mobile).
   * GET /api/pix/subscription
   *
   * Enquanto pendente, sincroniza o status direto no MP — assim a autorização
   * aparece no app mesmo se o webhook atrasar ou se perder.
   */
  async getSubscription(req: AuthRequest, res: Response): Promise<void> {
    const userId = req.userId;
    if (!userId) {
      res.status(401).json({ success: false, error: 'Unauthorized' });
      return;
    }

    try {
      const result = await pool.query(
        `SELECT id, status, plan_label, plan_tier, amount_cents, frequency_months,
                init_point, mp_preapproval_id, last_charge_at, created_at
         FROM pix_subscriptions
         WHERE user_id = $1 AND status <> 'cancelled'
         ORDER BY created_at DESC LIMIT 1`,
        [userId]
      );

      if (result.rows.length === 0) {
        res.json({ success: true, data: null });
        return;
      }

      const row = result.rows[0];
      let status: string = row.status;
      let nextPaymentDate: string | null = null;

      if (row.mp_preapproval_id) {
        try {
          const mp = await getMpPreapproval(row.mp_preapproval_id);
          nextPaymentDate = mp.nextPaymentDate;
          if (mp.status !== status && ['pending', 'authorized', 'paused', 'cancelled'].includes(mp.status)) {
            status = mp.status;
            await pool.query(
              `UPDATE pix_subscriptions SET status = $1, updated_at = NOW() WHERE id = $2`,
              [status, row.id]
            );
          }
        } catch (mpErr) {
          console.error('[PIX] Erro ao sincronizar assinatura no MP:', mpErr);
        }
      }

      res.json({
        success: true,
        data: {
          id: row.id,
          status,
          planLabel: row.plan_label,
          planTier: row.plan_tier,
          amountCents: row.amount_cents,
          frequencyMonths: row.frequency_months,
          initPoint: status === 'pending' ? row.init_point : null,
          lastChargeAt: row.last_charge_at,
          nextPaymentDate,
          createdAt: row.created_at,
        },
      });
    } catch (error) {
      console.error('[PIX] Get subscription error:', error);
      res.status(500).json({ success: false, error: 'Internal error' });
    }
  }

  /**
   * User cancels their recurring subscription (mobile).
   * DELETE /api/pix/subscription
   *
   * Cancela só a recorrência — o período já pago continua valendo até o
   * premium_until, e o usuário volta a renovar manualmente se quiser.
   */
  async cancelSubscription(req: AuthRequest, res: Response): Promise<void> {
    const userId = req.userId;
    if (!userId) {
      res.status(401).json({ success: false, error: 'Unauthorized' });
      return;
    }

    try {
      const result = await pool.query(
        `SELECT id, mp_preapproval_id FROM pix_subscriptions
         WHERE user_id = $1 AND status IN ('pending', 'authorized', 'paused')
         ORDER BY created_at DESC LIMIT 1`,
        [userId]
      );
      if (result.rows.length === 0) {
        res.status(404).json({ success: false, error: 'No active subscription' });
        return;
      }

      const row = result.rows[0];
      if (row.mp_preapproval_id) {
        try {
          await cancelMpPreapproval(row.mp_preapproval_id);
        } catch (mpErr) {
          console.error('[PIX] Erro ao cancelar assinatura no MP:', mpErr);
        }
      }

      await pool.query(
        `UPDATE pix_subscriptions SET status = 'cancelled', updated_at = NOW() WHERE id = $1`,
        [row.id]
      );

      res.json({ success: true });
    } catch (error) {
      console.error('[PIX] Cancel subscription error:', error);
      res.status(500).json({ success: false, error: 'Internal error' });
    }
  }

  /**
   * Página de retorno do checkout de assinatura (back_url do Mercado Pago).
   * GET /api/pix/subscription/return
   */
  async subscriptionReturn(_req: Request, res: Response): Promise<void> {
    res.status(200).send(`<!doctype html>
<html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>DocePreço</title>
<style>body{font-family:sans-serif;display:flex;align-items:center;justify-content:center;min-height:100vh;margin:0;background:#FFF8F0;color:#3D2C29;text-align:center;padding:24px}div{max-width:340px}h1{font-size:22px}p{color:#7A6663}</style>
</head><body><div>
<h1>Tudo certo! 🎉</h1>
<p>Recebemos sua autorização. Pode fechar esta página e voltar para o app DocePreço — a confirmação aparece em instantes.</p>
</div></body></html>`);
  }

  /**
   * Admin lists recurring PIX subscriptions.
   * GET /api/admin/pix-subscriptions
   */
  async listSubscriptions(_req: Request, res: Response): Promise<void> {
    try {
      const result = await pool.query(
        `SELECT s.id, s.user_id, s.status, s.plan_label, s.plan_tier, s.amount_cents,
                s.frequency_months, s.last_charge_at, s.created_at,
                u.company_name, u.email, u.premium_until
         FROM pix_subscriptions s
         JOIN users u ON u.id = s.user_id
         ORDER BY s.created_at DESC
         LIMIT 200`
      );
      res.json({
        success: true,
        data: result.rows.map(r => ({
          id: r.id,
          userId: r.user_id,
          status: r.status,
          planLabel: r.plan_label,
          planTier: r.plan_tier,
          amountCents: r.amount_cents,
          frequencyMonths: r.frequency_months,
          lastChargeAt: r.last_charge_at,
          createdAt: r.created_at,
          companyName: r.company_name,
          email: r.email,
          premiumUntil: r.premium_until,
        })),
      });
    } catch (error) {
      console.error('[PIX] List subscriptions error:', error);
      res.status(500).json({ success: false, error: 'Internal error' });
    }
  }

  /**
   * Admin lists PIX requests.
   * GET /api/admin/pix-requests?status=pending
   */
  async listRequests(req: Request, res: Response): Promise<void> {
    const status = (req.query.status as string) || 'pending';

    try {
      const result = await pool.query(
        `SELECT pr.id, pr.user_id, pr.status, pr.plan_label, pr.plan_tier, pr.amount_cents,
                pr.created_at, pr.reviewed_at, pr.reviewed_by, pr.product_type, pr.ref_id,
                u.company_name, u.email, u.phone, u.is_premium, u.premium_until,
                b.image_url AS banner_image_url, b.duration_days AS banner_duration_days
         FROM pix_requests pr
         JOIN users u ON u.id = pr.user_id
         LEFT JOIN banners b ON b.id = pr.ref_id AND pr.product_type = 'ad_banner'
         WHERE pr.product_type IN ('subscription', 'ad_banner')
         ${status !== 'all' ? 'AND pr.status = $1' : ''}
         AND (pr.efi_txid IS NULL OR pr.status <> 'pending')
         ORDER BY pr.created_at DESC
         LIMIT 100`,
        status !== 'all' ? [status] : []
      );

      const data = result.rows.map(r => ({
        id: r.id,
        userId: r.user_id,
        status: r.status,
        productType: r.product_type ?? 'subscription',
        planLabel: r.plan_label,
        planTier: r.plan_tier ?? 'premium',
        amountCents: r.amount_cents,
        createdAt: r.created_at,
        reviewedAt: r.reviewed_at,
        reviewedBy: r.reviewed_by,
        companyName: r.company_name,
        email: r.email,
        phone: r.phone,
        isPremium: r.is_premium,
        premiumUntil: r.premium_until,
        // Anúncio de carrossel: arte e duração para o admin conferir antes de aprovar.
        bannerImageUrl: r.banner_image_url ?? null,
        bannerDurationDays: r.banner_duration_days ?? null,
      }));

      res.json({ success: true, data });
    } catch (error) {
      console.error('[PIX] List requests error:', error);
      res.status(500).json({ success: false, error: 'Internal error' });
    }
  }

  /**
   * Admin approves a PIX request → user becomes premium.
   * POST /api/admin/pix-requests/:id/approve
   * Body: { days?: number } — defaults to 30
   */
  async approveRequest(req: Request, res: Response): Promise<void> {
    const { id } = req.params;
    const { days, planTier, amountCents } = req.body as {
      days?: number;
      planTier?: 'premium' | 'master';
      amountCents?: number | null;
    };
    const premiumDays = days ?? 30;

    // Valor realmente recebido (ex.: upgrade cobrando só a diferença). Opcional:
    // quando ausente, mantém o valor cheio gravado na própria solicitação.
    if (amountCents != null && (!Number.isInteger(amountCents) || amountCents < 0)) {
      res.status(400).json({ success: false, error: 'amountCents deve ser um inteiro >= 0 ou nulo' });
      return;
    }

    try {
      // Get the request
      const reqResult = await pool.query(
        `SELECT user_id, status, plan_tier, amount_cents, product_type, ref_id, coupon_id FROM pix_requests WHERE id = $1 AND efi_cycle IS NULL AND efi_txid IS NULL`,
        [id]
      );
      if (reqResult.rows.length === 0) {
        res.status(404).json({ success: false, error: 'Request not found' });
        return;
      }
      if (reqResult.rows[0].status !== 'pending') {
        res.status(400).json({ success: false, error: 'Request already processed' });
        return;
      }

      const userId = reqResult.rows[0].user_id;

      // Compra de anúncio no carrossel → ativa o banner em vez de liberar premium.
      if (reqResult.rows[0].product_type === 'ad_banner') {
        const bannerId = reqResult.rows[0].ref_id as string | null;
        await pool.query(
          `UPDATE pix_requests SET status = 'approved', reviewed_at = NOW(), reviewed_by = 'admin' WHERE id = $1`,
          [id]
        );
        if (bannerId) {
          const banner = await bannerRepo.findById(bannerId);
          if (banner) await bannerRepo.activateSponsored(bannerId, banner.durationDays);
        }
        const adTokens = await pushTokenRepo.findByUserId(userId);
        if (adTokens.length > 0) {
          await sendPushNotifications(
            adTokens.map(t => t.token),
            'Anúncio no ar! 🎉',
            'Seu pagamento foi confirmado e seu banner já está aparecendo na Home do DocePreço.',
            { screen: 'Home' }
          );
        }
        res.json({ success: true, data: { bannerId } });
        return;
      }
      // Tier the user asked for, with an optional admin override in the body.
      const tier: 'premium' | 'master' =
        planTier === 'master' || planTier === 'premium'
          ? planTier
          : reqResult.rows[0].plan_tier === 'master' ? 'master' : 'premium';
      const premiumUntil = new Date();
      premiumUntil.setDate(premiumUntil.getDate() + premiumDays);

      // Valor a registrar como receita: o que o admin informou ter recebido
      // (ex.: upgrade cobrando só a diferença) ou, na ausência, o valor cheio
      // da própria solicitação. Evita contar receita a mais no dashboard.
      const receivedCents = amountCents != null ? amountCents : (reqResult.rows[0].amount_cents ?? null);

      // Update request status (e alinha o valor da solicitação ao recebido).
      await pool.query(
        `UPDATE pix_requests SET status = 'approved', reviewed_at = NOW(), reviewed_by = 'admin', amount_cents = $2
         WHERE id = $1`,
        [id, receivedCents]
      );

      // Grant the chosen tier (manual platform).
      await userRepo.updatePlanTier(userId, tier, premiumUntil, 'pix');

      // Oferta win-back vinculada a este pedido → marca como resgatada
      await redeemByPixRequest(id).catch(() => {});

      // Cupom usado neste pedido → credita o uso agora que o pagamento entrou.
      await creditCoupon(reqResult.rows[0].coupon_id);

      // Record premium event (com o valor efetivamente recebido)
      const pixAmountCents = receivedCents;
      await pool.query(
        `INSERT INTO premium_events (user_id, event_type, source, platform, product_id, expiration_at, store, amount_cents)
         VALUES ($1, 'INITIAL_PURCHASE', 'pix', 'manual', $2, $3, 'PIX', $4)`,
        [userId, tier === 'master' ? 'pix_master' : 'pix_premium', premiumUntil, pixAmountCents]
      );

      // Send push notification to user
      const tokens = await pushTokenRepo.findByUserId(userId);
      if (tokens.length > 0) {
        await sendPushNotifications(
          tokens.map(t => t.token),
          'Pagamento aprovado! 🎉',
          'Seu pagamento via PIX foi confirmado. Aproveite o DocePreço Premium!',
          { screen: 'Home' }
        );
      }

      const user = await userRepo.findById(userId);
      notifyPremiumEvent(user?.companyName ?? 'Usuário', 'PIX_APPROVED', 'pix');

      res.json({ success: true, data: { userId, premiumUntil } });
    } catch (error) {
      console.error('[PIX] Approve error:', error);
      res.status(500).json({ success: false, error: 'Internal error' });
    }
  }

  /**
   * Webhook do Mercado Pago — aprovação automática ao receber confirmação de pagamento.
   * POST /api/pix/webhook/mercadopago
   */
  async handleWebhook(req: Request, res: Response): Promise<void> {
    // Responde 200 imediatamente para o MP não reenviar
    res.status(200).json({ received: true });

    try {
      const body = req.body as { type?: string; topic?: string; data?: { id?: string } };
      const type = body.type ?? body.topic;
      const dataId = body.data?.id ? String(body.data.id) : null;

      if (!type || !dataId) return;

      // Eventos de assinatura recorrente (Pix Automático)
      if (type === 'subscription_preapproval') {
        await this.handlePreapprovalEvent(dataId);
        return;
      }
      if (type === 'subscription_authorized_payment') {
        await this.handleSubscriptionChargeEvent(dataId);
        return;
      }

      if (type !== 'payment') return;

      const paymentId = dataId;

      // Consulta o pagamento no MP para confirmar status
      let mpInfo: { status: string; externalReference: string };
      try {
        mpInfo = await getMpPaymentInfo(paymentId);
      } catch (err) {
        console.error('[PIX Webhook] Erro ao consultar pagamento no MP:', err);
        return;
      }

      if (mpInfo.status !== 'approved') return;

      const pixRequestId = mpInfo.externalReference;
      if (!pixRequestId) return;

      // Busca a pix_request correspondente
      const reqResult = await pool.query(
        `SELECT id, user_id, status, plan_tier, amount_cents, product_type, ref_id, coupon_id FROM pix_requests WHERE id = $1 AND efi_cycle IS NULL AND efi_txid IS NULL`,
        [pixRequestId]
      );

      if (reqResult.rows.length === 0) {
        console.warn(`[PIX Webhook] pix_request não encontrada: ${pixRequestId}`);
        return;
      }

      if (reqResult.rows[0].status !== 'pending') {
        console.log(`[PIX Webhook] pix_request ${pixRequestId} já processada (${reqResult.rows[0].status})`);
        return;
      }

      const userId = reqResult.rows[0].user_id;

      // Compra de anúncio no carrossel → ativa o banner e encerra aqui.
      if (reqResult.rows[0].product_type === 'ad_banner') {
        const bannerId = reqResult.rows[0].ref_id as string | null;
        await pool.query(
          `UPDATE pix_requests SET status = 'approved', reviewed_at = NOW(), reviewed_by = 'mercadopago' WHERE id = $1`,
          [pixRequestId]
        );
        if (bannerId) {
          const banner = await bannerRepo.findById(bannerId);
          if (banner) await bannerRepo.activateSponsored(bannerId, banner.durationDays);
        }
        const tokens = await pushTokenRepo.findByUserId(userId);
        if (tokens.length > 0) {
          await sendPushNotifications(
            tokens.map(t => t.token),
            'Anúncio no ar! 🎉',
            'Seu pagamento foi confirmado e seu banner já está aparecendo na Home do DocePreço.',
            { screen: 'Home' }
          );
        }
        console.log(`[PIX Webhook] Anúncio ${bannerId} ativado via MP (payment ${paymentId})`);
        return;
      }


      const tier: 'premium' | 'master' = reqResult.rows[0].plan_tier === 'master' ? 'master' : 'premium';
      const premiumDays = tier === 'master' ? 30 : 30;
      const premiumUntil = new Date();
      premiumUntil.setDate(premiumUntil.getDate() + premiumDays);

      await pool.query(
        `UPDATE pix_requests SET status = 'approved', reviewed_at = NOW(), reviewed_by = 'mercadopago' WHERE id = $1`,
        [pixRequestId]
      );

      await userRepo.updatePlanTier(userId, tier, premiumUntil, 'pix');

      // Oferta win-back vinculada a este pedido → marca como resgatada
      await redeemByPixRequest(pixRequestId).catch(() => {});

      // Cupom usado neste pedido → credita o uso na confirmação automática.
      await creditCoupon(reqResult.rows[0].coupon_id);

      const pixAmountCents = reqResult.rows[0].amount_cents ?? null;
      await pool.query(
        `INSERT INTO premium_events (user_id, event_type, source, platform, product_id, expiration_at, store, amount_cents)
         VALUES ($1, 'INITIAL_PURCHASE', 'pix', 'manual', $2, $3, 'PIX', $4)`,
        [userId, tier === 'master' ? 'pix_master' : 'pix_premium', premiumUntil, pixAmountCents]
      );

      // Notifica o usuário por push
      const tokens = await pushTokenRepo.findByUserId(userId);
      if (tokens.length > 0) {
        await sendPushNotifications(
          tokens.map(t => t.token),
          'Pagamento aprovado! 🎉',
          'Seu pagamento via PIX foi confirmado. Aproveite o DocePreço Premium!',
          { screen: 'Home' }
        );
      }

      const user = await userRepo.findById(userId);
      notifyPremiumEvent(user?.companyName ?? 'Usuário', 'PIX_APPROVED', 'pix');

      console.log(`[PIX Webhook] Usuário ${userId} aprovado automaticamente via MP (payment ${paymentId})`);
    } catch (err) {
      console.error('[PIX Webhook] Erro inesperado:', err);
    }
  }

  /**
   * Webhook 'subscription_preapproval' — mudança de status da assinatura
   * (autorizada, pausada ou cancelada pelo usuário no banco/MP).
   */
  private async handlePreapprovalEvent(preapprovalId: string): Promise<void> {
    let mp: { status: string; externalReference: string };
    try {
      mp = await getMpPreapproval(preapprovalId);
    } catch (err) {
      console.error('[PIX Webhook] Erro ao consultar preapproval no MP:', err);
      return;
    }

    const result = await pool.query(
      `SELECT id, user_id, status FROM pix_subscriptions WHERE mp_preapproval_id = $1`,
      [preapprovalId]
    );
    if (result.rows.length === 0) {
      console.warn(`[PIX Webhook] Assinatura não encontrada para preapproval ${preapprovalId}`);
      return;
    }

    const row = result.rows[0];
    if (!['pending', 'authorized', 'paused', 'cancelled'].includes(mp.status) || mp.status === row.status) return;

    await pool.query(
      `UPDATE pix_subscriptions SET status = $1, updated_at = NOW() WHERE id = $2`,
      [mp.status, row.id]
    );
    console.log(`[PIX Webhook] Assinatura ${row.id}: ${row.status} → ${mp.status}`);

    // Recém-autorizada → avisa o usuário que a renovação automática está ativa
    if (mp.status === 'authorized' && row.status === 'pending') {
      const tokens = await pushTokenRepo.findByUserId(row.user_id);
      if (tokens.length > 0) {
        await sendPushNotifications(
          tokens.map(t => t.token),
          'Renovação automática ativada! 🎉',
          'Seu Pix Automático foi autorizado. Sua assinatura do DocePreço agora renova sozinha.',
          { screen: 'Home' }
        );
      }
    }
  }

  /**
   * Webhook 'subscription_authorized_payment' — cobrança recorrente da
   * assinatura. Cada cobrança aprovada estende o premium pelo período do plano.
   */
  private async handleSubscriptionChargeEvent(authorizedPaymentId: string): Promise<void> {
    let charge: { preapprovalId: string; amountCents: number; paymentId: string | null; paymentStatus: string | null };
    try {
      charge = await getMpAuthorizedPayment(authorizedPaymentId);
    } catch (err) {
      console.error('[PIX Webhook] Erro ao consultar cobrança recorrente no MP:', err);
      return;
    }

    if (charge.paymentStatus !== 'approved' || !charge.preapprovalId) return;

    const result = await pool.query(
      `SELECT id, user_id, plan_tier, plan_label, amount_cents, frequency_months, status
       FROM pix_subscriptions WHERE mp_preapproval_id = $1`,
      [charge.preapprovalId]
    );
    if (result.rows.length === 0) {
      console.warn(`[PIX Webhook] Assinatura não encontrada para cobrança ${authorizedPaymentId}`);
      return;
    }

    const sub = result.rows[0];
    // O MP reenvia webhooks — o UNIQUE em mp_payment_id garante crédito único por cobrança
    const chargeKey = charge.paymentId ?? `authorized_${authorizedPaymentId}`;
    const insertResult = await pool.query(
      `INSERT INTO pix_subscription_charges (subscription_id, mp_payment_id, amount_cents, status)
       VALUES ($1, $2, $3, 'approved')
       ON CONFLICT (mp_payment_id) DO NOTHING
       RETURNING id`,
      [sub.id, chargeKey, charge.amountCents || sub.amount_cents]
    );
    if (insertResult.rows.length === 0) {
      console.log(`[PIX Webhook] Cobrança ${chargeKey} já processada`);
      return;
    }

    const tier: 'premium' | 'master' = sub.plan_tier === 'master' ? 'master' : 'premium';
    const months: number = sub.frequency_months ?? 1;
    const premiumDays = months === 12 ? 365 : 30 * months;
    const premiumUntil = new Date();
    premiumUntil.setDate(premiumUntil.getDate() + premiumDays);

    await userRepo.updatePlanTier(sub.user_id, tier, premiumUntil, 'pix');

    const countResult = await pool.query(
      `SELECT COUNT(*)::int AS total FROM pix_subscription_charges WHERE subscription_id = $1`,
      [sub.id]
    );
    const isFirstCharge = (countResult.rows[0]?.total ?? 1) <= 1;

    await pool.query(
      `INSERT INTO premium_events (user_id, event_type, source, platform, product_id, expiration_at, store, amount_cents)
       VALUES ($1, $2, 'pix', 'manual', $3, $4, 'PIX', $5)`,
      [
        sub.user_id,
        isFirstCharge ? 'INITIAL_PURCHASE' : 'RENEWAL',
        tier === 'master' ? 'pix_auto_master' : 'pix_auto_premium',
        premiumUntil,
        charge.amountCents || sub.amount_cents,
      ]
    );

    await pool.query(
      `UPDATE pix_subscriptions SET status = 'authorized', last_charge_at = NOW(), updated_at = NOW() WHERE id = $1`,
      [sub.id]
    );

    const tokens = await pushTokenRepo.findByUserId(sub.user_id);
    if (tokens.length > 0) {
      await sendPushNotifications(
        tokens.map(t => t.token),
        isFirstCharge ? 'Pagamento aprovado! 🎉' : 'Assinatura renovada! 🎉',
        isFirstCharge
          ? 'Seu Pix Automático foi confirmado. Aproveite o DocePreço Premium!'
          : 'Sua assinatura do DocePreço foi renovada automaticamente via Pix. Bons negócios!',
        { screen: 'Home' }
      );
    }

    const user = await userRepo.findById(sub.user_id);
    notifyPremiumEvent(user?.companyName ?? 'Usuário', isFirstCharge ? 'PIX_AUTO_APPROVED' : 'PIX_AUTO_RENEWAL', 'pix');

    console.log(`[PIX Webhook] Assinatura ${sub.id} ${isFirstCharge ? 'iniciada' : 'renovada'} — premium até ${premiumUntil.toISOString()}`);
  }

  /**
   * Admin rejects a PIX request.
   * POST /api/admin/pix-requests/:id/reject
   */
  async rejectRequest(req: Request, res: Response): Promise<void> {
    const { id } = req.params;

    try {
      const reqResult = await pool.query(
        `SELECT user_id, status, product_type, ref_id FROM pix_requests WHERE id = $1 AND efi_cycle IS NULL AND efi_txid IS NULL`,
        [id]
      );
      if (reqResult.rows.length === 0) {
        res.status(404).json({ success: false, error: 'Request not found' });
        return;
      }
      if (reqResult.rows[0].status !== 'pending') {
        res.status(400).json({ success: false, error: 'Request already processed' });
        return;
      }

      await pool.query(
        `UPDATE pix_requests SET status = 'rejected', reviewed_at = NOW(), reviewed_by = 'admin'
         WHERE id = $1`,
        [id]
      );

      const userId = reqResult.rows[0].user_id;
      const isAdBanner = reqResult.rows[0].product_type === 'ad_banner';

      // Anúncio recusado → remove o banner pendente para não deixar lixo.
      if (isAdBanner && reqResult.rows[0].ref_id) {
        await bannerRepo.delete(reqResult.rows[0].ref_id as string);
      }

      // Notify user
      const tokens = await pushTokenRepo.findByUserId(userId);
      if (tokens.length > 0) {
        await sendPushNotifications(
          tokens.map(t => t.token),
          isAdBanner ? 'Anúncio não confirmado' : 'Pagamento não confirmado',
          isAdBanner
            ? 'Não conseguimos confirmar o pagamento do seu anúncio. Por favor, tente novamente ou entre em contato.'
            : 'Não conseguimos confirmar seu pagamento via PIX. Por favor, tente novamente ou entre em contato.',
          { screen: isAdBanner ? 'Home' : 'Paywall' }
        );
      }

      res.json({ success: true });
    } catch (error) {
      console.error('[PIX] Reject error:', error);
      res.status(500).json({ success: false, error: 'Internal error' });
    }
  }
}
