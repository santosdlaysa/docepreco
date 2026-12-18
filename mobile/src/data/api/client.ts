import axios from 'axios';
import { tokenStorage } from '../storage/tokenStorage';
import { isDemoMode } from '../demo/demoMode';
import { shouldInvalidateSession } from './sessionFailure';

const BASE_URL = process.env.EXPO_PUBLIC_API_URL || 'https://docepreco.onrender.com/api';

let onForceLogout: (() => void) | null = null;
export function setForceLogout(fn: () => void) { onForceLogout = fn; }

export const apiClient = axios.create({
  baseURL: BASE_URL,
  timeout: 60000,
  headers: {
    'Content-Type': 'application/json',
  },
});

apiClient.interceptors.request.use(async config => {
  const token = await tokenStorage.getToken();
  if (token) config.headers.Authorization = `Bearer ${token}`;
  // Guarda o token efetivamente usado nesta requisição. Uma resposta atrasada
  // de uma sessão anterior não pode apagar o token de um login recém-concluído.
  (config as typeof config & { _authToken?: string | null })._authToken = token;
  const method = config.method?.toUpperCase();
  const url = `${config.baseURL}${config.url}`;
  const loggedData = config.data && typeof config.data === 'object'
    ? Object.fromEntries(Object.entries(config.data).map(([key, value]) => (
      /token|password|nonce|code/i.test(key) ? [key, '[REDACTED]'] : [key, value]
    )))
    : config.data;
  console.log(`[API] → ${method} ${url}`, config.url?.includes('/financial-assistant') ? '[REDACTED]' : loggedData || '');
  return config;
});

apiClient.interceptors.response.use(
  response => {
    const method = response.config.method?.toUpperCase();
    const url = response.config.url;
    console.log(`[API] ← ${response.status} ${method} ${url}`, url?.includes('/financial-assistant') ? '[REDACTED]' : response.data);
    return response;
  },
  error => {
    const method = error.config?.method?.toUpperCase();
    const url = error.config?.url;
    const status = error.response?.status ?? 'ERR';
    // Auto-logout: token inválido ou usuário não existe mais
    // Ignora 401 de rotas admin/settings e de sessões demo
    const requestToken = (error.config as { _authToken?: string | null } | undefined)?._authToken;
    if (shouldInvalidateSession(status, url, Boolean(requestToken), isDemoMode())) {
      tokenStorage.getToken().then((currentToken) => {
        // Só encerra a sessão se a resposta inválida for do token atualmente
        // ativo. Isto evita uma corrida durante login por Apple/Google.
        if (currentToken !== requestToken) return;
        return tokenStorage.removeToken().then(() => onForceLogout?.());
      }).catch(() => {});
    }
    const rawMessage = error.response?.data?.error || error.response?.data?.message || error.message || 'Unknown error';
    const message = !error.response && (error.code === 'ECONNABORTED' || error.message?.includes('Network Error'))
      ? 'Sem conexão com o servidor. Tente novamente em alguns segundos.'
      : rawMessage;
    console.error(`[API] ✗ ${status} ${method} ${url} — ${message}`);
    const apiError: Error & {
      status?: number;
      code?: string;
      limit?: number;
      current?: number;
    } = new Error(message);
    if (typeof status === 'number') apiError.status = status;
    const data = error.response?.data;
    if (data?.code) apiError.code = data.code;
    if (typeof data?.limit === 'number') apiError.limit = data.limit;
    if (typeof data?.current === 'number') apiError.current = data.current;
    return Promise.reject(apiError);
  }
);
