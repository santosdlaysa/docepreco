import { Platform } from 'react-native';
import { apiClient } from './client';
import { tokenStorage } from '../storage/tokenStorage';
import { accountEngagementStorage } from '../storage/accountEngagementStorage';
import { analyticsEvents } from '../analytics/analytics';

export type PremiumPlatform = 'ios' | 'android' | 'manual' | 'card' | 'pix';
export type PlanTier = 'free' | 'premium' | 'master';

export interface AuthUser {
  id: string;
  companyName: string;
  email: string;
  phone: string | null;
  instagramHandle: string | null;
  isPremium: boolean;
  planTier: PlanTier;
  premiumUntil: string | null;
  premiumPlatform: PremiumPlatform | null;
  trial_used_at: string | null;
  /** Null = usuário ainda não aceitou o termo LGPD. */
  lgpdAcceptedAt: string | null;
}

export type SocialProvider = 'google' | 'apple';

const normalizeUser = (raw: any): AuthUser => ({
  id: raw.id,
  companyName: raw.companyName,
  email: raw.email,
  phone: raw.phone ?? null,
  instagramHandle: raw.instagramHandle ?? null,
  isPremium: Boolean(raw.isPremium),
  // Backend antigo não envia planTier → deriva de isPremium.
  planTier: (raw.planTier as PlanTier | undefined) ?? (Boolean(raw.isPremium) ? 'premium' : 'free'),
  premiumUntil: raw.premiumUntil ?? null,
  premiumPlatform: raw.premiumPlatform ?? null,
  trial_used_at: raw.trial_used_at ?? null,
  lgpdAcceptedAt: raw.lgpdAcceptedAt ?? null,
});

export interface SocialSession { user: AuthUser; isNew: boolean; linkRequired?: false }
export type SocialLoginResult = SocialSession | { linkRequired: true; pendingToken: string; canLinkExisting: boolean };

// Provedor do último login social, para o cadastro concluído em /auth/social/complete.
let lastSocialProvider: SocialProvider = 'apple';

const saveSocialSession = async (data: any): Promise<SocialSession> => {
  const normalized = normalizeUser(data.user);
  await tokenStorage.saveToken(data.token);
  await tokenStorage.saveUser(normalized);
  if (data.isNew) await accountEngagementStorage.markAccountCreated();
  if (data.isNew) analyticsEvents.signUp(lastSocialProvider);
  else analyticsEvents.login(lastSocialProvider);
  return { user: normalized, isNew: Boolean(data.isNew) };
};

export const authApi = {
  register: async (companyName: string, email: string, password: string, phone: string, referralCode?: string, instagramHandle?: string): Promise<AuthUser> => {
    const platform = Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : undefined;
    const response = await apiClient.post('/auth/register', { companyName, email, password, phone, referralCode, platform, instagramHandle });
    const { user, token } = response.data.data;
    const normalized = normalizeUser(user);
    await tokenStorage.saveToken(token);
    await tokenStorage.saveUser(normalized);
    await accountEngagementStorage.markAccountCreated();
    analyticsEvents.signUp('email');
    return normalized;
  },

  login: async (email: string, password: string): Promise<AuthUser> => {
    const response = await apiClient.post('/auth/login', { email, password });
    const { user, token } = response.data.data;
    const normalized = normalizeUser(user);
    await tokenStorage.saveToken(token);
    await tokenStorage.saveUser(normalized);
    analyticsEvents.login('email');
    return normalized;
  },

  getSocialNonce: async (): Promise<string> => {
    const response = await apiClient.post('/auth/social/nonce');
    return response.data.data.nonce;
  },

  socialLogin: async (
    provider: SocialProvider,
    idToken: string,
    options?: { nonce?: string; displayName?: string | null },
  ): Promise<SocialLoginResult> => {
    lastSocialProvider = provider;
    const platform = Platform.OS === 'ios' ? 'ios' : Platform.OS === 'android' ? 'android' : 'web';
    const response = await apiClient.post('/auth/social', {
      provider,
      idToken,
      nonce: options?.nonce,
      displayName: options?.displayName,
      platform,
      // Email oculto da Apple: o servidor pergunta antes de criar outra conta.
      allowLinking: true,
      supportsSignupPhone: true,
    });
    if (response.data.data.linkRequired) {
      return {
        linkRequired: true,
        pendingToken: response.data.data.pendingToken,
        canLinkExisting: response.data.data.canLinkExisting !== false,
      };
    }
    return saveSocialSession(response.data.data);
  },

  /** Conclui o cadastro social pendente: vincula a uma conta existente (email+senha) ou cria uma nova. */
  completeSocialSignup: async (
    pendingToken: string,
    details: { email: string; password: string } | { phone: string },
  ): Promise<SocialSession> => {
    const response = await apiClient.post('/auth/social/complete', { pendingToken, ...details });
    return saveSocialSession(response.data.data);
  },

  me: async (): Promise<AuthUser> => {
    const response = await apiClient.get('/auth/me');
    const normalized = normalizeUser(response.data.data);
    await tokenStorage.saveUser(normalized);
    return normalized;
  },

  forgotPassword: async (email: string): Promise<string> => {
    const response = await apiClient.post('/auth/forgot-password', { email });
    return response.data.message;
  },

  resetPassword: async (email: string, code: string, newPassword: string): Promise<string> => {
    const response = await apiClient.post('/auth/reset-password', { email, code, newPassword });
    return response.data.message;
  },

  changePassword: async (currentPassword: string, newPassword: string): Promise<string> => {
    const response = await apiClient.post('/auth/change-password', { currentPassword, newPassword });
    return response.data.message;
  },

  updateProfile: async (data: { companyName?: string; instagramHandle?: string | null; phone?: string | null }): Promise<AuthUser> => {
    const response = await apiClient.patch('/auth/profile', data);
    const normalized = normalizeUser(response.data.data);
    await tokenStorage.saveUser(normalized);
    return normalized;
  },

  acceptLgpd: async (): Promise<AuthUser> => {
    const response = await apiClient.post('/auth/accept-lgpd');
    const normalized = normalizeUser(response.data.data.user);
    await tokenStorage.saveUser(normalized);
    return normalized;
  },

  syncPremium: async (active: boolean, expiresAt: string | null, platform: 'ios' | 'android', planTier?: 'premium' | 'master'): Promise<AuthUser> => {
    const response = await apiClient.post('/premium/sync', { active, expiresAt, platform, planTier });
    const normalized = normalizeUser(response.data.data);
    await tokenStorage.saveUser(normalized);
    return normalized;
  },

  sendSuggestion: async (message: string): Promise<void> => {
    await apiClient.post('/auth/suggestion', { message });
  },

  /**
   * SSO web: obtém um código de transferência de curta duração para abrir a
   * versão web já logada (sem trafegar o token de sessão na URL).
   */
  getWebHandoffCode: async (): Promise<string> => {
    const response = await apiClient.post('/auth/web-handoff');
    return response.data.data.code;
  },

  deleteAccount: async (): Promise<void> => {
    await apiClient.delete('/auth/account');
    await tokenStorage.clear();
  },

  logout: async (): Promise<void> => {
    await tokenStorage.clear();
  },
};
