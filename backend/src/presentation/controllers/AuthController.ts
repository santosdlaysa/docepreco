import { Request, Response } from 'express';
import jwt from 'jsonwebtoken';
import { User, LGPD_VERSION } from '../../domain/entities/User';
import { PostgresUserRepository } from '../../infrastructure/repositories/PostgresUserRepository';
import { PostgresSuggestionRepository } from '../../infrastructure/repositories/PostgresSuggestionRepository';
import { PostgresReferralRepository } from '../../infrastructure/repositories/PostgresReferralRepository';
import { PostgresSupportRepository } from '../../infrastructure/repositories/PostgresSupportRepository';
import { PostgresSocialIdentityRepository, SocialIdentityConflictError } from '../../infrastructure/repositories/PostgresSocialIdentityRepository';
import { SocialAuthError, SocialProvider, verifySocialToken } from '../../infrastructure/services/socialTokenVerifier';
import { sendPasswordResetCode } from '../../infrastructure/services/emailService';
import { notifyNewUser, notifyUserMilestone, notifyAccountLockout } from '../../infrastructure/services/telegramService';
import { recordLoginFailure, resetLoginFailures, LOCK_MINUTES } from '../middleware/loginLockout';
import { normalizeReferralCode } from '../../domain/services/referral';
import { isValidEmail } from '../../domain/services/email';
import { getJwtSecret } from '../../config/secrets';

const userRepo = new PostgresUserRepository();
const suggestionRepo = new PostgresSuggestionRepository();
const referralRepo = new PostgresReferralRepository();
const supportRepo = new PostgresSupportRepository();
const socialIdentityRepo = new PostgresSocialIdentityRepository();

// Mensagem de boas-vindas enviada no chat de suporte para todo usuário novo.
// O marcador [[assinar]] vira o botão "Assinar agora" no chat da confeiteira.
const WELCOME_MESSAGE = `🍰 Assine o Doce Preço! 💜

Tenha tudo o que precisa para calcular seus custos, precificar seus doces, controlar suas vendas e organizar melhor sua confeitaria. ✨

💜 Plano Premium – R$ 19,99/mês
Ideal para quem quer organizar o negócio, controlar custos e precificar seus produtos com mais segurança.

🚀 Plano Master – R$ 39,99/mês
Para quem quer mais recursos e uma gestão completa, incluindo o Catálogo da Loja para divulgar seus produtos e facilitar seus pedidos. 🛍️📲

✨ Escolha o plano que mais combina com sua confeitaria e deixe o Doce Preço facilitar a parte mais difícil da gestão!

👉 Assine agora e comece a cuidar do seu negócio de forma mais simples e profissional. 💜

[[assinar]]`;

// Email descartável do "Ocultar meu email" da Apple: não casa com nenhuma conta
// existente, então o app pergunta se a pessoa já tem conta antes de criar outra.
const APPLE_RELAY_DOMAIN = '@privaterelay.appleid.com';
const PENDING_SOCIAL_PURPOSE = 'social-pending';

interface PendingSocialSignup {
  purpose: typeof PENDING_SOCIAL_PURPOSE;
  provider: SocialProvider;
  subject: string;
  email: string;
  displayName: string | null;
  platform: 'ios' | 'android' | 'web' | null;
}

function validateSignupPhone(value: unknown): { digits: string } | { error: string } {
  if (value == null || (typeof value === 'string' && !value.trim())) {
    return { error: 'Telefone é obrigatório' };
  }
  if (typeof value !== 'string' || !/^\+?[\d\s().-]+$/.test(value.trim())) {
    return { error: 'Número de celular inválido' };
  }
  const digits = value.replace(/\D/g, '');
  if (digits.length < 10 || digits.length > 15) {
    return { error: 'Número de celular inválido' };
  }
  return { digits };
}

const TYPO_MAP: Record<string, string> = {
  'gamil.com': 'gmail.com', 'gmal.com': 'gmail.com', 'gmial.com': 'gmail.com',
  'gmai.com': 'gmail.com', 'gmail.co': 'gmail.com', 'gnail.com': 'gmail.com',
  'gmail.com.br': 'gmail.com', 'gmaill.com': 'gmail.com', 'gmeil.com': 'gmail.com',
  'hotmal.com': 'hotmail.com', 'hotmial.com': 'hotmail.com', 'hotmai.com': 'hotmail.com',
  'hotmaill.com': 'hotmail.com', 'hotmail.co': 'hotmail.com', 'hotamil.com': 'hotmail.com',
  'hormail.com': 'hotmail.com', 'hitmail.com': 'hotmail.com',
  'outloo.com': 'outlook.com', 'outlok.com': 'outlook.com', 'outllook.com': 'outlook.com',
  'outlook.co': 'outlook.com', 'outlool.com': 'outlook.com',
  'yaho.com': 'yahoo.com', 'yahooo.com': 'yahoo.com', 'yahoo.co': 'yahoo.com',
  'iclou.com': 'icloud.com', 'icloud.co': 'icloud.com', 'icoud.com': 'icloud.com',
  'iclould.com': 'icloud.com', 'iclooud.com': 'icloud.com',
};

export class AuthController {
  async socialNonce(_req: Request, res: Response): Promise<void> {
    try {
      const nonce = await socialIdentityRepo.createAppleNonce();
      res.json({ success: true, data: { nonce } });
    } catch (error) {
      res.locals.errorMessage = error instanceof Error ? error.message : String(error);
      res.status(500).json({ success: false, error: 'Não foi possível iniciar o login Apple' });
    }
  }

  async register(req: Request, res: Response): Promise<void> {
    try {
      const { companyName, email, password, phone, referralCode, platform, instagramHandle } = req.body;
      if (!companyName || !email || !password) {
        res.status(400).json({ success: false, error: 'Nome da empresa, email e senha são obrigatórios' });
        return;
      }
      const signupPhone = validateSignupPhone(phone);
      if ('error' in signupPhone) {
        res.status(400).json({ success: false, error: signupPhone.error });
        return;
      }
      if (platform && !['ios', 'android', 'web'].includes(platform)) {
        res.status(400).json({ success: false, error: 'Plataforma inválida (ios, android ou web)' });
        return;
      }
      if (!isValidEmail(email)) {
        res.status(400).json({ success: false, error: 'Email inválido' });
        return;
      }
      const domain = email.split('@')[1]?.toLowerCase();
      const suggestion = TYPO_MAP[domain];
      if (suggestion) {
        const corrected = email.split('@')[0] + '@' + suggestion;
        res.status(400).json({ success: false, error: `Você quis dizer ${corrected}?`, code: 'EMAIL_TYPO', suggestion: corrected });
        return;
      }
      if (password.length < 6) {
        res.status(400).json({ success: false, error: 'Senha deve ter pelo menos 6 caracteres' });
        return;
      }
      if (instagramHandle != null && typeof instagramHandle !== 'string') {
        res.status(400).json({ success: false, error: 'Instagram inválido' });
        return;
      }
      const handle = instagramHandle?.trim().replace(/^@/, '') || null;
      if (handle && !/^[a-zA-Z0-9._]{1,30}$/.test(handle)) {
        res.status(400).json({ success: false, error: 'Instagram inválido (até 30 caracteres: letras, números, . e _)' });
        return;
      }
      const existing = await userRepo.findByEmail(email);
      if (existing) {
        res.status(409).json({ success: false, error: 'Email já cadastrado' });
        return;
      }
      const user = await userRepo.create({
        companyName, email, password, phone: signupPhone.digits, platform, instagramHandle: handle,
      });
      // Mensagem de boas-vindas no chat de suporte (best-effort; nunca quebra o cadastro).
      supportRepo.create({ userId: user.id, senderType: 'admin', message: WELCOME_MESSAGE })
        .catch(e => console.error('[Support] Falha ao enviar mensagem de boas-vindas:', e));
      // Programa de indicação: registra a indicação como pendente (best-effort,
      // nunca quebra o cadastro). Vira válida quando o indicado cria a 1ª receita.
      if (referralCode) {
        try {
          const code = normalizeReferralCode(referralCode);
          if (code) {
            const referrerId = await referralRepo.findReferrerIdByCode(code);
            if (referrerId && referrerId !== user.id) {
              await referralRepo.createPendingReferral(referrerId, user.id, code);
            }
          }
        } catch (e) {
          console.error('[Referral] Falha ao registrar indicação no cadastro:', e);
        }
      }
      notifyNewUser(companyName, email, platform);
      userRepo.countAll().then(({ total }) => notifyUserMilestone(total)).catch(() => {});
      const token = jwt.sign({ userId: user.id }, getJwtSecret(), { algorithm: 'HS256', expiresIn: '30d' });
      res.status(201).json({ success: true, data: { user, token } });
    } catch (error) {
      res.locals.errorMessage = error instanceof Error ? error.message : String(error);
      res.status(500).json({ success: false, error: 'Erro interno' });
    }
  }

  async login(req: Request, res: Response): Promise<void> {
    try {
      const { email, password } = req.body;
      console.log(`[Auth] Login attempt: ${email ?? '(empty)'}`);
      if (!email || !password) {
        res.status(400).json({ success: false, error: 'Email e senha são obrigatórios' });
        return;
      }
      // Checagem propositalmente permissiva (não usa isValidEmail): contas antigas
      // foram criadas com domínios inválidos como `fulano@.gmail.com` e precisam
      // continuar entrando para conseguir suporte.
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        console.log(`[Auth] Login failed: invalid email format — ${email}`);
        res.status(400).json({ success: false, error: 'Email inválido' });
        return;
      }
      // IP real do cliente (Render está atrás de proxy — mesma extração do log
      // de requisições em server.ts), usado no alerta de bloqueio de conta.
      const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ?? req.socket.remoteAddress ?? null;
      const user = await userRepo.findByEmail(email);
      if (!user) {
        console.log(`[Auth] Login failed: email not found — ${email}`);
        this.onLoginFailure(email, ip);
        res.status(401).json({ success: false, error: 'Email ou senha incorretos' });
        return;
      }
      const valid = await userRepo.verifyPassword(password, user.passwordHash);
      if (!valid) {
        console.log(`[Auth] Login failed: wrong password — ${email}`);
        this.onLoginFailure(email, ip);
        res.status(401).json({ success: false, error: 'Email ou senha incorretos' });
        return;
      }
      if (user.isActive === false) {
        console.log(`[Auth] Login blocked: user deactivated — ${email}`);
        res.status(403).json({ success: false, error: 'Sua conta foi desativada. Entre em contato com o suporte.' });
        return;
      }
      resetLoginFailures(email);
      console.log(`[Auth] Login success: ${email} (${user.companyName})`);
      const token = jwt.sign({ userId: user.id }, getJwtSecret(), { algorithm: 'HS256', expiresIn: '30d' });
      const { passwordHash, ...safeUser } = user;
      res.json({ success: true, data: { user: safeUser, token } });
    } catch (error) {
      res.locals.errorMessage = error instanceof Error ? error.message : String(error);
      res.status(500).json({ success: false, error: 'Erro interno' });
    }
  }

  /**
   * Login aditivo por Google/Apple. O token do provedor só comprova a identidade;
   * depois da validação emitimos o mesmo JWT usado pelo login tradicional.
   */
  async socialLogin(req: Request, res: Response): Promise<void> {
    try {
      const { provider, idToken, nonce, displayName, platform, allowLinking, supportsSignupPhone } = req.body;
      if (provider !== 'google' && provider !== 'apple') {
        res.status(400).json({ success: false, error: 'Provedor deve ser google ou apple' });
        return;
      }
      if (typeof idToken !== 'string' || idToken.length < 20 || idToken.length > 20_000) {
        res.status(400).json({ success: false, error: 'Token de identidade não informado' });
        return;
      }
      if (platform && !['ios', 'android', 'web'].includes(platform)) {
        res.status(400).json({ success: false, error: 'Plataforma inválida' });
        return;
      }

      const identity = await verifySocialToken(
        provider,
        idToken,
        typeof nonce === 'string' ? nonce : undefined,
      );
      if (provider === 'apple' && !(await socialIdentityRepo.consumeAppleNonce(nonce))) {
        res.status(401).json({ success: false, error: 'Tentativa de login Apple inválida ou expirada' });
        return;
      }
      const providerName = identity.displayName
        || (typeof displayName === 'string' ? displayName.trim().slice(0, 255) : null);
      const input = { ...identity, displayName: providerName, platform: platform || null };

      const found = await socialIdentityRepo.findOrCreateUser(input);
      if (found.userId) {
        await this.respondSocialSession(res, found.userId, false, platform);
        return;
      }

      if (!identity.email) throw new Error('EMAIL_REQUIRED_FOR_SOCIAL_SIGNUP');
      const canLinkExisting = allowLinking === true && provider === 'apple'
        && identity.email.endsWith(APPLE_RELAY_DOMAIN);
      if (supportsSignupPhone !== true && !canLinkExisting) {
        res.status(400).json({
          success: false,
          error: 'Atualize o aplicativo para informar seu telefone e concluir o cadastro.',
        });
        return;
      }

      const pending: PendingSocialSignup = {
        purpose: PENDING_SOCIAL_PURPOSE,
        provider: identity.provider,
        subject: identity.subject,
        email: identity.email,
        displayName: providerName,
        platform: input.platform,
      };
      const pendingToken = jwt.sign(pending, getJwtSecret(), { algorithm: 'HS256', expiresIn: '15m' });
      res.json({ success: true, data: { linkRequired: true, pendingToken, canLinkExisting } });
    } catch (error) {
      if (error instanceof SocialAuthError) {
        const status = error.kind === 'configuration' ? 503 : 401;
        res.status(status).json({ success: false, error: error.message });
        return;
      }
      if (error instanceof Error && error.message === 'EMAIL_REQUIRED_FOR_SOCIAL_SIGNUP') {
        res.status(400).json({
          success: false,
          error: 'A Apple não forneceu o email. Remova o acesso ao Doce Preço nos ajustes da Apple e tente novamente.',
        });
        return;
      }
      res.locals.errorMessage = error instanceof Error ? error.message : String(error);
      res.status(500).json({ success: false, error: 'Erro interno' });
    }
  }

  /**
   * Cria a conta social com telefone. Com email oculto da Apple, também permite
   * vincular a identidade a uma conta existente após confirmar email e senha.
   */
  async completeSocialSignup(req: Request, res: Response): Promise<void> {
    try {
      const { pendingToken, email, password, phone } = req.body;
      let pending: PendingSocialSignup;
      try {
        pending = jwt.verify(String(pendingToken ?? ''), getJwtSecret(), { algorithms: ['HS256'] }) as PendingSocialSignup;
      } catch {
        res.status(401).json({ success: false, error: 'O tempo para concluir o login expirou. Entre novamente.' });
        return;
      }
      if (pending.purpose !== PENDING_SOCIAL_PURPOSE || !pending.subject) {
        res.status(401).json({ success: false, error: 'Cadastro inválido' });
        return;
      }

      if (email === undefined && password === undefined) {
        const signupPhone = validateSignupPhone(phone);
        if ('error' in signupPhone) {
          res.status(400).json({ success: false, error: signupPhone.error });
          return;
        }
        const { userId, isNew } = await socialIdentityRepo.findOrCreateUser({
          provider: pending.provider,
          subject: pending.subject,
          email: pending.email,
          displayName: pending.displayName,
          platform: pending.platform,
          phone: signupPhone.digits,
        });
        await this.respondSocialSession(res, userId, isNew, pending.platform ?? undefined);
        return;
      }

      if (pending.provider !== 'apple' || !pending.email?.endsWith(APPLE_RELAY_DOMAIN)) {
        res.status(400).json({ success: false, error: 'Informe seu telefone para concluir o cadastro.' });
        return;
      }
      if (typeof email !== 'string' || typeof password !== 'string' || !email.trim() || !password) {
        res.status(400).json({ success: false, error: 'Email e senha são obrigatórios' });
        return;
      }
      const ip = (req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() ?? req.socket.remoteAddress ?? null;
      const user = await userRepo.findByEmail(email.trim());
      if (!user || !(await userRepo.verifyPassword(password, user.passwordHash))) {
        this.onLoginFailure(email.trim(), ip);
        res.status(401).json({ success: false, error: 'Email ou senha incorretos' });
        return;
      }
      resetLoginFailures(email.trim());
      try {
        await socialIdentityRepo.linkIdentityToUser(user.id, pending.provider, pending.subject, pending.email);
      } catch (error) {
        if (error instanceof SocialIdentityConflictError) {
          res.status(409).json({
            success: false,
            error: error.reason === 'user_has_other_identity'
              ? 'Essa conta já está vinculada a outro Apple ID. Entre com email e senha.'
              : 'Este Apple ID já está vinculado a outra conta do Doce Preço.',
          });
          return;
        }
        throw error;
      }
      console.log(`[Auth] Apple vinculada a conta existente: ${user.email}`);
      await this.respondSocialSession(res, user.id, false, pending.platform ?? undefined);
    } catch (error) {
      res.locals.errorMessage = error instanceof Error ? error.message : String(error);
      res.status(500).json({ success: false, error: 'Erro interno' });
    }
  }

  /** Emite a sessão (mesmo JWT do login tradicional) após um login social. */
  private async respondSocialSession(res: Response, userId: string, isNew: boolean, platform?: string): Promise<void> {
    const user = await userRepo.findById(userId);
    if (!user) {
      res.status(500).json({ success: false, error: 'Não foi possível carregar a conta' });
      return;
    }
    if (user.isActive === false) {
      res.status(403).json({ success: false, error: 'Sua conta foi desativada. Entre em contato com o suporte.' });
      return;
    }

    if (isNew) {
      supportRepo.create({ userId: user.id, senderType: 'admin', message: WELCOME_MESSAGE })
        .catch(e => console.error('[Support] Falha ao enviar mensagem de boas-vindas:', e));
      notifyNewUser(user.companyName, user.email, platform || undefined);
      userRepo.countAll().then(({ total }) => notifyUserMilestone(total)).catch(() => {});
    }

    const token = jwt.sign({ userId: user.id }, getJwtSecret(), { algorithm: 'HS256', expiresIn: '30d' });
    const { passwordHash, ...safeUser } = user as User & { passwordHash?: string };
    void passwordHash;
    res.json({ success: true, data: { user: safeUser, token, isNew } });
  }

  /**
   * Contabiliza uma falha de login no lockout por conta e, quando a conta cruza
   * o limiar e é bloqueada agora, dispara o alerta de segurança no Telegram
   * (best-effort, nunca quebra o fluxo de login).
   */
  private onLoginFailure(email: string, ip?: string | null): void {
    try {
      const { justLocked, fails } = recordLoginFailure(email);
      if (justLocked) {
        console.warn(`[Auth] Account locked (brute force): ${email} — ${fails} tentativas`);
        notifyAccountLockout(email, fails, LOCK_MINUTES, ip).catch(() => {});
      }
    } catch (e) {
      console.error('[Auth] Falha ao registrar tentativa de login:', e);
    }
  }

  /**
   * SSO "Ver versão web" — passo 1. O app mobile (autenticado) pede um código
   * de transferência de curta duração. Esse código NÃO é o token de sessão:
   * serve apenas para o hand-off pela URL e expira em 2 min, minimizando a
   * exposição do login ao trafegar pela query string.
   */
  async webHandoff(req: Request & { userId?: string }, res: Response): Promise<void> {
    try {
      const code = jwt.sign(
        { userId: req.userId, purpose: 'web-handoff' },
        getJwtSecret(),
        { algorithm: 'HS256', expiresIn: '120s' }
      );
      res.json({ success: true, data: { code } });
    } catch (error) {
      res.locals.errorMessage = error instanceof Error ? error.message : String(error);
      res.status(500).json({ success: false, error: 'Erro interno' });
    }
  }

  /**
   * SSO "Ver versão web" — passo 2. A web troca o código de transferência por
   * uma sessão real (token de 30d + usuário). Rejeita qualquer JWT que não seja
   * um código de hand-off (`purpose !== 'web-handoff'`), para não aceitar aqui
   * um token de sessão comum.
   */
  async webHandoffExchange(req: Request, res: Response): Promise<void> {
    try {
      const { code } = req.body;
      if (!code) {
        res.status(400).json({ success: false, error: 'Código não fornecido' });
        return;
      }
      let payload: { userId?: string; purpose?: string };
      try {
        payload = jwt.verify(code, getJwtSecret(), { algorithms: ['HS256'] }) as { userId?: string; purpose?: string };
      } catch {
        res.status(401).json({ success: false, error: 'Código inválido ou expirado' });
        return;
      }
      if (payload.purpose !== 'web-handoff' || !payload.userId) {
        res.status(401).json({ success: false, error: 'Código inválido' });
        return;
      }
      const user = await userRepo.findById(payload.userId);
      if (!user) {
        res.status(404).json({ success: false, error: 'Usuário não encontrado' });
        return;
      }
      const token = jwt.sign({ userId: user.id }, getJwtSecret(), { algorithm: 'HS256', expiresIn: '30d' });
      res.json({ success: true, data: { user, token } });
    } catch (error) {
      res.locals.errorMessage = error instanceof Error ? error.message : String(error);
      res.status(500).json({ success: false, error: 'Erro interno' });
    }
  }

  async forgotPassword(req: Request, res: Response): Promise<void> {
    try {
      const { email } = req.body;
      if (!email) {
        res.status(400).json({ success: false, error: 'Email é obrigatório' });
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        res.status(400).json({ success: false, error: 'Email inválido' });
        return;
      }
      const user = await userRepo.findByEmail(email);
      if (!user) {
        // Return success even if user not found (security: don't reveal if email exists)
        res.json({ success: true, message: 'Se o email estiver cadastrado, você receberá um código de recuperação' });
        return;
      }
      const code = await userRepo.createPasswordResetCode(user.id);
      await sendPasswordResetCode(user.email, code);
      res.json({ success: true, message: 'Se o email estiver cadastrado, você receberá um código de recuperação' });
    } catch (error) {
      res.locals.errorMessage = error instanceof Error ? error.message : String(error);
      res.status(500).json({ success: false, error: 'Erro interno' });
    }
  }

  async resetPassword(req: Request, res: Response): Promise<void> {
    try {
      const { email, code, newPassword } = req.body;
      if (!email || !code || !newPassword) {
        res.status(400).json({ success: false, error: 'Email, código e nova senha são obrigatórios' });
        return;
      }
      if (newPassword.length < 6) {
        res.status(400).json({ success: false, error: 'Senha deve ter pelo menos 6 caracteres' });
        return;
      }
      const result = await userRepo.verifyPasswordResetCode(email, code);
      if (!result.valid || !result.userId) {
        res.status(400).json({ success: false, error: 'Código inválido ou expirado' });
        return;
      }
      await userRepo.updatePassword(result.userId, newPassword);
      await userRepo.markResetCodeUsed(result.userId, code);
      res.json({ success: true, message: 'Senha atualizada com sucesso' });
    } catch (error) {
      res.locals.errorMessage = error instanceof Error ? error.message : String(error);
      res.status(500).json({ success: false, error: 'Erro interno' });
    }
  }

  /** Registra o aceite do termo LGPD do usuário logado (para contas já existentes). */
  async acceptLgpd(req: Request & { userId?: string }, res: Response): Promise<void> {
    try {
      const user = await userRepo.acceptLgpd(req.userId!, LGPD_VERSION);
      if (!user) {
        res.status(404).json({ success: false, error: 'Usuário não encontrado' });
        return;
      }
      const { passwordHash, ...safeUser } = user as User & { passwordHash?: string };
      void passwordHash;
      res.json({ success: true, data: { user: safeUser } });
    } catch (error) {
      res.locals.errorMessage = error instanceof Error ? error.message : String(error);
      res.status(500).json({ success: false, error: 'Erro interno' });
    }
  }

  async updateProfile(req: Request & { userId?: string }, res: Response): Promise<void> {
    try {
      const { companyName, instagramHandle, phone } = req.body;
      let user: (User & { passwordHash: string }) | null = null;

      if (companyName !== undefined && (typeof companyName !== 'string' || !companyName.trim() || companyName.trim().length > 255)) {
        res.status(400).json({ success: false, error: 'Informe o nome da loja com até 255 caracteres' });
        return;
      }

      if (instagramHandle !== undefined && instagramHandle !== null) {
        const handle = String(instagramHandle).replace(/^@/, '').trim();
        if (handle.length > 30) {
          res.status(400).json({ success: false, error: 'Instagram inválido (máximo 30 caracteres)' });
          return;
        }
        if (handle && !/^[a-zA-Z0-9._]+$/.test(handle)) {
          res.status(400).json({ success: false, error: 'Instagram inválido (apenas letras, números, . e _)' });
          return;
        }
        user = await userRepo.updateInstagramHandle(req.userId!, handle || null);
      }

      if (phone !== undefined) {
        const cleanPhone = phone === null || phone === '' ? null : String(phone).replace(/\D/g, '');
        if (cleanPhone !== null && (cleanPhone.length < 10 || cleanPhone.length > 15)) {
          res.status(400).json({ success: false, error: 'Número de celular inválido' });
          return;
        }
        user = await userRepo.updatePhone(req.userId!, cleanPhone);
      }

      if (companyName !== undefined) {
        user = await userRepo.updateCompanyName(req.userId!, companyName.trim());
      }

      if (!user) {
        if (companyName === undefined && instagramHandle === undefined && phone === undefined) {
          res.status(400).json({ success: false, error: 'Nenhum campo para atualizar' });
          return;
        }
        res.status(404).json({ success: false, error: 'Usuário não encontrado' });
        return;
      }

      const { passwordHash, ...safeUser } = user;
      res.json({ success: true, data: safeUser });
    } catch (error) {
      res.locals.errorMessage = error instanceof Error ? error.message : String(error);
      res.status(500).json({ success: false, error: 'Erro interno' });
    }
  }

  async changePassword(req: Request & { userId?: string }, res: Response): Promise<void> {
    try {
      const { currentPassword, newPassword } = req.body;
      if (!currentPassword || !newPassword) {
        res.status(400).json({ success: false, error: 'Senha atual e nova senha são obrigatórias' });
        return;
      }
      if (newPassword.length < 6) {
        res.status(400).json({ success: false, error: 'Nova senha deve ter pelo menos 6 caracteres' });
        return;
      }
      const user = await userRepo.findByIdFull(req.userId!);
      if (!user) {
        res.status(404).json({ success: false, error: 'Usuário não encontrado' });
        return;
      }
      const valid = await userRepo.verifyPassword(currentPassword, user.passwordHash);
      if (!valid) {
        res.status(401).json({ success: false, error: 'Senha atual incorreta' });
        return;
      }
      await userRepo.updatePassword(req.userId!, newPassword);
      res.json({ success: true, message: 'Senha alterada com sucesso' });
    } catch (error) {
      res.locals.errorMessage = error instanceof Error ? error.message : String(error);
      res.status(500).json({ success: false, error: 'Erro interno' });
    }
  }

  async me(req: Request & { userId?: string }, res: Response): Promise<void> {
    try {
      const user = await userRepo.findById(req.userId!);
      if (!user) { res.status(404).json({ success: false, error: 'Usuário não encontrado' }); return; }
      res.json({ success: true, data: user });
    } catch (error) {
      res.locals.errorMessage = error instanceof Error ? error.message : String(error);
      res.status(500).json({ success: false, error: 'Erro interno' });
    }
  }

  async deleteAccount(req: Request & { userId?: string }, res: Response): Promise<void> {
    try {
      const deleted = await userRepo.delete(req.userId!);
      if (!deleted) {
        res.status(404).json({ success: false, error: 'Usuário não encontrado' });
        return;
      }
      res.json({ success: true, message: 'Conta excluída com sucesso' });
    } catch (error) {
      res.locals.errorMessage = error instanceof Error ? error.message : String(error);
      res.status(500).json({ success: false, error: 'Erro ao excluir conta' });
    }
  }

  async sendSuggestion(req: Request & { userId?: string }, res: Response): Promise<void> {
    try {
      const { message } = req.body;
      if (!message || !message.trim()) {
        res.status(400).json({ success: false, error: 'Mensagem é obrigatória' });
        return;
      }
      const user = await userRepo.findById(req.userId!);
      if (!user) { res.status(404).json({ success: false, error: 'Usuário não encontrado' }); return; }
      await suggestionRepo.create({
        userId: req.userId!,
        userName: user.companyName,
        userEmail: user.email,
        message: message.trim(),
      });
      res.status(201).json({ success: true, message: 'Sugestão enviada com sucesso' });
    } catch (error) {
      res.locals.errorMessage = error instanceof Error ? error.message : String(error);
      res.status(500).json({ success: false, error: 'Erro ao enviar sugestão' });
    }
  }
}
