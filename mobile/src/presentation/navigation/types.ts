import { PremiumFeature, LimitedFeature } from '../premium/limits';
import type { NavigatorScreenParams } from '@react-navigation/native';
import { Sale } from '../../domain/entities/Sale';
import type { AdminStackParamList } from '../screens/admin/types';

export type PaywallTrigger =
  | { kind: 'limit'; feature: LimitedFeature; current: number; limit?: number; blocked?: boolean }
  | { kind: 'feature'; feature: PremiumFeature }
  | { kind: 'master'; feature?: string }
  | { kind: 'activation'; feature: 'first_recipe' }
  | { kind: 'manual' };

export type MainTabParamList = {
  Home: undefined;
  Recipes: undefined;
  AddAction: undefined;
  Ingredients: undefined;
  Sales: { todayRequest?: number } | undefined;
};

export type RootStackParamList = {
  Main: NavigatorScreenParams<MainTabParamList> | undefined;
  Recipes: undefined;
  RecipeDetail: { recipeId: string; firstRecipe?: boolean };
  /** asBase: nova receita já vem como receita-base (aberta pela aba Bases). */
  CreateRecipe: { asBase?: boolean } | undefined;
  EditRecipe: { recipeId: string };
  Ingredients: undefined;
  CreateIngredient: { returnToRecipe?: boolean } | undefined;
  EditIngredient: { ingredientId: string };
  Sales: undefined;
  /** Sem parâmetro cria uma venda; com `sale` edita a venda existente. */
  CreateSale: { sale?: Sale } | undefined;
  Profile: undefined;
  Referral: undefined;
  PrivacyPolicy: undefined;
  Paywall: { trigger?: PaywallTrigger } | undefined;
  PixPayment: { plan?: 'monthly' | 'annual'; tier?: 'premium' | 'master'; upgrade?: boolean; diffCents?: number } | undefined;
  Orders: { initialFilter?: 'online' } | undefined;
  CreateOrder: undefined;
  EditOrder: { orderId: string };
  Clients: undefined;
  CreateClient: undefined;
  EditClient: { clientId: string };
  Reports: undefined;
  Finance: undefined;
  FinancialAssistant: undefined;
  Purchases: undefined;
  CreatePurchase: undefined;
  Expenses: undefined;
  CreateExpense: Record<string, never>;
  Stock: undefined;
  Production: undefined;
  SalesTips: undefined;
  PdfSettings: undefined;
  CurrencySettings: undefined;
  UnitSettings: undefined;
  IngredientPriceHistory: { ingredientId: string; ingredientName: string };
  Seasons: undefined;
  CreateSeason: undefined;
  EditSeason: { seasonId: string };
  BeginnerGuide: undefined;
  SupportChat: undefined;
  MyPlan: undefined;
  AdminDashboard: undefined;
  AdminUsers: AdminStackParamList['AdminUsers'];
  AdminLogs: undefined;
  AdminUserDetail: { userId: string };
  AdminPix: undefined;
  AdminSupport: undefined;
  AdminSupportChat: { userId: string; companyName: string };
  AdminBanners: undefined;
  AdminNotifications: undefined;
  AdminCoupons: undefined;
  AdminCheckins: undefined;
  PricingTutorial: undefined;
  RecipeTutorial: undefined;
  Store: { initialTab?: 'catalog' | 'orders' | 'settings' } | undefined;
  StoreProductForm: { productId?: string } | undefined;
  StoreSettings: undefined;
  AnnounceBanner: undefined;
  Notifications: undefined;
};
