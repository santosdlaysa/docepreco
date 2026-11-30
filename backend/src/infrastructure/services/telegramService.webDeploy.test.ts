jest.mock('../database/connection', () => ({ pool: { query: jest.fn() } }));
const isEnabled = jest.fn();
const getTemplate = jest.fn();
jest.mock('../repositories/PostgresTelegramAlertRepository', () => ({
  PostgresTelegramAlertRepository: jest.fn().mockImplementation(() => ({ isEnabled, getTemplate })),
}));

describe('notifyWebDeploy', () => {
  const env = { ...process.env };
  let fetchMock: jest.Mock;
  let notifyWebDeploy: typeof import('./telegramService').notifyWebDeploy;
  const sentText = () => JSON.parse(fetchMock.mock.calls[0][1].body).text as string;

  beforeAll(() => {
    process.env.TELEGRAM_BOT_TOKEN = 'test-token';
    process.env.TELEGRAM_CHAT_ID = 'test-chat';
    delete process.env.WEB_PUBLIC_URL;
    notifyWebDeploy = (require('./telegramService') as typeof import('./telegramService')).notifyWebDeploy;
  });
  afterAll(() => { process.env = env; });
  beforeEach(() => {
    isEnabled.mockResolvedValue(true);
    getTemplate.mockResolvedValue(null);
    fetchMock = jest.fn().mockResolvedValue({ ok: true });
    global.fetch = fetchMock as any;
  });

  it('sucesso: site, commit curto e 1ª linha da mensagem, sem link do log', async () => {
    await notifyWebDeploy({ status: 'succeeded', commitSha: 'abcdef1234567', commitMessage: 'SEO: canônico\n\ncorpo', inspectorUrl: 'https://vercel.com/x' });
    const text = sentText();
    expect(text).toContain('✅ Deploy do web concluído');
    expect(text).toContain('🌐 https://www.doceprecoapp.com.br');
    expect(text).toContain('📝 abcdef1 — SEO: canônico');
    expect(text).not.toContain('corpo');
    expect(text).not.toContain('vercel.com/x');
  });

  it('erro: inclui o link do deploy na Vercel', async () => {
    await notifyWebDeploy({ status: 'error', commitSha: null, inspectorUrl: 'https://vercel.com/x' });
    expect(sentText()).toContain('❌ Deploy do web falhou');
    expect(sentText()).toContain('🔗 https://vercel.com/x');
  });

  it('usa o template configurado no painel', async () => {
    getTemplate.mockResolvedValue('{{status}} {{commit}} {{branch}}');
    await notifyWebDeploy({ status: 'canceled', commitSha: '1234567890', branch: 'main' });
    expect(sentText()).toBe('⚪ Deploy do web cancelado 1234567 main');
  });

  it('não envia quando o alerta está desligado no painel', async () => {
    isEnabled.mockResolvedValue(false);
    expect(await notifyWebDeploy({ status: 'succeeded' })).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
