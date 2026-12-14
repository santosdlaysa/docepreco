import { Request, Response } from 'express';
import { pool } from '../../infrastructure/database/connection';
import { sendPushNotifications } from '../../infrastructure/services/pushService';
import { PostgresPushTokenRepository } from '../../infrastructure/repositories/PostgresPushTokenRepository';
import { sendWinbackWhatsAppTemplate } from '../../infrastructure/services/whatsappService';
import { normalizeMarketingEmail, sendWinbackBroadcast } from '../../infrastructure/services/winbackEmailService';

const pushTokenRepo = new PostgresPushTokenRepository();

interface EligibleUser {
  id: string;
  company_name: string;
  email: string;
  phone: string | null;
  whatsapp_marketing_opt_in: boolean;
  premium_until: Date;
  last_product: string | null;
}

function formatBRL(cents: number): string {
  return `R$ ${(cents / 100).toFixed(2).replace('.', ',')}`;
}

/** Preços mensais atuais (centavos) a partir do app_settings, com os mesmos defaults do PlanConfig. */
async function getMonthlyPrices(): Promise<{ premium: number; master: number }> {
  const result = await pool.query(
    `SELECT key, value FROM app_settings WHERE key IN ('plan_pix_monthly', 'plan_pix_monthly_master')`
  );
  let premium = 1999;
  let master = 3999;
  for (const row of result.rows) {
    try {
      const parsed = JSON.parse(row.value);
      if (typeof parsed?.amountCents === 'number' && parsed.amountCents > 0) {
        if (row.key === 'plan_pix_monthly') premium = parsed.amountCents;
        else master = parsed.amountCents;
      }
    } catch {
      // valor inválido no settings → mantém default
    }
  }
  return { premium, master };
}

/** Ex-assinantes (premium expirado), inclusive quem já recebeu uma oferta. */
async function findEligibleUsers(userIds?: string[]): Promise<EligibleUser[]> {
  const params: unknown[] = [];
  let idFilter = '';
  if (userIds && userIds.length > 0) {
    params.push(userIds);
    idFilter = `AND u.id = ANY($1::uuid[])`;
  }
  const result = await pool.query(
    `SELECT u.id, u.company_name, u.email, u.phone, u.whatsapp_marketing_opt_in, u.premium_until,
            (SELECT pe.product_id FROM premium_events pe
             WHERE pe.user_id = u.id AND pe.product_id IS NOT NULL
             ORDER BY pe.created_at DESC LIMIT 1) AS last_product
     FROM users u
     WHERE u.is_premium = FALSE
       AND u.premium_until IS NOT NULL
       AND u.premium_until <= NOW()
       ${idFilter}
     ORDER BY u.premium_until DESC`,
    params
  );
  return result.rows;
}

export class WinbackController {
  /**
   * Lista ex-assinantes elegíveis para a campanha (prévia antes do disparo).
   * GET /api/admin/winback/eligible
   */
  async listEligible(_req: Request, res: Response): Promise<void> {
    try {
      const users = await findEligibleUsers();
      res.json({
        success: true,
        data: users.map(u => ({
          userId: u.id,
          companyName: u.company_name,
          email: u.email,
          phone: u.phone,
          premiumUntil: u.premium_until,
          lastProduct: u.last_product,
        })),
      });
    } catch (error) {
      console.error('[Winback] List eligible error:', error);
      res.status(500).json({ success: false, error: 'Internal error' });
    }
  }

  /**
   * Dispara a campanha win-back: cria ofertas e envia push + e-mail (+ WhatsApp opcional).
   * POST /api/admin/winback/send
   * Body: { discountPercent?: number, validDays?: number, userIds?: string[], includeWhatsapp?: boolean, includeChat?: boolean }
   */
  async sendCampaign(req: Request, res: Response): Promise<void> {
    const {
      discountPercent = 50,
      validDays = 7,
      userIds,
      includeWhatsapp = false,
      includeChat = false,
    } = req.body as {
      discountPercent?: number;
      validDays?: number;
      userIds?: string[];
      includeWhatsapp?: boolean;
      includeChat?: boolean;
    };

    if (userIds !== undefined && (!Array.isArray(userIds) || userIds.length === 0
      || userIds.some(id => typeof id !== 'string' || !id.trim()))) {
      res.status(400).json({ success: false, error: 'userIds deve conter ao menos um usuário válido' });
      return;
    }
    if (typeof includeChat !== 'boolean') {
      res.status(400).json({ success: false, error: 'includeChat deve ser booleano' });
      return;
    }
    if (!Number.isInteger(discountPercent) || discountPercent < 1 || discountPercent > 90) {
      res.status(400).json({ success: false, error: 'discountPercent deve ser um inteiro entre 1 e 90' });
      return;
    }
    if (!Number.isInteger(validDays) || validDays < 1 || validDays > 60) {
      res.status(400).json({ success: false, error: 'validDays deve ser um inteiro entre 1 e 60' });
      return;
    }

    try {
      const eligible = await findEligibleUsers(userIds);
      if (eligible.length === 0) {
        res.json({ success: true, data: { total: 0, offersCreated: 0, pushSent: 0, emailSent: 0, whatsappSent: 0, chatSent: 0, users: [] } });
        return;
      }

      const prices = await getMonthlyPrices();
      const expiresAt = new Date();
      expiresAt.setDate(expiresAt.getDate() + validDays);
      const validUntilLabel = expiresAt.toLocaleDateString('pt-BR', { timeZone: 'America/Sao_Paulo' });

      let pushSent = 0;
      let whatsappSent = 0;
      let chatSent = 0;
      const users: Array<{ userId: string; companyName: string; offerId: string; emailAddress: string;
        push: boolean; email: boolean; whatsapp: boolean; chat: boolean }> = [];

      for (const user of eligible) {
        // Substitui a oferta anterior atomicamente e preserva o histórico de envios.
        const client = await pool.connect();
        let offerId: string;
        try {
          await client.query('BEGIN');
          const currentUser = await client.query(
            `SELECT id FROM users WHERE id = $1 AND is_premium = FALSE
             AND premium_until <= NOW() FOR UPDATE`,
            [user.id]
          );
          if (currentUser.rows.length === 0) {
            await client.query('ROLLBACK');
            continue;
          }
          await client.query(
            `UPDATE winback_offers SET status = 'cancelled'
             WHERE user_id = $1 AND status = 'active'`,
            [user.id]
          );
          const offerResult = await client.query(
            `INSERT INTO winback_offers (user_id, discount_percent, expires_at)
             VALUES ($1, $2, $3) RETURNING id`,
            [user.id, discountPercent, expiresAt]
          );
          offerId = offerResult.rows[0].id;
          if (includeChat) {
            const tier = (user.last_product ?? '').toLowerCase().includes('master') ? 'master' : 'premium';
            const message = `Oi, ${user.company_name}! 💖 Volte para o DocePreço com ${discountPercent}% de desconto no pagamento via PIX!\n\n` +
              `Oferta válida até ${expiresAt.toLocaleString('pt-BR', { timeZone: 'America/Sao_Paulo' })} (horário de Brasília). Toque no botão abaixo e gere o PIX com desconto, sem cupom.\n[[assinar:${tier}]]`;
            await client.query(
              `INSERT INTO support_messages (user_id, sender_type, message) VALUES ($1, 'admin', $2)`,
              [user.id, message]
            );
          }
          await client.query('COMMIT');
        } catch (error) {
          await client.query('ROLLBACK');
          throw error;
        } finally {
          client.release();
        }

        const isMaster = (user.last_product ?? '').toLowerCase().includes('master');
        const fullCents = isMaster ? prices.master : prices.premium;
        const discountedCents = Math.max(0, Math.round(fullCents * (100 - discountPercent) / 100));

        let pushOk = false;
        let whatsOk = false;

        // Push (best effort — muitos expirados podem não ter mais o app)
        try {
          const tokens = await pushTokenRepo.findByUserId(user.id);
          if (tokens.length > 0) {
            const count = await sendPushNotifications(
              tokens.map(t => t.token),
              'Um presente para você voltar! 🎁',
              `${user.company_name}, volte com ${discountPercent}% de desconto no primeiro mês: de ${formatBRL(fullCents)} por ${formatBRL(discountedCents)}. Válido até ${validUntilLabel}!`,
              { type: 'winback_offer', screen: includeChat ? 'SupportChat' : 'Paywall' }
            );
            pushOk = count > 0;
          }
        } catch (err) {
          console.error(`[Winback] Push falhou para ${user.email}:`, err);
        }

        // WhatsApp: somente template de marketing aprovado e contato com opt-in.
        if (includeWhatsapp && user.phone && user.whatsapp_marketing_opt_in) {
          try {
            await sendWinbackWhatsAppTemplate(user.phone, {
              companyName: user.company_name,
              discountPercent,
              fullPriceLabel: formatBRL(fullCents),
              discountedPriceLabel: formatBRL(discountedCents),
              validUntilLabel,
            });
            whatsOk = true;
          } catch (err) {
            console.error(`[Winback] WhatsApp falhou para ${user.email}:`, err);
          }
        }

        await pool.query(
          `UPDATE winback_offers SET push_sent = $1, whatsapp_sent = $2 WHERE id = $3`,
          [pushOk, whatsOk, offerId]
        );

        if (pushOk) pushSent++;
        if (whatsOk) whatsappSent++;
        if (includeChat) chatSent++;
        users.push({ userId: user.id, companyName: user.company_name, offerId, emailAddress: normalizeMarketingEmail(user.email),
          push: pushOk, email: false, whatsapp: whatsOk, chat: includeChat });
      }

      let emailSent = 0;
      let emailBroadcastId: string | null = null;
      let emailError: string | undefined;
      if (users.length > 0) {
        try {
          const broadcast = await sendWinbackBroadcast(
            users.map(user => user.emailAddress),
            { discountPercent, validUntilLabel },
            async emails => {
              const selectedOffers = users.filter(user => emails.has(user.emailAddress));
              const { rows } = await pool.query<{ id: string; email: string }>(
                `SELECT w.id, u.email FROM winback_offers w JOIN users u ON u.id = w.user_id
                 WHERE w.id = ANY($1::uuid[]) AND w.status = 'active' AND w.expires_at > NOW()
                   AND u.is_premium = FALSE AND u.premium_until <= NOW()`,
                [selectedOffers.map(offer => offer.offerId)]
              );
              const currentEmails = new Map(rows.map(row => [row.id, normalizeMarketingEmail(row.email)]));
              if (selectedOffers.some(offer => currentEmails.get(offer.offerId) !== offer.emailAddress)) {
                throw new Error('A lista mudou durante a preparação. Confira os ex-assinantes antes de reenviar.');
              }
            }
          );
          emailBroadcastId = broadcast.broadcastId;
          emailSent = broadcast.queuedEmails.size;

          if (emailSent > 0) {
            const acceptedOfferIds: string[] = [];
            users.forEach(user => {
              if (!broadcast.queuedEmails.has(user.emailAddress)) return;
              user.email = true;
              acceptedOfferIds.push(user.offerId);
            });
            await pool.query('UPDATE winback_offers SET email_sent = TRUE WHERE id = ANY($1::uuid[])', [acceptedOfferIds]);
          }
        } catch (error) {
          console.error('[Winback] Falha no e-mail da campanha:', error);
          emailError = emailBroadcastId
            ? 'O Resend aceitou a campanha, mas não foi possível atualizar o histórico de e-mails.'
            : error instanceof Error ? error.message : 'Não foi possível enfileirar os e-mails no Resend.';
        }
      }

      res.json({
        success: true,
        data: { total: eligible.length, offersCreated: users.length, pushSent, emailSent, emailBroadcastId, emailError,
          emailSkipped: users.filter(user => !user.email).length, whatsappSent, chatSent,
          users: users.map(({ offerId, emailAddress, ...user }) => user) },
      });
    } catch (error) {
      console.error('[Winback] Send campaign error:', error);
      res.status(500).json({ success: false, error: 'Internal error' });
    }
  }

  /**
   * Lista ofertas win-back com status para acompanhamento.
   * GET /api/admin/winback
   */
  async list(_req: Request, res: Response): Promise<void> {
    try {
      const result = await pool.query(
        `SELECT w.id, w.user_id, w.discount_percent, w.status, w.expires_at,
                w.push_sent, w.email_sent, w.whatsapp_sent, w.redeemed_at, w.created_at,
                u.company_name, u.email, u.is_premium, u.premium_until
         FROM winback_offers w
         JOIN users u ON u.id = w.user_id
         ORDER BY w.created_at DESC
         LIMIT 200`
      );
      const data = result.rows.map(r => ({
        id: r.id,
        userId: r.user_id,
        companyName: r.company_name,
        email: r.email,
        discountPercent: r.discount_percent,
        // Oferta ativa já vencida aparece como 'expired' sem precisar de cron
        status: r.status === 'active' && new Date(r.expires_at) <= new Date() ? 'expired' : r.status,
        expiresAt: r.expires_at,
        pushSent: r.push_sent,
        emailSent: r.email_sent,
        whatsappSent: r.whatsapp_sent,
        redeemedAt: r.redeemed_at,
        createdAt: r.created_at,
        isPremiumNow: r.is_premium,
      }));
      res.json({ success: true, data });
    } catch (error) {
      console.error('[Winback] List error:', error);
      res.status(500).json({ success: false, error: 'Internal error' });
    }
  }
}
