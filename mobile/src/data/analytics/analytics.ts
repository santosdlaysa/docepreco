// Serviço centralizado de Analytics (Firebase / Google Analytics 4).
//
// - O módulo nativo é carregado sob demanda: builds antigas que recebem este
//   JavaScript por OTA (sem o Firebase nativo) ou iOS sem GoogleService-Info.plist
//   seguem funcionando, apenas sem enviar eventos.
// - Telas são registradas manualmente (a coleta automática de telas está
//   desligada em firebase.json para não duplicar screen_view).
// - Eventos de anúncio (ad_impression, ad_click…) são coletados automaticamente
//   pelo SDK da AdMob + Firebase; não registre esses eventos aqui.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { isDemoMode } from '../demo/demoMode';
import {
  AnalyticsBackend,
  ConsentState,
  createAnalytics,
} from './analyticsCore';
import { createDomainEvents } from './analyticsEvents';

const ENABLED_KEY = '@docepreco_analytics_enabled';

let cachedBackend: AnalyticsBackend | null | undefined;

function loadBackend(): AnalyticsBackend | null {
  if (cachedBackend !== undefined) return cachedBackend;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const mod = require('@react-native-firebase/analytics');
    const instance = mod.getAnalytics();
    cachedBackend = {
      logEvent: (name, params) => mod.logEvent(instance, name, params),
      logScreenView: (screenName, screenClass) =>
        mod.logScreenView(instance, { screen_name: screenName, screen_class: screenClass }),
      setUserId: (id) => mod.setUserId(instance, id),
      setUserProperty: (name, value) => mod.setUserProperty(instance, name, value),
      setCollectionEnabled: (enabled) => mod.setAnalyticsCollectionEnabled(instance, enabled),
      setConsent: (consent: ConsentState) => mod.setConsent(instance, consent),
    };
  } catch (error) {
    console.warn('[Analytics] Firebase Analytics indisponível nesta build:', error);
    cachedBackend = null;
  }
  return cachedBackend;
}

export const analytics = createAnalytics({
  getBackend: loadBackend,
  isDemo: isDemoMode,
  warn: (message, error) => console.warn(message, error ?? ''),
  debug: __DEV__ ? (message, payload) => console.log(message, payload ?? '') : undefined,
});

export const analyticsEvents = createDomainEvents(analytics);
export { periodFromPackage } from './analyticsEvents';
export type { PlanInfo, PlanPeriod, PaymentMethod } from './analyticsEvents';

/** Lê a preferência salva (padrão: ligada) e aplica no SDK. */
export async function initAnalytics(): Promise<void> {
  let enabled = true;
  try {
    enabled = (await AsyncStorage.getItem(ENABLED_KEY)) !== 'false';
  } catch {
    // mantém o padrão
  }
  analytics.setEnabled(enabled);
}

/** Opção da pessoa em Perfil → "Estatísticas de uso". */
export async function setAnalyticsEnabled(enabled: boolean): Promise<void> {
  analytics.setEnabled(enabled);
  if (!enabled) analytics.identify(null);
  try {
    await AsyncStorage.setItem(ENABLED_KEY, enabled ? 'true' : 'false');
  } catch {
    // preferência vale para esta sessão mesmo sem persistir
  }
}

export async function getAnalyticsEnabled(): Promise<boolean> {
  try {
    return (await AsyncStorage.getItem(ENABLED_KEY)) !== 'false';
  } catch {
    return analytics.isEnabled();
  }
}
