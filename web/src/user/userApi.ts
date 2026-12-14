// Cliente de API do app de usuário (web). Usa autenticação JWT (Bearer),
// igual ao app mobile — mesmo backend, mesmas contas. Espelha os endpoints
// usados em mobile/src/data/api/*.

import { ProductionPlan } from './productionPlan';
import { isDemoMode } from './demo/demoMode';
import { demoRequest } from './demo/demoApi';
const BASE = import.meta.env.VITE_API_URL ?? 'https://docepreco.onrender.com/api';

// Timeout das requisições — evita a tela girar pra sempre quando o servidor
// está lento/pendurado (ex.: cold start do Render). 45s cobre um cold start.
const REQUEST_TIMEOUT_MS = 45000;

const TOKEN_KEY = 'user_token';

export function loadToken(): string {
  return localStorage.getItem(TOKEN_KEY) ?? '';
}
export function saveToken(t: string) {
  localStorage.setItem(TOKEN_KEY, t);
}
export function clearToken() {
  localStorage.removeItem(TOKEN_KEY);
}

class ApiError extends Error {
  status: number;
  code?: string;
  constructor(message: string, status: number, code?: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

let onUnauthorized: (() => void) | null = null;
export function setOnUnauthorized(fn: () => void) {
  onUnauthorized = fn;
}

export async function req<T>(path: string, init: RequestInit = {}): Promise<T> {
  // Modo demonstração: responde com os dados de exemplo, sem tocar na API real.
  if (isDemoMode()) return demoRequest<T>(path, init);
  const token = loadToken();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}`, {
      ...init,
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
        ...init.headers,
      },
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw new ApiError('Tempo de resposta esgotado. O servidor pode estar iniciando — tente de novo em alguns segundos.', 0);
    }
    throw new ApiError('Sem conexão com o servidor. Verifique sua internet e tente novamente.', 0);
  } finally {
    clearTimeout(timer);
  }
  const json = await res.json().catch(() => ({}));
  if (!res.ok) {
    // Token inválido/expirado em rota autenticada → força logout.
    // Ignora rotas /admin/ (ex.: config de planos é lida sem ser dono do token).
    if (res.status === 401 && token && !path.includes('/admin/')) {
      clearToken();
      onUnauthorized?.();
    }
    throw new ApiError(json.error ?? `HTTP ${res.status}`, res.status, json.code);
  }
  // Usa 'data' in json para preservar valores legítimos de null (ex.: caixa fechado → data: null).
  // Com `json.data ?? json`, um data:null retornaria o objeto inteiro {success,data} por engano.
  return (json && typeof json === 'object' && 'data' in json ? json.data : json) as T;
}

/* ── Tipos (espelham mobile/src/domain/entities) ───────────────────────── */

export type PremiumPlatform = 'ios' | 'android' | 'manual' | 'card' | 'pix';

/** Assinatura PIX recorrente (Pix Automático via Mercado Pago). */
export interface PixSubscription {
  id: string;
  status: 'pending' | 'authorized' | 'paused' | 'cancelled';
  planLabel: string;
  planTier: 'premium' | 'master';
  amountCents: number;
  frequencyMonths: number;
  /** Link onde a pessoa autoriza a recorrência (só enquanto pendente) */
  initPoint: string | null;
  lastChargeAt?: string | null;
  nextPaymentDate?: string | null;
  alreadyExists?: boolean;
}

export type PlanTier = 'free' | 'premium' | 'master';

export interface AuthUser {
  id: string;
  companyName: string;
  email: string;
  phone: string | null;
  instagramHandle: string | null;
  isPremium: boolean;
  /** Backend antigo pode não enviar → use effectiveTier() para derivar de isPremium. */
  planTier?: PlanTier;
  premiumUntil: string | null;
  premiumPlatform: PremiumPlatform | null;
  /** Null = usuário ainda não aceitou o termo LGPD. */
  lgpdAcceptedAt?: string | null;
}

/**
 * Tier efetivo do usuário. Deriva de planTier (com fallback para isPremium em
 * contas antigas) e rebaixa para 'free' quando a assinatura já expirou.
 */
export function effectiveTier(
  user: Pick<AuthUser, 'planTier' | 'isPremium' | 'premiumUntil'> | null | undefined
): PlanTier {
  if (!user) return 'free';
  const tier = user.planTier ?? (user.isPremium ? 'premium' : 'free');
  if (tier === 'free') return 'free';
  if (user.premiumUntil && new Date(user.premiumUntil).getTime() < Date.now()) return 'free';
  return tier;
}

export type Unit = 'g' | 'kg' | 'ml' | 'l' | 'unit' | 'oz' | 'lb' | 'fl_oz' | 'cup' | 'tbsp' | 'tsp';

export interface Ingredient {
  id: string;
  name: string;
  purchaseQuantity: number;
  purchasePrice: number;
  unit: Unit;
  purchaseUnitLabel?: string;
  purchaseUnitWeight?: number;
  createdAt: string;
  updatedAt: string;
}
export interface CreateIngredientDTO {
  name: string;
  purchaseQuantity: number;
  purchasePrice: number;
  unit: Unit;
  purchaseUnitLabel?: string;
  purchaseUnitWeight?: number;
}

export interface RecipeIngredient {
  ingredientId: string;
  ingredientName?: string;
  quantityUsed: number;
  unit: string;
}
export interface AdditionalCost {
  name: string;
  value: number;
  costType?: 'recipe' | 'unit';
}
export interface SubRecipe {
  subRecipeId: string;
  subRecipeName?: string;
  quantityUsed: number;
  unit: string;
}
export interface Recipe {
  isActive?: boolean;
  /** Produto final (vende) ou receita-base (só sub-receita). Ausente = produto. */
  isProduct?: boolean;
  id: string;
  name: string;
  yield: number;
  yieldMode?: 'manual' | 'estimated';
  yieldTotalWeight?: number | null;
  yieldTotalUnit?: 'g' | 'kg' | null;
  yieldUnitWeight?: number | null;
  yieldUnitWeightUnit?: 'g' | 'kg' | null;
  profitMargin: number;
  photoUrl?: string;
  ingredients: RecipeIngredient[];
  additionalCosts: AdditionalCost[];
  subRecipes: SubRecipe[];
  createdAt: string;
  updatedAt: string;
}
export interface CreateRecipeDTO {
  name: string;
  isProduct?: boolean;
  yield: number;
  yieldMode?: 'manual' | 'estimated';
  yieldTotalWeight?: number | null;
  yieldTotalUnit?: 'g' | 'kg' | null;
  yieldUnitWeight?: number | null;
  yieldUnitWeightUnit?: 'g' | 'kg' | null;
  profitMargin: number;
  photoUrl?: string;
  ingredients: RecipeIngredient[];
  additionalCosts: AdditionalCost[];
  subRecipes: SubRecipe[];
}
export interface CalculationResult {
  totalCost: number;
  costPerUnit: number;
  suggestedPrice: number;
  estimatedProfit: number;
  profitMargin: number;
  ingredientsCost: number;
  additionalCostTotal: number;
  subRecipesCost: number;
}

export type PaymentMethod = 'dinheiro' | 'cartao' | 'credito' | 'debito' | 'pix';

export interface Sale {
  id: string;
  recipeId: string;
  recipeName: string;
  quantitySold: number;
  salePrice: number;
  totalRevenue: number;
  /** Desconto já em R$. Vendas criadas no app podem ter desconto; preservado na edição web. */
  discount?: number;
  saleDate: string;
  clientName?: string | null;
  notes?: string;
  paymentMethod?: PaymentMethod | null;
  orderId?: string | null;
  createdAt: string;
}
export interface CreateSaleDTO {
  /** null quando é produto avulso (venda sem receita) — então productName é obrigatório. */
  recipeId: string | null;
  productName?: string | null;
  /** Desconto em R$ (já resolvido de %); o backend limita ao subtotal. */
  discount?: number;
  quantitySold: number;
  salePrice: number;
  saleDate: string;
  clientName?: string | null;
  notes?: string;
  paymentMethod?: PaymentMethod | null;
}
export interface UpdateSaleDTO {
  /** null quando é produto avulso (venda sem receita vinculada). */
  recipeId: string | null;
  /** Preserva o nome do produto avulso ao editar uma venda sem receita. */
  productName?: string | null;
  quantitySold: number;
  salePrice: number;
  /** Desconto em R$; enviado para preservar o valor já existente na venda. */
  discount?: number;
  saleDate: string;
  clientName?: string | null;
  notes?: string;
  paymentMethod?: PaymentMethod | null;
}

export interface CashMovement {
  id: string;
  type: 'sangria' | 'suprimento';
  amount: number;
  reason?: string | null;
  createdAt: string;
}
export interface CashSessionSale {
  id: string;
  recipeName: string;
  quantitySold: number;
  totalRevenue: number;
  paymentMethod: PaymentMethod | null;
  createdAt: string;
}
export interface CashSession {
  id: string;
  status: 'open' | 'closed';
  openedAt: string;
  closedAt: string | null;
  openingAmount: number;
  closingCounted: number | null;
  notes: string | null;
  salesTotal: number;
  salesCount: number;
  byMethod: { dinheiro: number; cartao: number; credito: number; debito: number; pix: number; outros: number };
  sangriaTotal: number;
  suprimentoTotal: number;
  expectedCash: number;
  difference: number | null;
  movements: CashMovement[];
  sales?: CashSessionSale[];
}

export interface Season {
  id: string;
  name: string;
  startDate: string;
  endDate: string;
  multiplier: number;
}

export interface AppStats {
  recipesCount: number;
  ingredientsCount: number;
  monthlySalesCount: number;
  monthlyRevenue: number;
  recentSales: {
    id: string;
    recipeName: string;
    quantitySold: number;
    totalRevenue: number;
    saleDate: string;
  }[];
}

export type OrderStatus = 'draft' | 'pending' | 'in_progress' | 'done' | 'delivered' | 'cancelled';
export type OrderPaymentMethod = 'pix' | 'cash' | 'credit' | 'debit';
export interface OrderPayment {
  id: string;
  amount: number;
  method: OrderPaymentMethod;
  date: string;
}
export interface OrderItem {
  recipeId?: string | null;
  recipeName: string;
  quantity: number;
  unitPrice: number;
  /** Desconto do item já resolvido em R$ (não percentual). */
  discount?: number;
  /** Adicionais escolhidos na loja online (já inclusos no unitPrice). */
  addons?: { name: string; price: number }[];
}
export interface Order {
  items?: OrderItem[];
  id: string;
  clientName: string;
  clientPhone?: string | null;
  recipeId?: string | null;
  recipeName: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  deliveryDate: string | null;
  deliveryTime?: string | null;
  status: OrderStatus;
  paid: boolean;
  paidAmount: number;
  payments: OrderPayment[];
  notes?: string | null;
  paymentMethod?: OrderPaymentMethod | null;
  changeFor?: number | null;
  /** Endereço informado pelo cliente na loja online (somente leitura). */
  deliveryAddress?: string | null;
  orderNumber?: number | null;
  source?: 'manual' | 'online';
  createdAt: string;
  /** Transiente: retornado por create/update quando a venda foi registrada automaticamente. */
  saleRegistered?: boolean;
}
export interface CreateOrderDTO {
  clientName: string;
  clientPhone?: string;
  recipeId?: string | null;
  recipeName: string;
  quantity: number;
  unitPrice: number;
  totalPrice: number;
  deliveryDate?: string | null;
  deliveryTime?: string;
  status: OrderStatus;
  paid?: boolean;
  paidAmount?: number;
  payments?: OrderPayment[];
  items?: OrderItem[];
  paymentMethod?: OrderPaymentMethod | null;
  changeFor?: number | null;
  notes?: string;
  /** Endereço de entrega (vazio = retirada). '' na edição limpa o endereço. */
  deliveryAddress?: string;
}

export interface PixPlanConfig {
  amountCents: number;
  priceLabel: string;
  copyPaste: string;
  qrImage: string;
}
export interface PixConfig {
  monthly: PixPlanConfig;
  annual: PixPlanConfig;
  masterMonthly?: PixPlanConfig;
  masterAnnual?: PixPlanConfig;
}
export interface PlanConfigPublic {
  freeRecipeLimit?: number;
  premiumPrice?: number;
  masterPrice?: number;
  pix?: PixConfig;
  webPixDynamic?: boolean;
}
export interface PixRequestStatus {
  mp_qr_code?: string;
  mp_qr_code_base64?: string;
  id: string;
  status: 'pending' | 'approved' | 'rejected' | 'expired';
  plan_label?: string;
  amount_cents?: number;
  plan_tier?: PlanTier;
  created_at: string;
  reviewed_at: string | null;
  alreadyExists?: boolean;
  automatic_confirmation?: boolean;
  legacy_monthly?: boolean;
}

/** Preview do upgrade Premium→Master (paga só a diferença). */
export interface UpgradePreview {
  eligible: boolean;
  diffCents?: number;
  masterCents?: number;
  premiumPaidCents?: number;
  isAnnual?: boolean;
  reason?: string;
}
export interface UpgradeRequest extends PixRequestStatus {
  diff_cents?: number;
  master_cents?: number;
  mp_qr_code?: string;
  mp_qr_code_base64?: string;
}

export type DiscountType = 'percent' | 'fixed';

export interface StoreProduct {
  id: string;
  name: string;
  description: string | null;
  photoUrl: string | null;
  publicPrice: number;
  available: boolean;
  recipeId?: string | null;
  discountType?: DiscountType | null;
  discountValue?: number | null;
  /** null = estoque ilimitado. */
  stock?: number | null;
  /** Categoria no cardápio (texto livre). null/vazio = sem categoria ("Outros"). */
  category?: string | null;
  sortOrder?: number;
  createdAt?: string;
  updatedAt?: string;
}
export interface CreateStoreProductDTO {
  name: string;
  description?: string | null;
  publicPrice: number;
  available?: boolean;
  recipeId?: string | null;
  photoUrl?: string | null;
  discountType?: DiscountType | null;
  discountValue?: number | null;
  stock?: number | null;
  category?: string | null;
}

export interface StoreAddon {
  id: string;
  name: string;
  price: number;
  available: boolean;
  sortOrder?: number;
  createdAt?: string;
  updatedAt?: string;
}

/** Histórico de preço de um ingrediente (uma entrada por compra registrada). */
export interface PriceEntry {
  id: string;
  ingredientId: string;
  price: number;
  purchaseQuantity: number;
  unit: string;
  purchaseUnitWeight?: number | null;
  recordedAt: string;
}

export interface SupportMessage {
  id: string;
  userId: string;
  senderType: 'user' | 'admin';
  message: string;
  imageUrl: string | null;
  readAt: string | null;
  createdAt: string;
}

export interface StoreBusinessHours {
  /** 0 = domingo ... 6 = sábado */
  dayOfWeek: number;
  closed: boolean;
  /** "HH:mm" */
  openTime: string;
  /** "HH:mm" */
  closeTime: string;
}

export interface MyStore {
  storeName: string;
  slug: string;
  active: boolean;
  acceptingOrders?: boolean;
  description: string | null;
  acceptsDelivery: boolean;
  acceptsPickup: boolean;
  minOrderValue: number | null;
  deliveryFee: number | null;
  coverImageUrl: string | null;
  logoUrl?: string | null;
  address: string | null;
  city?: string | null;
  /** Categoria da loja na vitrine (ex.: 'bolos', 'doces'). */
  category?: string | null;
  /** Formas de pagamento aceitas no checkout. */
  paymentMethods?: StorePaymentMethod[];
  /** Cartão fidelidade: a cada `loyaltyGoal` pedidos o cliente ganha `loyaltyReward`. */
  loyaltyEnabled?: boolean;
  loyaltyGoal?: number;
  loyaltyReward?: string | null;
  pixKey?: string | null;
  pixKeyType?: PixKeyType | null;
  pixReceiverName?: string | null;
  useBusinessHours?: boolean;
  businessHours?: StoreBusinessHours[];
  updatedAt?: string;
  products: StoreProduct[];
}

export type PixKeyType = 'cpf' | 'cnpj' | 'email' | 'phone' | 'random';
export type StorePaymentMethod = 'pix' | 'cash' | 'credit' | 'debit';

export interface StoreSettingsDTO {
  storeName?: string;
  description?: string | null;
  city?: string | null;
  address?: string | null;
  acceptsDelivery?: boolean;
  acceptsPickup?: boolean;
  minOrderValue?: number | null;
  deliveryFee?: number | null;
  pixKey?: string | null;
  pixKeyType?: PixKeyType | null;
  pixReceiverName?: string | null;
  useBusinessHours?: boolean;
  businessHours?: StoreBusinessHours[];
  coverImageUrl?: string | null;
  logoUrl?: string | null;
  category?: string | null;
  paymentMethods?: StorePaymentMethod[];
  loyaltyEnabled?: boolean;
  loyaltyGoal?: number;
  loyaltyReward?: string | null;
}

/* ── Despesas ──────────────────────────────────────────────────────────── */

export type ExpenseCostType = 'fixed' | 'variable';

export interface Expense {
  id: string;
  description: string;
  amount: number;
  category: string;
  costType: ExpenseCostType;
  isRecurring: boolean;
  recurrenceDay: number | null;
  expenseDate: string;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}
export interface CreateExpenseDTO {
  description: string;
  amount: number;
  category: string;
  costType: ExpenseCostType;
  isRecurring: boolean;
  recurrenceDay?: number | null;
  expenseDate: string;
  notes?: string | null;
}
export interface ExpenseSummary {
  totalExpenses: number;
  byCategory: { category: string; total: number }[];
}

export const EXPENSE_CATEGORIES: { key: string; label: string }[] = [
  { key: 'aluguel', label: 'Aluguel' },
  { key: 'energia', label: 'Energia' },
  { key: 'agua', label: 'Água' },
  { key: 'internet', label: 'Internet' },
  { key: 'embalagem', label: 'Embalagem' },
  { key: 'marketing', label: 'Marketing' },
  { key: 'transporte', label: 'Transporte' },
  { key: 'equipamento', label: 'Equipamento' },
  { key: 'funcionario', label: 'Funcionário' },
  { key: 'outros', label: 'Outros' },
];

/* ── Notas de compra ──────────────────────────────────────────────────── */

export type PurchasePaymentStatus = 'paid' | 'pending';
export interface PurchaseInvoiceItem {
  id: string;
  ingredientId: string;
  description: string;
  quantity: number;
  unit: Unit;
  total: number;
  updateIngredientPrice: boolean;
}
export interface PurchaseInvoice {
  id: string;
  supplier: string;
  documentNumber: string | null;
  purchaseDate: string;
  paymentMethod: string | null;
  paymentStatus: PurchasePaymentStatus;
  subtotal: number;
  discount: number;
  freight: number;
  total: number;
  notes: string | null;
  items: PurchaseInvoiceItem[];
  createdAt: string;
}
export interface CreatePurchaseInvoiceDTO {
  supplier: string;
  documentNumber?: string | null;
  purchaseDate: string;
  paymentMethod?: string | null;
  paymentStatus: PurchasePaymentStatus;
  discount?: number;
  freight?: number;
  notes?: string | null;
  items: Array<{
    ingredientId: string;
    description?: string;
    quantity: number;
    unit: Unit;
    total: number;
    updateIngredientPrice: boolean;
  }>;
}

/* ── Clientes ──────────────────────────────────────────────────────────── */

export interface Client {
  id: string;
  name: string;
  phone: string | null;
  email: string | null;
  /** Aniversário no formato "MM-DD" (sem ano). */
  birthday: string | null;
  address: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt?: string;
}
export interface CreateClientDTO {
  name: string;
  phone?: string | null;
  email?: string | null;
  birthday?: string | null;
  address?: string | null;
  notes?: string | null;
}

/* ── Estoque ───────────────────────────────────────────────────────────── */

export interface StockItem {
  ingredientId: string;
  /** Saldo atual na unidade base do ingrediente. */
  quantity: number;
  /** Estoque mínimo para alerta de reposição. */
  minQuantity: number;
  unit: string;
  updatedAt: string;
}
export interface StockMovement {
  id: string;
  ingredientId: string;
  /** 'in' reposição/entrada, 'out' baixa/venda, 'set' ajuste de inventário. */
  type: 'in' | 'out' | 'set';
  /** Magnitude do movimento (sempre positivo). */
  quantity: number;
  /** Saldo resultante após o movimento. */
  balance: number;
  reason: string | null;
  createdAt: string;
}

/* ── Endpoints ─────────────────────────────────────────────────────────── */

export const userApi = {
  createRecipeSlotCheckout: (returnUrl?: string) => req<{ url: string }>('/stripe/recipe-slot', { method: 'POST', body: JSON.stringify({ returnUrl }) }),
  getRecipeCapacity: () => req<{ limit: number }>('/stripe/recipe-capacity'),
  trackConversion: (event: 'blocked' | 'offer_viewed' | 'offer_clicked' | 'checkout_started', source: string, tier: 'premium' | 'master') => {
    if (!globalThis.crypto?.randomUUID) return;
    void req('/conversion-events', { method: 'POST', body: JSON.stringify({ event, source, tier, eventId: crypto.randomUUID() }) }).catch(() => {});
  },
  // Auth
  login: (email: string, password: string) =>
    req<{ user: AuthUser; token: string }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
  register: (companyName: string, email: string, password: string, phone: string, instagramHandle?: string) =>
    req<{ user: AuthUser; token: string }>('/auth/register', {
      method: 'POST',
      body: JSON.stringify({ companyName, email, password, phone, instagramHandle, platform: 'web' }),
    }),
  me: () => req<AuthUser>('/auth/me'),
  reportPresence: () => req<void>('/auth/presence', { method: 'POST' }),
  // SSO vindo do app mobile: troca um código de transferência de curta duração
  // por uma sessão real (token + usuário).
  webHandoffExchange: (code: string) =>
    req<{ user: AuthUser; token: string }>('/auth/web-handoff/exchange', {
      method: 'POST',
      body: JSON.stringify({ code }),
    }),
  forgotPassword: (email: string) =>
    req<unknown>('/auth/forgot-password', { method: 'POST', body: JSON.stringify({ email }) }),
  resetPassword: (email: string, code: string, newPassword: string) =>
    req<unknown>('/auth/reset-password', { method: 'POST', body: JSON.stringify({ email, code, newPassword }) }),
  deleteAccount: () => req<unknown>('/auth/account', { method: 'DELETE' }),
  changePassword: (currentPassword: string, newPassword: string) =>
    req<unknown>('/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),
  updateProfile: (data: { companyName?: string; instagramHandle?: string | null; phone?: string | null }) =>
    req<AuthUser>('/auth/profile', { method: 'PATCH', body: JSON.stringify(data) }),
  acceptLgpd: () => req<{ user: AuthUser }>('/auth/accept-lgpd', { method: 'POST' }),

  // Premium / PIX
  getPlanConfig: () => req<PlanConfigPublic>('/admin/settings/plans'),
  createPixRequest: (planLabel: string, amountCents: number, planTier: PlanTier = 'premium', couponCode?: string, manualConfirmation = false, cycle?: 'monthly' | 'annual') =>
    req<PixRequestStatus>(cycle ? '/pix/web/request' : '/pix/request', {
      method: 'POST',
      body: JSON.stringify({ planLabel, amountCents, planTier, cycle, ...(couponCode ? { couponCode } : {}), ...(manualConfirmation ? { manualConfirmation } : {}) }),
    }),
  /** Valida cupom de desconto; null se inválido/expirado. */
  validateCoupon: (code: string) =>
    req<{ discountPercent: number }>(`/admin/coupons/validate/${encodeURIComponent(code.trim().toUpperCase())}`)
      .then(r => (typeof r?.discountPercent === 'number' ? r : null))
      .catch(() => null),
  getPixSubscription: () => req<PixSubscription | null>('/pix/subscription'),
  subscribePix: (planLabel: string, amountCents: number, planTier: 'premium' | 'master', frequencyMonths = 1) =>
    req<PixSubscription>('/pix/subscription', { method: 'POST', body: JSON.stringify({ planLabel, amountCents, planTier, frequencyMonths }) }),
  cancelPixSubscription: () => req<unknown>('/pix/subscription', { method: 'DELETE' }),
  /** Portal do Stripe: trocar cartão, ver faturas e cancelar. */
  openStripePortal: (returnUrl: string) =>
    req<{ url: string }>('/stripe/portal', { method: 'POST', body: JSON.stringify({ returnUrl }) }),
  getPixStatus: () => req<PixRequestStatus | null>('/pix/status'),
  /** Checkout de cartão (Stripe). Volta para `returnUrl` com ?checkout=success|cancel. */
  createCardCheckout: (plan: 'monthly' | 'annual', tier: 'premium' | 'master', returnUrl: string) =>
    req<{ url: string }>('/stripe/create-checkout', { method: 'POST', body: JSON.stringify({ plan, tier, returnUrl }) }),
  getDiscountOffer: () => req<{ kind?: 'promo' | 'winback'; title?: string; discountPercent: number; expiresAt: string | null } | null>('/support/discount-offer'),
  previewUpgrade: () => req<UpgradePreview>('/pix/upgrade/preview'),
  upgradeToMaster: () => req<UpgradeRequest>('/pix/upgrade', { method: 'POST' }),

  // Loja online
  getMyStore: () => req<MyStore | null>('/store/my'),
  updateMyStore: (data: Partial<Pick<MyStore, 'active' | 'acceptingOrders'>>) =>
    req<MyStore>('/store/my', { method: 'PATCH', body: JSON.stringify(data) }),
  updateStoreSettings: (data: StoreSettingsDTO) =>
    req<Omit<MyStore, 'products'>>('/store/settings', { method: 'PUT', body: JSON.stringify(data) }),
  // Produtos da loja
  getStoreProducts: () => req<StoreProduct[]>('/store/products'),
  createStoreProduct: (data: CreateStoreProductDTO) =>
    req<StoreProduct>('/store/products', { method: 'POST', body: JSON.stringify(data) }),
  updateStoreProduct: (id: string, data: Partial<CreateStoreProductDTO>) =>
    req<StoreProduct>(`/store/products/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteStoreProduct: (id: string) => req<void>(`/store/products/${id}`, { method: 'DELETE' }),
  reorderStoreProducts: (orderedIds: string[]) =>
    req<StoreProduct[]>('/store/products/reorder', { method: 'PUT', body: JSON.stringify({ orderedIds }) }),
  // Adicionais da loja
  getStoreAddons: () => req<StoreAddon[]>('/store/addons'),
  createStoreAddon: (data: { name: string; price: number; available?: boolean }) =>
    req<StoreAddon>('/store/addons', { method: 'POST', body: JSON.stringify(data) }),
  updateStoreAddon: (id: string, data: Partial<{ name: string; price: number; available: boolean }>) =>
    req<StoreAddon>(`/store/addons/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteStoreAddon: (id: string) => req<void>(`/store/addons/${id}`, { method: 'DELETE' }),
  reorderStoreAddons: (orderedIds: string[]) =>
    req<StoreAddon[]>('/store/addons/reorder', { method: 'PUT', body: JSON.stringify({ orderedIds }) }),

  // Receitas
  listRecipes: () => req<Recipe[]>('/recipes'),
  productionPlan: (start: string, end: string) => req<ProductionPlan>(`/orders/production-plan?start=${encodeURIComponent(start)}&end=${encodeURIComponent(end)}`),
  getRecipe: (id: string) => req<Recipe>(`/recipes/${id}`),
  createRecipe: (data: CreateRecipeDTO) =>
    req<Recipe>('/recipes', { method: 'POST', body: JSON.stringify(data) }),
  updateRecipe: (id: string, data: Partial<CreateRecipeDTO>) =>
    req<Recipe>(`/recipes/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteRecipe: (id: string) => req<void>(`/recipes/${id}`, { method: 'DELETE' }),
  calculateRecipe: (id: string) =>
    req<CalculationResult>(`/recipes/${id}/calculate`, { method: 'POST' }),

  // Ingredientes
  listIngredients: () => req<Ingredient[]>('/ingredients'),
  createIngredient: (data: CreateIngredientDTO) =>
    req<Ingredient>('/ingredients', { method: 'POST', body: JSON.stringify(data) }),
  updateIngredient: (id: string, data: Partial<CreateIngredientDTO>) =>
    req<Ingredient>(`/ingredients/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteIngredient: (id: string) => req<void>(`/ingredients/${id}`, { method: 'DELETE' }),
  addPriceHistory: (id: string, entry: { price: number; purchaseQuantity: number; unit: string }) =>
    req<unknown>(`/ingredients/${id}/price-history`, { method: 'POST', body: JSON.stringify(entry) }),
  getPriceHistory: (id: string) => req<PriceEntry[]>(`/ingredients/${id}/price-history`),

  // Suporte (chat com a equipe)
  getSupportMessages: () => req<SupportMessage[]>('/support/messages'),
  sendSupportMessage: (message: string, imageUrl?: string | null) =>
    req<SupportMessage>('/support/messages', { method: 'POST', body: JSON.stringify({ message, imageUrl }) }),
  getSupportUnread: () => req<{ unreadCount: number }>('/support/unread'),
  getSupportTyping: () => req<{ typing: boolean }>('/support/typing'),

  // Pesquisa de satisfação exibida no painel inicial
  sendFeedback: (message: string, rating: number) =>
    req<unknown>('/admin/feedbacks', { method: 'POST', body: JSON.stringify({ message, rating }) }),

  // Vendas
  listSales: (period?: 'week' | 'month') =>
    req<Sale[]>(`/sales${period ? `?period=${period}` : ''}`),
  createSale: (data: CreateSaleDTO) =>
    req<Sale>('/sales', { method: 'POST', body: JSON.stringify(data) }),
  updateSale: (id: string, data: UpdateSaleDTO) =>
    req<Sale>(`/sales/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteSale: (id: string) => req<void>(`/sales/${id}`, { method: 'DELETE' }),

  // Temporadas
  listSeasons: () => req<Season[]>('/seasons'),
  /** Temporada vigente hoje (aplica o multiplicador no preço), ou null. */
  getActiveSeason: () => req<Season | null>('/seasons/active').catch(() => null),
  createSeason: (data: Omit<Season, 'id'>) =>
    req<Season>('/seasons', { method: 'POST', body: JSON.stringify(data) }),
  updateSeason: (id: string, data: Partial<Omit<Season, 'id'>>) =>
    req<Season>(`/seasons/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteSeason: (id: string) => req<void>(`/seasons/${id}`, { method: 'DELETE' }),

  // Encomendas
  listOrders: () => req<Order[]>('/orders'),
  createOrder: (data: CreateOrderDTO) =>
    req<Order>('/orders', { method: 'POST', body: JSON.stringify(data) }),
  updateOrder: (id: string, data: Partial<CreateOrderDTO>) =>
    req<Order>(`/orders/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteOrder: (id: string) => req<void>(`/orders/${id}`, { method: 'DELETE' }),

  // Estatísticas
  getStats: () => req<AppStats>('/stats'),

  // Caixa
  getCurrentCash: () => req<CashSession | null>('/cash/current'),
  openCash: (openingAmount: number, notes?: string) =>
    req<CashSession>('/cash/open', { method: 'POST', body: JSON.stringify({ openingAmount, notes }) }),
  closeCash: (countedAmount: number, notes?: string) =>
    req<CashSession>('/cash/close', { method: 'POST', body: JSON.stringify({ countedAmount, notes }) }),
  addCashMovement: (type: 'sangria' | 'suprimento', amount: number, reason?: string) =>
    req<CashSession>('/cash/movements', { method: 'POST', body: JSON.stringify({ type, amount, reason }) }),
  listCashSessions: () => req<CashSession[]>('/cash/sessions'),

  // Despesas
  listExpenses: (month?: string) =>
    req<Expense[]>(`/expenses${month ? `?month=${month}` : ''}`),
  getExpenseSummary: (month: string) =>
    req<ExpenseSummary>(`/expenses/summary?month=${month}`),
  createExpense: (data: CreateExpenseDTO) =>
    req<Expense>('/expenses', { method: 'POST', body: JSON.stringify(data) }),
  updateExpense: (id: string, data: Partial<CreateExpenseDTO>) =>
    req<Expense>(`/expenses/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteExpense: (id: string) => req<void>(`/expenses/${id}`, { method: 'DELETE' }),

  // Notas de compra (não entram como despesa operacional no DRE)
  listPurchases: (month?: string) =>
    req<PurchaseInvoice[]>(`/purchases${month ? `?month=${month}` : ''}`),
  createPurchase: (data: CreatePurchaseInvoiceDTO) =>
    req<PurchaseInvoice>('/purchases', { method: 'POST', body: JSON.stringify(data) }),

  // Clientes
  listClients: () => req<Client[]>('/clients'),
  createClient: (data: CreateClientDTO) =>
    req<Client>('/clients', { method: 'POST', body: JSON.stringify(data) }),
  updateClient: (id: string, data: Partial<CreateClientDTO>) =>
    req<Client>(`/clients/${id}`, { method: 'PUT', body: JSON.stringify(data) }),
  deleteClient: (id: string) => req<void>(`/clients/${id}`, { method: 'DELETE' }),

  // Estoque
  getStock: () => req<{ items: StockItem[]; movements: StockMovement[] }>('/stock'),
  setStockQuantity: (ingredientId: string, quantity: number, minQuantity: number, unit: string) =>
    req<StockItem>(`/stock/${ingredientId}`, { method: 'PUT', body: JSON.stringify({ quantity, minQuantity, unit }) }),
  addStockEntry: (ingredientId: string, quantity: number, unit: string, reason?: string) =>
    req<StockItem>(`/stock/${ingredientId}/entry`, { method: 'POST', body: JSON.stringify({ quantity, unit, reason }) }),
  deductStock: (items: { ingredientId: string; quantity: number; reason?: string }[]) =>
    req<{ lowStock: { ingredientId: string; balance: number; minQuantity: number }[] }>('/stock/deduct', {
      method: 'POST',
      body: JSON.stringify({ items }),
    }),
};

export { ApiError };

export { req as userRequest };
