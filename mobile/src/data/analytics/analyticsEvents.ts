// Catálogo dos eventos de negócio do Doce Preço. Cada ação registra um único
// evento, no ponto em que foi confirmada (resposta da API ou da loja).
import { AnalyticsService } from './analyticsCore';

export type AuthMethod = 'email' | 'google' | 'apple';
export type PlanTier = 'premium' | 'master';
export type PlanPeriod = 'monthly' | 'annual' | 'upgrade' | 'unknown';
export type PaymentMethod = 'store' | 'card' | 'pix' | 'pix_automatic';

export interface PlanInfo {
  tier: PlanTier;
  period: PlanPeriod;
  method: PaymentMethod;
}

const planParams = (p: PlanInfo) => ({ plan_tier: p.tier, plan_period: p.period, payment_method: p.method });

/** Período do pacote da loja (RevenueCat) → período do evento. */
export function periodFromPackage(period: string | null | undefined): PlanPeriod {
  if (period === 'monthly' || period === 'annual') return period;
  return 'unknown';
}

export function createDomainEvents(analytics: AnalyticsService) {
  return {
    signUp: (method: AuthMethod) => analytics.track('sign_up', { method }),
    login: (method: AuthMethod) => analytics.track('login', { method }),

    /** Receita base (isProduct === false) vira recipe_created; produto vira product_created. */
    recipeCreated: (recipe: { id?: string; isProduct?: boolean; ingredients?: unknown[] }) => {
      const isProduct = recipe.isProduct !== false;
      analytics.track(
        isProduct ? 'product_created' : 'recipe_created',
        { ingredient_count: Array.isArray(recipe.ingredients) ? recipe.ingredients.length : undefined },
        recipe.id ? { dedupeKey: `recipe:${recipe.id}`, windowMs: 60_000 } : undefined,
      );
    },
    ingredientCreated: (ingredient: { id?: string; unit?: string }) =>
      analytics.track(
        'ingredient_created',
        { unit: ingredient.unit },
        ingredient.id ? { dedupeKey: `ingredient:${ingredient.id}`, windowMs: 60_000 } : undefined,
      ),
    saleCreated: (sale: { id?: string; quantitySold?: number; paymentMethod?: string | null; recipeId?: string | null; orderId?: string | null }) =>
      analytics.track(
        'sale_created',
        {
          quantity: sale.quantitySold,
          sale_payment_method: sale.paymentMethod ?? undefined,
          has_recipe: sale.recipeId ? true : false,
          from_order: sale.orderId ? true : false,
        },
        sale.id ? { dedupeKey: `sale:${sale.id}`, windowMs: 60_000 } : undefined,
      ),
    quoteGenerated: (recipe: { id?: string; isProduct?: boolean }) =>
      analytics.track('quote_generated', { recipe_type: recipe.isProduct === false ? 'base' : 'product' }),

    planSelected: (plan: PlanInfo) => analytics.track('plan_selected', planParams(plan)),
    beginCheckout: (plan: PlanInfo) => analytics.track('begin_checkout', planParams(plan)),
    /**
     * Assinatura confirmada. Evento próprio (não "purchase") para não somar receita
     * em dobro com o in_app_purchase que o Firebase coleta das lojas.
     */
    subscriptionConfirmed: (plan: PlanInfo, transactionKey?: string) =>
      analytics.track('subscription_confirmed', planParams(plan), {
        dedupeKey: `subscription:${transactionKey ?? `${plan.tier}:${plan.period}:${plan.method}`}`,
        windowMs: 10 * 60_000,
      }),
  };
}
