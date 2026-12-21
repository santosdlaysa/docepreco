import QRCode from 'qrcode';
import { pool } from '../database/connection';
import { cancelEfiPixCharge, createEfiPixCharge, getEfiPixCharge } from './efiPixService';

export const AD_BANNER_PIX_EXPIRATION_SECONDS = 30 * 60;

export async function issueEfiAdBannerPix(id: string, amountCents: number) {
  const txid = id.replace(/-/g, '');
  const charge = await getEfiPixCharge(txid) ?? await createEfiPixCharge(
    txid, amountCents, AD_BANNER_PIX_EXPIRATION_SECONDS, 'Anúncio DocePreço',
  );
  if (charge.txid !== txid || charge.status !== 'ATIVA' || !charge.pixCopiaECola) {
    throw new Error('A cobrança da Efí não está disponível.');
  }
  const expiresAt = new Date(Date.parse(charge.calendario.criacao) + charge.calendario.expiracao * 1000);
  if (!(expiresAt.getTime() > Date.now())) throw new Error('O Pix da Efí expirou.');
  const qr = await QRCode.toBuffer(charge.pixCopiaECola, { width: 280, margin: 2 });
  const result = await pool.query(
    `UPDATE pix_requests SET mp_qr_code = $2, mp_qr_code_base64 = $3, expires_at = $4
     WHERE id = $1 AND efi_txid = $5 AND product_type = 'ad_banner' AND status = 'pending' RETURNING id`,
    [id, charge.pixCopiaECola, qr.toString('base64'), expiresAt, txid],
  );
  if (!result.rows[0]) throw new Error('A cobrança já foi processada.');
  return { copyPaste: charge.pixCopiaECola, qrBase64: qr.toString('base64'), expiresAt: expiresAt.toISOString() };
}

type PendingAd = { id: string; efi_txid: string; amount_cents: number; past_deadline: boolean };

async function reconcileAd(row: PendingAd): Promise<void> {
  let charge = await getEfiPixCharge(row.efi_txid);
  if (charge && charge.txid !== row.efi_txid) throw new Error('Txid divergente.');
  if (charge?.status === 'ATIVA' && row.past_deadline) charge = await cancelEfiPixCharge(row.efi_txid);
  if (charge?.status === 'CONCLUIDA') {
    const payment = charge.pix?.find(p => (!p.txid || p.txid === row.efi_txid) &&
      /^\d+\.\d{2}$/.test(p.valor) && Number(p.valor.replace('.', '')) === row.amount_cents &&
      Number.isFinite(Date.parse(p.horario)));
    if (!payment) throw new Error('Pagamento da Efí divergente.');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      const approved = await client.query<{ ref_id: string }>(
        `UPDATE pix_requests SET status = 'approved', reviewed_at = NOW(), reviewed_by = 'efi'
         WHERE id = $1 AND efi_txid = $2 AND product_type = 'ad_banner' AND status = 'pending'
           AND amount_cents = $3 RETURNING ref_id`, [row.id, row.efi_txid, row.amount_cents],
      );
      if (approved.rows[0]) {
        const banner = await client.query(
          `UPDATE banners SET is_active = TRUE,
             paid_until = GREATEST(COALESCE(paid_until, NOW()), NOW()) + duration_days * INTERVAL '1 day',
             updated_at = NOW() WHERE id = $1`, [approved.rows[0].ref_id],
        );
        if (!banner.rowCount) throw new Error('Banner do anúncio não encontrado.');
      }
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      throw error;
    } finally {
      client.release();
    }
  } else if (charge?.status.startsWith('REMOVIDA_') || (!charge && row.past_deadline)) {
    await pool.query(
      `UPDATE pix_requests SET status = 'expired', reviewed_at = NOW(), reviewed_by = 'system'
       WHERE id = $1 AND efi_txid = $2 AND status = 'pending'`, [row.id, row.efi_txid],
    );
  }
}

export async function reconcileEfiAdBannerPix(id?: string): Promise<void> {
  if (!process.env.EFI_PIX_ENVIRONMENT) return;
  const result = await pool.query<PendingAd>(
    `SELECT id, efi_txid, amount_cents, (expires_at <= NOW()) AS past_deadline FROM pix_requests
     WHERE product_type = 'ad_banner' AND efi_txid IS NOT NULL AND status = 'pending'
       AND ($1::uuid IS NULL OR id = $1) ORDER BY created_at LIMIT 100`, [id ?? null],
  );
  for (let start = 0; start < result.rows.length; start += 5) {
    await Promise.all(result.rows.slice(start, start + 5).map(async row => {
      try { await reconcileAd(row); }
      catch (error) { console.warn(`[Pix Efí anúncio] Falha na conciliação ${row.id}.`, error); }
    }));
  }
}
