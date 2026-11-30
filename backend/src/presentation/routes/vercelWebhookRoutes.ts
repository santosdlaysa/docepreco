import crypto from 'crypto';
import { Request, Response, Router } from 'express';
import { safeEqual } from '../../config/secrets';
import { notifyWebDeploy, WebDeployInfo } from '../../infrastructure/services/telegramService';

/**
 * Webhook da Vercel → aviso no Telegram quando o deploy de PRODUÇÃO do web
 * termina (sucesso, erro ou cancelado). Previews são ignorados.
 *
 * Configuração (Vercel → Settings → Webhooks):
 *   URL:     https://<backend>/api/webhooks/vercel
 *   Eventos: deployment.succeeded, deployment.error, deployment.canceled
 *   Secret:  copiar para a env VERCEL_WEBHOOK_SECRET do backend
 * Opcional: VERCEL_WEBHOOK_PROJECT_IDS (ids separados por vírgula) para filtrar projetos.
 */
const router = Router();

const EVENT_STATUS: Record<string, WebDeployInfo['status']> = {
  'deployment.succeeded': 'succeeded',
  'deployment.ready': 'succeeded',
  'deployment.error': 'error',
  'deployment.canceled': 'canceled',
};

// A Vercel reenvia o evento se não receber 2xx a tempo; evita aviso duplicado.
const seen = new Map<string, number>();
const SEEN_TTL_MS = 60 * 60 * 1000;
function alreadySeen(key: string): boolean {
  const now = Date.now();
  for (const [k, t] of seen) if (now - t > SEEN_TTL_MS) seen.delete(k);
  if (seen.has(key)) return true;
  seen.set(key, now);
  return false;
}

export function verifyVercelSignature(body: Buffer, signature: string | undefined, secret: string | undefined): boolean {
  if (!secret || !signature) return false;
  const expected = crypto.createHmac('sha1', secret).update(body).digest('hex');
  return safeEqual(signature, expected);
}

router.post('/webhooks/vercel', async (req: Request, res: Response) => {
  const body = req.body;
  if (!Buffer.isBuffer(body) || !verifyVercelSignature(body, req.header('x-vercel-signature'), process.env.VERCEL_WEBHOOK_SECRET)) {
    return void res.sendStatus(403);
  }

  let event: any;
  try { event = JSON.parse(body.toString('utf8')); }
  catch { return void res.sendStatus(400); }

  const status = EVENT_STATUS[event?.type];
  const payload = event?.payload ?? {};
  const deployment = payload.deployment ?? {};
  const target = payload.target ?? deployment.target;
  const projectId: string | undefined = payload.project?.id ?? deployment.projectId;
  const allowedProjects = (process.env.VERCEL_WEBHOOK_PROJECT_IDS ?? '').split(',').map(s => s.trim()).filter(Boolean);

  if (!status || target !== 'production' || (allowedProjects.length && (!projectId || !allowedProjects.includes(projectId)))) {
    return void res.status(200).json({ ignored: true });
  }
  // succeeded e ready chegam juntos para o mesmo deploy: dedup pelo status, não pelo tipo.
  if (alreadySeen(`${deployment.id ?? event.id}:${status}`)) return void res.status(200).json({ duplicate: true });

  const meta = deployment.meta ?? {};
  try {
    await notifyWebDeploy({
      status,
      commitSha: meta.githubCommitSha ?? meta.gitlabCommitSha ?? null,
      commitMessage: meta.githubCommitMessage ?? meta.gitlabCommitMessage ?? null,
      branch: meta.githubCommitRef ?? meta.gitlabCommitRef ?? null,
      inspectorUrl: payload.links?.deployment ?? deployment.inspectorUrl ?? null,
    });
  } catch {
    console.error('[Vercel webhook] Falha ao avisar no Telegram.');
  }
  res.sendStatus(200);
});

export default router;
