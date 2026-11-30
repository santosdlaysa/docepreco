import crypto from 'crypto';
import express from 'express';
import request from 'supertest';
import routes from './vercelWebhookRoutes';
import { notifyWebDeploy } from '../../infrastructure/services/telegramService';

jest.mock('../../infrastructure/services/telegramService', () => ({ notifyWebDeploy: jest.fn() }));

const app = express();
app.use(express.raw({ type: 'application/json' }));
app.use(routes);

const secret = 'test-vercel-secret';
const sign = (body: string) => crypto.createHmac('sha1', secret).update(body).digest('hex');
let n = 0;
const event = (type: string, target: string | null = 'production', projectId = 'prj_web') =>
  JSON.stringify({
    id: `evt_${++n}`,
    type,
    payload: {
      target,
      project: { id: projectId },
      deployment: {
        id: `dpl_${n}`,
        meta: { githubCommitSha: 'abcdef1234567', githubCommitMessage: 'SEO: canônico\n\ndetalhes', githubCommitRef: 'main' },
      },
      links: { deployment: `https://vercel.com/x/web/dpl_${n}` },
    },
  });
const post = (raw: string, sig: string | null = sign(raw)) => {
  const r = request(app).post('/webhooks/vercel').set('Content-Type', 'application/json');
  return (sig ? r.set('x-vercel-signature', sig) : r).send(raw);
};

const prev = { ...process.env };
beforeEach(() => {
  jest.clearAllMocks();
  process.env.VERCEL_WEBHOOK_SECRET = secret;
  delete process.env.VERCEL_WEBHOOK_PROJECT_IDS;
  jest.mocked(notifyWebDeploy).mockResolvedValue(true);
});
afterAll(() => { process.env = prev; });

it('recusa evento sem assinatura ou com assinatura errada', async () => {
  const raw = event('deployment.succeeded');
  expect((await post(raw, null)).status).toBe(403);
  expect((await post(raw, sign(raw + 'x'))).status).toBe(403);
  expect(notifyWebDeploy).not.toHaveBeenCalled();
});

it('recusa tudo se VERCEL_WEBHOOK_SECRET não estiver configurado', async () => {
  delete process.env.VERCEL_WEBHOOK_SECRET;
  expect((await post(event('deployment.succeeded'))).status).toBe(403);
});

it('avisa deploy de produção concluído com commit e branch', async () => {
  const res = await post(event('deployment.succeeded'));
  expect(res.status).toBe(200);
  expect(notifyWebDeploy).toHaveBeenCalledWith(expect.objectContaining({
    status: 'succeeded', commitSha: 'abcdef1234567', branch: 'main', commitMessage: 'SEO: canônico\n\ndetalhes',
  }));
});

it('avisa erro e cancelamento', async () => {
  await post(event('deployment.error'));
  await post(event('deployment.canceled'));
  expect(jest.mocked(notifyWebDeploy).mock.calls.map(c => c[0].status)).toEqual(['error', 'canceled']);
});

it('ignora preview, eventos não finais e projetos fora do filtro', async () => {
  expect((await post(event('deployment.succeeded', 'preview'))).body).toEqual({ ignored: true });
  expect((await post(event('deployment.succeeded', null))).body).toEqual({ ignored: true });
  expect((await post(event('deployment.created'))).body).toEqual({ ignored: true });
  process.env.VERCEL_WEBHOOK_PROJECT_IDS = 'prj_outro';
  expect((await post(event('deployment.succeeded'))).body).toEqual({ ignored: true });
  expect(notifyWebDeploy).not.toHaveBeenCalled();
});

it('não duplica o aviso quando a Vercel reenvia o mesmo deploy', async () => {
  const raw = event('deployment.succeeded');
  await post(raw);
  const again = await post(raw);
  expect(again.body).toEqual({ duplicate: true });
  expect(notifyWebDeploy).toHaveBeenCalledTimes(1);
});

it('responde 200 mesmo se o Telegram falhar (evita reenvio em loop)', async () => {
  jest.mocked(notifyWebDeploy).mockRejectedValue(new Error('telegram fora'));
  const log = jest.spyOn(console, 'error').mockImplementation(() => {});
  try {
    expect((await post(event('deployment.succeeded'))).status).toBe(200);
  } finally { log.mockRestore(); }
});
