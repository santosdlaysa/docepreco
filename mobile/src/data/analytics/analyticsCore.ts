// Núcleo do serviço de Analytics, sem dependências nativas (testável em Node).
// O adaptador do Firebase fica em analytics.ts; na web, analytics.web.ts usa
// este mesmo núcleo sem backend (tudo vira no-op).

export type AnalyticsEventName =
  | 'sign_up'
  | 'login'
  | 'recipe_created'
  | 'product_created'
  | 'ingredient_created'
  | 'sale_created'
  | 'quote_generated'
  | 'plan_selected'
  | 'begin_checkout'
  | 'subscription_confirmed';

export type AnalyticsParams = Record<string, string | number | boolean | null | undefined>;
export type SanitizedParams = Record<string, string | number>;

export interface ConsentState {
  analytics_storage: boolean;
  ad_storage: boolean;
  ad_user_data: boolean;
  ad_personalization: boolean;
}

export interface AnalyticsBackend {
  logEvent(name: string, params?: SanitizedParams): Promise<void>;
  logScreenView(screenName: string, screenClass: string): Promise<void>;
  setUserId(id: string | null): Promise<void>;
  setUserProperty(name: string, value: string | null): Promise<void>;
  setCollectionEnabled(enabled: boolean): Promise<void>;
  setConsent(consent: ConsentState): Promise<void>;
}

export interface TrackOptions {
  /** Chave de deduplicação; padrão: nome do evento + parâmetros. */
  dedupeKey?: string;
  /** Janela em que a mesma chave é ignorada (ms). Padrão: 3 s. */
  windowMs?: number;
}

const PARAM_KEY = /^[a-zA-Z][a-zA-Z0-9_]{0,39}$/;
// Nunca envia dados pessoais (LGPD + política do Google Analytics).
const BLOCKED_PARAM = /(mail|phone|telefone|celular|whats|name|nome|cpf|cnpj|address|endereco|token|password|senha|instagram)/i;
const MAX_PARAMS = 25;
const MAX_STRING = 100;
const DEFAULT_WINDOW_MS = 3000;

export function sanitizeParams(params?: AnalyticsParams): SanitizedParams | undefined {
  if (!params) return undefined;
  const out: SanitizedParams = {};
  let count = 0;
  for (const [key, raw] of Object.entries(params)) {
    if (count >= MAX_PARAMS) break;
    if (!PARAM_KEY.test(key) || BLOCKED_PARAM.test(key)) continue;
    if (raw === null || raw === undefined) continue;
    let value: string | number;
    if (typeof raw === 'number') {
      if (!Number.isFinite(raw)) continue;
      value = raw;
    } else if (typeof raw === 'boolean') {
      value = raw ? 'true' : 'false';
    } else {
      value = String(raw).trim().slice(0, MAX_STRING);
      if (!value) continue;
    }
    out[key] = value;
    count++;
  }
  return count > 0 ? out : undefined;
}

export interface AnalyticsService {
  track(name: AnalyticsEventName, params?: AnalyticsParams, options?: TrackOptions): void;
  screen(routeName: string | undefined): void;
  identify(userId: string | null, properties?: Record<string, string | null>): void;
  setEnabled(enabled: boolean): void;
  isEnabled(): boolean;
  applyConsent(consent: ConsentState): void;
}

export interface AnalyticsDeps {
  getBackend: () => AnalyticsBackend | null;
  /** Modo demonstração (revisores das lojas): não registra eventos de negócio. */
  isDemo: () => boolean;
  now?: () => number;
  warn?: (message: string, error?: unknown) => void;
  debug?: (message: string, payload?: unknown) => void;
}

export function createAnalytics(deps: AnalyticsDeps): AnalyticsService {
  const now = deps.now ?? (() => Date.now());
  const warned = new Set<string>();
  const warnOnce = (tag: string, error?: unknown) => {
    if (warned.has(tag)) return;
    warned.add(tag);
    deps.warn?.(`[Analytics] ${tag}`, error);
  };
  const recent = new Map<string, number>();
  let enabled = true;
  let lastScreen: string | null = null;

  const backend = (): AnalyticsBackend | null => {
    try {
      return deps.getBackend();
    } catch (error) {
      warnOnce('backend indisponível', error);
      return null;
    }
  };

  // Nunca deixa uma falha de Analytics quebrar o fluxo do app.
  const run = (tag: string, fn: (b: AnalyticsBackend) => Promise<void>) => {
    const b = backend();
    if (!b) return;
    try {
      fn(b).catch((error) => warnOnce(tag, error));
    } catch (error) {
      warnOnce(tag, error);
    }
  };

  const isDuplicate = (key: string, windowMs: number) => {
    const t = now();
    for (const [k, at] of recent) if (t - at > 60_000) recent.delete(k);
    const last = recent.get(key);
    if (last !== undefined && t - last < windowMs) return true;
    recent.set(key, t);
    return false;
  };

  return {
    track(name, params, options) {
      if (!enabled || deps.isDemo()) return;
      const clean = sanitizeParams(params);
      const key = options?.dedupeKey ?? `${name}:${JSON.stringify(clean ?? {})}`;
      if (isDuplicate(key, options?.windowMs ?? DEFAULT_WINDOW_MS)) return;
      deps.debug?.(`[Analytics] ${name}`, clean);
      run(`logEvent ${name}`, (b) => b.logEvent(name, clean));
    },
    screen(routeName) {
      if (!enabled || !routeName || routeName === lastScreen) return;
      lastScreen = routeName;
      deps.debug?.(`[Analytics] screen_view ${routeName}`);
      run('logScreenView', (b) => b.logScreenView(routeName, routeName));
    },
    identify(userId, properties) {
      run('setUserId', (b) => b.setUserId(userId));
      for (const [prop, value] of Object.entries(properties ?? {})) {
        run(`setUserProperty ${prop}`, (b) => b.setUserProperty(prop, value));
      }
    },
    setEnabled(next) {
      enabled = next;
      if (!next) lastScreen = null;
      run('setCollectionEnabled', (b) => b.setCollectionEnabled(next));
    },
    isEnabled: () => enabled,
    applyConsent(consent) {
      run('setConsent', (b) => b.setConsent(consent));
    },
  };
}

/** Converte a escolha da pessoa no formulário de consentimento da AdMob (UMP). */
export function consentFromAdChoices(
  status: 'UNKNOWN' | 'REQUIRED' | 'NOT_REQUIRED' | 'OBTAINED' | string,
  choices?: { storeAndAccessInformationOnDevice?: boolean; selectBasicAds?: boolean; selectPersonalisedAds?: boolean },
): ConsentState {
  if (status === 'NOT_REQUIRED') {
    return { analytics_storage: true, ad_storage: true, ad_user_data: true, ad_personalization: true };
  }
  if (status === 'OBTAINED' && choices) {
    const storage = Boolean(choices.storeAndAccessInformationOnDevice);
    return {
      analytics_storage: true,
      ad_storage: storage,
      ad_user_data: storage && Boolean(choices.selectBasicAds),
      ad_personalization: storage && Boolean(choices.selectPersonalisedAds),
    };
  }
  return { analytics_storage: true, ad_storage: false, ad_user_data: false, ad_personalization: false };
}
