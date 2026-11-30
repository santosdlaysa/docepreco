// Web: o Firebase Analytics nativo não existe aqui. Mantém a mesma API como no-op
// para que telas compartilhadas funcionem sem condicionais.
import { createAnalytics } from './analyticsCore';
import { createDomainEvents } from './analyticsEvents';

export const analytics = createAnalytics({ getBackend: () => null, isDemo: () => false });

export const analyticsEvents = createDomainEvents(analytics);
export { periodFromPackage } from './analyticsEvents';
export type { PlanInfo, PlanPeriod, PaymentMethod } from './analyticsEvents';

export async function initAnalytics(): Promise<void> {}

export async function setAnalyticsEnabled(enabled: boolean): Promise<void> {
  analytics.setEnabled(enabled);
}

export async function getAnalyticsEnabled(): Promise<boolean> {
  return analytics.isEnabled();
}
