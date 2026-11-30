import { AdsConsent, AdsConsentInfo, AdsConsentStatus } from 'react-native-google-mobile-ads';
import { analytics } from '../../data/analytics/analytics';
import { consentFromAdChoices } from '../../data/analytics/analyticsCore';

export async function requestAdConsent(): Promise<void> {
  try {
    const consentInfo: AdsConsentInfo = await AdsConsent.requestInfoUpdate();

    if (
      consentInfo.status === AdsConsentStatus.REQUIRED ||
      consentInfo.status === AdsConsentStatus.OBTAINED
    ) {
      await AdsConsent.loadAndShowConsentFormIfRequired();
    }
  } catch (error) {
    // Consent errors should not crash the app
    console.warn('Ad consent error:', error);
  }
  await syncAnalyticsConsent();
}

/**
 * Repassa a escolha do formulário de consentimento da AdMob (UMP) ao Consent
 * Mode do Firebase. Enquanto não houver resposta, valem os padrões de
 * firebase.json (anúncios negados, estatísticas permitidas).
 */
async function syncAnalyticsConsent(): Promise<void> {
  try {
    const info = await AdsConsent.getConsentInfo();
    const choices = info.status === AdsConsentStatus.OBTAINED ? await AdsConsent.getUserChoices() : undefined;
    analytics.applyConsent(consentFromAdChoices(info.status, choices));
  } catch (error) {
    console.warn('[Analytics] consent sync failed:', error);
  }
}
