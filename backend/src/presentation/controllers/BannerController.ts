import { Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { PostgresBannerRepository } from '../../infrastructure/repositories/PostgresBannerRepository';
import { PostgresUserRepository } from '../../infrastructure/repositories/PostgresUserRepository';
import { pool } from '../../infrastructure/database/connection';
import { AuthRequest } from '../middleware/authMiddleware';
import { getAdBannerConfig } from './adBannerDefaults';
import { AD_BANNER_PIX_EXPIRATION_SECONDS, issueEfiAdBannerPix, reconcileEfiAdBannerPix } from '../../infrastructure/services/efiAdBannerPix';
import { notifyPixRequest } from '../../infrastructure/services/telegramService';

const repo = new PostgresBannerRepository();

/** Arte de banner aceita: data URI de imagem (até ~2,5 MB) ou URL https. */
function isValidBannerImage(v: unknown): v is string {
  if (typeof v !== 'string') return false;
  if (/^https:\/\//i.test(v)) return v.length <= 2048;
  return /^data:image\/(png|jpe?g|webp);base64,/i.test(v) && v.length <= 3_500_000;
}

/** Destino do toque: link https ou tela do app (app://Tela). Vazio = Loja Online. */
function normalizePlanAction(v: unknown): string | null {
  const url = typeof v === 'string' ? v.trim() : '';
  if (!url) return 'app://Store';
  return /^(https:\/\/|app:\/\/)/i.test(url) ? url.slice(0, 2048) : null;
}
const userRepo = new PostgresUserRepository();

const PLAN_AUDIENCES = ['all', 'free', 'non_master', 'master'];
const PLAN_THEMES = ['teal', 'pink', 'purple', 'violet'];
const isValidPriority = (v: unknown) => v === undefined || (Number.isInteger(v) && (v as number) >= -1000 && (v as number) <= 1000);

export class BannerController {
  async getAll(req: Request, res: Response): Promise<void> {
    try {
      // ?placement=notification evita baixar as artes base64 do carrossel (app admin).
      const placement = req.query.placement;
      const banners = await repo.findAll(
        placement === 'notification' || placement === 'carousel' || placement === 'plan' ? placement : undefined,
      );
      res.json({ success: true, data: banners });
    } catch {
      res.status(500).json({ success: false, error: 'Erro ao buscar banners' });
    }
  }

  async getActive(_req: Request, res: Response): Promise<void> {
    try {
      const banners = await repo.findActive();
      res.json({ success: true, data: banners });
    } catch {
      res.status(500).json({ success: false, error: 'Erro ao buscar banners ativos' });
    }
  }

  /** Público (mobile): banners patrocinados ativos e pagos, para o carrossel da Home. */
  async getCarousel(_req: Request, res: Response): Promise<void> {
    try {
      const banners = await repo.findActiveCarousel();
      res.json({ success: true, data: banners });
    } catch {
      res.status(500).json({ success: false, error: 'Erro ao buscar banners do carrossel' });
    }
  }

  /** Público (mobile): banners institucionais do carrossel (por público-alvo). */
  async getPlan(req: Request, res: Response): Promise<void> {
    try {
      const banners = await repo.findActivePlan();
      // Apps antigos (sem ?v=2) têm os banners de plano fixos no código e não
      // entendem o público 'free' (mostrariam a todos) → não recebem esses.
      const modern = req.query.v === '2';
      res.json({ success: true, data: modern ? banners : banners.filter(b => b.audience !== 'free') });
    } catch {
      res.status(500).json({ success: false, error: 'Erro ao buscar banners do carrossel' });
    }
  }

  /**
   * Confeitaria compra um espaço no carrossel (mobile, autenticado).
   * Cria o banner inativo e a cobrança Pix da Efí, válida por 30 minutos.
   * POST /banners/purchase
   * Body: { imageBase64, periodDays, actionUrl?, title?, message? }
   */
  async purchase(req: AuthRequest, res: Response): Promise<void> {
    const userId = req.userId;
    if (!userId) {
      res.status(401).json({ success: false, error: 'Unauthorized' });
      return;
    }

    const { imageBase64, periodDays, actionUrl, title, message } = req.body as {
      imageBase64?: string;
      periodDays?: number;
      actionUrl?: string;
      title?: string;
      message?: string;
    };

    if (!imageBase64 || !periodDays) {
      res.status(400).json({ success: false, error: 'imageBase64 e periodDays são obrigatórios' });
      return;
    }

    try {
      const config = await getAdBannerConfig();
      if (!config.enabled) {
        res.status(403).json({ success: false, error: 'Anúncios indisponíveis no momento' });
        return;
      }
      const period = config.periods.find(p => p.days === Number(periodDays));
      if (!period) {
        res.status(400).json({ success: false, error: 'Período inválido' });
        return;
      }

      const user = await userRepo.findById(userId);

      const banner = await repo.createSponsored({
        title: (title?.trim() || user?.companyName || 'Confeitaria').slice(0, 255),
        message: (message?.trim() || '').slice(0, 2000),
        actionUrl: actionUrl?.trim() || null,
        imageUrl: imageBase64,
        companyId: userId,
        durationDays: period.days,
      });

      const pixRequestId = randomUUID();
      await pool.query(
        `INSERT INTO pix_requests (id, user_id, plan_label, plan_tier, amount_cents, product_type, ref_id, efi_txid, expires_at)
         VALUES ($1, $2, $3, 'premium', $4, 'ad_banner', $5, $6, NOW() + $7 * INTERVAL '1 second')`,
        [pixRequestId, userId, `Anúncio ${period.days} dias`, period.amountCents, banner.id,
          pixRequestId.replace(/-/g, ''), AD_BANNER_PIX_EXPIRATION_SECONDS],
      );
      let pix: Awaited<ReturnType<typeof issueEfiAdBannerPix>>;
      try {
        pix = await issueEfiAdBannerPix(pixRequestId, period.amountCents);
      } catch (error) {
        console.error('[Banner] Erro ao gerar Pix na Efí:', error);
        res.status(503).json({ success: false, error: 'Não foi possível gerar o Pix agora. Tente novamente.' });
        return;
      }

      notifyPixRequest(
        user?.companyName ?? 'Confeitaria',
        user?.email ?? '',
        `Anúncio ${period.days} dias`,
        period.amountCents
      );

      res.status(201).json({
        success: true,
        data: {
          pixRequestId,
          bannerId: banner.id,
          amountCents: period.amountCents,
          priceLabel: period.priceLabel,
          mp_qr_code: pix.copyPaste,
          mp_qr_code_base64: pix.qrBase64,
          expiresAt: pix.expiresAt,
        },
      });
    } catch (error) {
      console.error('[Banner] Purchase error:', error);
      res.status(500).json({ success: false, error: 'Erro ao criar anúncio' });
    }
  }

  /** Status de uma compra de anúncio (mobile). GET /banners/purchase/:id/status */
  async getPurchaseStatus(req: AuthRequest, res: Response): Promise<void> {
    const userId = req.userId;
    const { id } = req.params;
    if (!userId) {
      res.status(401).json({ success: false, error: 'Unauthorized' });
      return;
    }
    try {
      const result = await pool.query(
        `SELECT status, efi_txid FROM pix_requests WHERE id = $1 AND user_id = $2 AND product_type = 'ad_banner' LIMIT 1`,
        [id, userId]
      );
      if (result.rows.length === 0) {
        res.status(404).json({ success: false, error: 'Pedido não encontrado' });
        return;
      }
      if (result.rows[0].efi_txid && result.rows[0].status === 'pending') {
        await reconcileEfiAdBannerPix(id);
        const refreshed = await pool.query('SELECT status FROM pix_requests WHERE id = $1 AND user_id = $2', [id, userId]);
        res.json({ success: true, data: { status: refreshed.rows[0]?.status } });
        return;
      }
      res.json({ success: true, data: { status: result.rows[0].status } });
    } catch {
      res.status(500).json({ success: false, error: 'Erro ao consultar status' });
    }
  }

  async create(req: Request, res: Response): Promise<void> {
    try {
      const { title, message, type, actionUrl, startsAt, endsAt, placement, audience, targetPlans, eyebrow, ctaLabel, imageUrl, isActive, theme, priority } = req.body;
      const isPlan = placement === 'plan';
      // Banner do carrossel com imagem dispensa a descrição (a arte já fala por si).
      const hasImage = isPlan && imageUrl != null && imageUrl !== '';
      if (!title || (!message && !hasImage)) {
        res.status(400).json({ success: false, error: 'title e message são obrigatórios' });
        return;
      }
      if (hasImage && !isValidBannerImage(imageUrl)) {
        res.status(400).json({ success: false, error: 'Imagem inválida (use JPG/PNG/WebP até ~2,5 MB)' });
        return;
      }
      const planAction = isPlan ? normalizePlanAction(actionUrl) : null;
      if (isPlan && !planAction) {
        res.status(400).json({ success: false, error: 'Link inválido (use https://...)' });
        return;
      }
      // Banners de plano são sempre 'promo' e levam à Loja Online (ação fixa).
      const finalType = type || (isPlan ? 'promo' : undefined);
      if (!finalType || !['info', 'warning', 'promo', 'update'].includes(finalType)) {
        res.status(400).json({ success: false, error: 'type inválido' });
        return;
      }
      if (isPlan && audience && !PLAN_AUDIENCES.includes(audience)) {
        res.status(400).json({ success: false, error: 'audience inválido' });
        return;
      }
      if ((theme !== undefined && !PLAN_THEMES.includes(theme)) || !isValidPriority(priority)) {
        res.status(400).json({ success: false, error: 'theme/priority inválido' });
        return;
      }
      if (!isPlan && targetPlans !== undefined && (!Array.isArray(targetPlans) || targetPlans.length === 0 || targetPlans.some((p: unknown) => !['all', 'free', 'premium', 'master'].includes(String(p))))) {
        res.status(400).json({ success: false, error: 'targetPlans inválido' });
        return;
      }
      const banner = await repo.create({
        title,
        message: message ?? '',
        type: finalType,
        actionUrl: isPlan ? planAction! : actionUrl,
        startsAt,
        endsAt,
        placement: isPlan ? 'plan' : undefined,
        audience: isPlan ? (audience ?? 'all') : undefined,
        targetPlans: !isPlan ? targetPlans : undefined,
        eyebrow: isPlan ? (eyebrow ?? null) : undefined,
        ctaLabel: isPlan ? (ctaLabel ?? null) : undefined,
        imageUrl: hasImage ? imageUrl : null,
        isActive: typeof isActive === 'boolean' ? isActive : undefined,
        theme: isPlan ? theme : undefined,
        priority: isPlan ? priority : undefined,
      });
      res.status(201).json({ success: true, data: banner });
    } catch {
      res.status(500).json({ success: false, error: 'Erro ao criar banner' });
    }
  }

  async update(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const { title, message, type, startsAt, endsAt, isActive, audience, targetPlans, eyebrow, ctaLabel, theme, priority } = req.body;
      let { actionUrl, imageUrl } = req.body;
      if (imageUrl === '') imageUrl = null;
      if (imageUrl != null && !isValidBannerImage(imageUrl)) {
        res.status(400).json({ success: false, error: 'Imagem inválida (use JPG/PNG/WebP até ~2,5 MB)' });
        return;
      }
      const existing = await repo.findById(id);
      if (!existing) {
        res.status(404).json({ success: false, error: 'Banner não encontrado' });
        return;
      }
      if (existing.placement === 'plan' && actionUrl !== undefined) {
        actionUrl = normalizePlanAction(actionUrl);
        if (!actionUrl) {
          res.status(400).json({ success: false, error: 'Link inválido (use https://...)' });
          return;
        }
      }
      if (audience && !PLAN_AUDIENCES.includes(audience)) {
        res.status(400).json({ success: false, error: 'audience inválido' });
        return;
      }
      if ((theme !== undefined && !PLAN_THEMES.includes(theme)) || !isValidPriority(priority)) {
        res.status(400).json({ success: false, error: 'theme/priority inválido' });
        return;
      }
      if (targetPlans !== undefined && (!Array.isArray(targetPlans) || targetPlans.length === 0 || targetPlans.some((p: unknown) => !['all', 'free', 'premium', 'master'].includes(String(p))))) {
        res.status(400).json({ success: false, error: 'targetPlans inválido' });
        return;
      }
      const banner = await repo.update(id, { title, message, type, actionUrl, startsAt, endsAt, isActive, audience, targetPlans, eyebrow, ctaLabel, imageUrl, theme, priority });
      if (!banner) {
        res.status(404).json({ success: false, error: 'Banner não encontrado' });
        return;
      }
      res.json({ success: true, data: banner });
    } catch {
      res.status(500).json({ success: false, error: 'Erro ao atualizar banner' });
    }
  }

  async delete(req: Request, res: Response): Promise<void> {
    try {
      const { id } = req.params;
      const deleted = await repo.delete(id);
      if (!deleted) {
        res.status(404).json({ success: false, error: 'Banner não encontrado' });
        return;
      }
      res.json({ success: true });
    } catch {
      res.status(500).json({ success: false, error: 'Erro ao excluir banner' });
    }
  }
}
