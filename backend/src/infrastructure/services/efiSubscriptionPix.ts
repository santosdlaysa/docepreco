import QRCode from 'qrcode';
import { pool } from '../database/connection';
import { cancelEfiPixCharge, createEfiPixCharge, getEfiPixCharge } from './efiPixService';
import { SUBSCRIPTION_PIX_TTL_MINUTES } from './subscriptionPixExpiration';

type Cycle = 'monthly' | 'annual';
type PendingRequest = { id: string; amount_cents: number; past_deadline: boolean };
const expirationSeconds = SUBSCRIPTION_PIX_TTL_MINUTES * 60;
const txidFor = (id: string) => id.replace(/-/g, '');

// Keep the deployed environment key for the provider used by all checkouts.
export function usesEfiForSubscriptionPix(): boolean {
  return process.env.WEB_SUBSCRIPTION_PIX_PROVIDER === 'efi';
}

export async function issueEfiSubscriptionPix(id: string, amountCents: number) {
  const txid = txidFor(id);
  const charge = await getEfiPixCharge(txid) ?? await createEfiPixCharge(txid, amountCents, expirationSeconds);
  if (charge.txid !== txid || charge.status !== 'ATIVA' || !charge.pixCopiaECola) {
    throw new Error('A cobrança da Efí não está disponível para pagamento.');
  }
  const expiresAt = new Date(Date.parse(charge.calendario.criacao) + charge.calendario.expiracao * 1000);
  if (!(expiresAt.getTime() > Date.now())) throw new Error('O Pix da Efí expirou.');
  const qrImage = await QRCode.toBuffer(charge.pixCopiaECola, { width: 280, margin: 2 });
  const result = await pool.query(
    `WITH previous AS (
       SELECT id, mp_qr_code IS NULL AS first_issue FROM pix_requests
       WHERE id = $1 AND efi_cycle IS NOT NULL AND status = 'pending' FOR UPDATE
     )
     UPDATE pix_requests p SET mp_qr_code = $2, mp_qr_code_base64 = $3, expires_at = $4
     FROM previous WHERE p.id = previous.id
     RETURNING p.id, p.status, p.amount_cents, p.created_at, p.reviewed_at, p.mp_qr_code,
               p.mp_qr_code_base64, TRUE AS automatic_confirmation, previous.first_issue`,
    [id, charge.pixCopiaECola, qrImage.toString('base64'), expiresAt],
  );
  if (!result.rows[0]) throw new Error('A cobrança já foi processada.');
  return result.rows[0];
}

function receivedCents(amount: string): number {
  if (!/^\d+\.\d{2}$/.test(amount)) return NaN;
  return Number(amount.replace('.', ''));
}

async function activateEfiSubscription(id: string, amountCents: number, paidAt: Date): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const result = await client.query<{ user_id: string; plan_tier: string; coupon_id: string | null; efi_cycle: Cycle }>(
      `UPDATE pix_requests SET status = 'approved', reviewed_at = NOW(), reviewed_by = 'efi'
       WHERE id = $1 AND efi_cycle IS NOT NULL AND status = 'pending' AND amount_cents = $2
       RETURNING user_id, plan_tier, coupon_id, efi_cycle`,
      [id, amountCents],
    );
    const row = result.rows[0];
    if (row) {
      const until = new Date(paidAt);
      until.setUTCDate(until.getUTCDate() + (row.efi_cycle === 'annual' ? 365 : 30));
      await client.query(
        `UPDATE users SET is_premium = TRUE, plan_tier = $2, premium_until = GREATEST(premium_until, $3),
                          premium_platform = 'pix' WHERE id = $1`,
        [row.user_id, row.plan_tier, until],
      );
      await client.query(
        `INSERT INTO premium_events (user_id, event_type, source, platform, product_id, expiration_at, store, amount_cents)
         VALUES ($1, 'INITIAL_PURCHASE', 'pix', 'manual', $2, $3, 'PIX', $4)`,
        [row.user_id, `pix_${row.plan_tier}`, until, amountCents],
      );
      await client.query(
        `UPDATE winback_offers SET status = 'redeemed', redeemed_at = NOW()
         WHERE pix_request_id = $1 AND status = 'active'`, [id],
      );
      if (row.coupon_id) await client.query('UPDATE coupons SET used_count = used_count + 1 WHERE id = $1', [row.coupon_id]);
    }
    await client.query('COMMIT');
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

async function reconcileRequest(row: PendingRequest): Promise<void> {
  const txid = txidFor(row.id);
  let charge = await getEfiPixCharge(txid);
  if (charge && charge.txid !== txid) throw new Error('A Efí retornou uma cobrança diferente da solicitada.');
  if (charge?.status === 'ATIVA' && row.past_deadline) charge = await cancelEfiPixCharge(txid);
  if (charge?.status === 'CONCLUIDA') {
    const payment = charge.pix?.find((pix) => (!pix.txid || pix.txid === txid) && receivedCents(pix.valor) === row.amount_cents);
    if (!payment || !Number.isFinite(Date.parse(payment.horario))) {
      throw new Error('O valor ou a data do Pix recebido diverge da cobrança.');
    }
    await activateEfiSubscription(row.id, row.amount_cents, new Date(payment.horario));
    return;
  }
  if (charge?.status.startsWith('REMOVIDA_') || (!charge && row.past_deadline)) {
    await pool.query(
      `UPDATE pix_requests SET status = 'expired', reviewed_at = NOW(), reviewed_by = 'system'
       WHERE id = $1 AND efi_cycle IS NOT NULL AND status = 'pending'`, [row.id],
    );
  }
}

export async function reconcileEfiSubscriptionPix(userId?: string): Promise<void> {
  if (!process.env.EFI_PIX_ENVIRONMENT && !usesEfiForSubscriptionPix()) return;
  const result = await pool.query<PendingRequest>(
    `SELECT id, amount_cents, (COALESCE(expires_at, created_at + make_interval(secs => $2)) <= NOW()) AS past_deadline
     FROM pix_requests WHERE status = 'pending' AND efi_cycle IS NOT NULL
       AND ($1::uuid IS NULL OR user_id = $1)
     ORDER BY created_at`,
    [userId ?? null, expirationSeconds],
  );
  for (let start = 0; start < result.rows.length; start += 5) {
    await Promise.all(result.rows.slice(start, start + 5).map(async (row) => {
      try {
        await reconcileRequest(row);
      } catch (error) {
        console.warn(`[PIX Efí] Falha ao consultar ${row.id}; será tentado novamente.`, error);
      }
    }));
  }
}
