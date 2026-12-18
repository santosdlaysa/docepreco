import { PreferencesSync } from '../components/PreferencesSync';
import { useOnlinePresence } from '../hooks/useOnlinePresence';
import React, { useState, useEffect, useRef } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, ActivityIndicator, Alert, Linking } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { NavigationContainer, NavigationContainerRef, useNavigationState } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { Ionicons } from '@expo/vector-icons';
import { MainTabParamList, PaywallTrigger, RootStackParamList } from './types';
import { HomeScreen } from '../screens/HomeScreen';
import { RecipesScreen } from '../screens/RecipesScreen';
import { IngredientsScreen } from '../screens/IngredientsScreen';
import { CreateRecipeScreen } from '../screens/CreateRecipeScreen';
import { RecipeDetailScreen } from '../screens/RecipeDetailScreen';
import { CreateIngredientScreen } from '../screens/CreateIngredientScreen';
import { SalesScreen } from '../screens/SalesScreen';
import { CreateSaleScreen } from '../screens/CreateSaleScreen';
import { LoginScreen } from '../screens/LoginScreen';
import { RegisterScreen } from '../screens/RegisterScreen';
import { ForgotPasswordScreen } from '../screens/ForgotPasswordScreen';
import { ProfileScreen } from '../screens/ProfileScreen';
import { ReferralScreen } from '../screens/ReferralScreen';
import { PrivacyPolicyScreen } from '../screens/PrivacyPolicyScreen';
import { OnboardingScreen, hasSeenOnboarding } from '../screens/OnboardingScreen';
import { PaywallScreen } from '../screens/PaywallScreen';
import { PremiumAdScreen } from '../screens/PremiumAdScreen';
import { OrdersScreen } from '../screens/OrdersScreen';
import { CreateOrderScreen } from '../screens/CreateOrderScreen';
import { ClientsScreen } from '../screens/ClientsScreen';
import { CreateClientScreen } from '../screens/CreateClientScreen';
import { ReportsScreen } from '../screens/ReportsScreen';
import { FinanceScreen } from '../screens/FinanceScreen';
import { FinancialAssistantScreen } from '../screens/FinancialAssistantScreen';
import { PurchasesScreen } from '../screens/PurchasesScreen';
import { CreatePurchaseScreen } from '../screens/CreatePurchaseScreen';
import { ExpensesScreen } from '../screens/ExpensesScreen';
import { CreateExpenseScreen } from '../screens/CreateExpenseScreen';
import { StockScreen } from '../screens/StockScreen';
import { ProductionScreen } from '../screens/ProductionScreen';
import { SalesTipsScreen } from '../screens/SalesTipsScreen';
import { PdfSettingsScreen } from '../screens/PdfSettingsScreen';
import { CurrencySettingsScreen } from '../screens/CurrencySettingsScreen';
import { MyPlanScreen } from '../screens/MyPlanScreen';
import { UnitSettingsScreen } from '../screens/UnitSettingsScreen';
import { IngredientPriceHistoryScreen } from '../screens/IngredientPriceHistoryScreen';
import { SeasonsScreen } from '../screens/SeasonsScreen';
import { CreateSeasonScreen } from '../screens/CreateSeasonScreen';
import { PricingTutorialScreen } from '../screens/PricingTutorialScreen';
import { RecipeTutorialScreen } from '../screens/RecipeTutorialScreen';
import { BeginnerGuideScreen, isGuideAvailable, resetGuide } from '../screens/BeginnerGuideScreen';
import { SupportChatScreen } from '../screens/SupportChatScreen';
import { PixPaymentScreen } from '../screens/PixPaymentScreen';
import { AnnounceBannerScreen } from '../screens/AnnounceBannerScreen';
import { AdminDashboardScreen } from '../screens/admin/AdminDashboardScreen';
import { AdminUsersScreen } from '../screens/admin/AdminUsersScreen';
import { AdminLogsScreen } from '../screens/admin/AdminLogsScreen';
import { AdminUserDetailScreen } from '../screens/admin/AdminUserDetailScreen';
import { AdminPixScreen } from '../screens/admin/AdminPixScreen';
import { AdminSupportScreen } from '../screens/admin/AdminSupportScreen';
import { AdminSupportChatScreen } from '../screens/admin/AdminSupportChatScreen';
import { AdminBannersScreen } from '../screens/admin/AdminBannersScreen';
import { AdminNotificationsScreen } from '../screens/admin/AdminNotificationsScreen';
import { AdminCouponsScreen } from '../screens/admin/AdminCouponsScreen';
import { AdminCheckinsScreen } from '../screens/admin/AdminCheckinsScreen';
import { StoreScreen } from '../screens/StoreScreen';
import { StoreProductFormScreen } from '../screens/StoreProductFormScreen';
import { StoreSettingsScreen } from '../screens/StoreSettingsScreen';
import { NotificationsScreen } from '../screens/NotificationsScreen';
import { tokenStorage } from '../../data/storage/tokenStorage';
import { companyLogoStorage } from '../../data/storage/companyLogoStorage';
import { impersonationStorage } from '../../data/storage/impersonationStorage';
import { authApi } from '../../data/api/authApi';
import { LgpdConsentModal } from '../components/LgpdConsentModal';
import { SatisfactionSurveyModal } from '../components/SatisfactionSurveyModal';
import { WhatsNewModal } from '../components/WhatsNewModal';
import { adminApi } from '../../data/api/adminApi';
import { AuthContext } from '../../context/AuthContext';
import { colors } from '../theme/colors';
import { setDemoMode, loadDemoMode } from '../../data/demo/demoMode';
import { identifyRevenueCatUser, logoutRevenueCatUser, setRevenueCatLocationAttributes } from '../../data/premium/revenueCat';
import { registerPushToken } from '../utils/notifications';
import { analytics } from '../../data/analytics/analytics';
import { NavigationState, PartialState } from '@react-navigation/native';

/** Nome da rota ativa mais profunda (ex.: Main → Recipes). */
function activeRouteName(state: NavigationState | PartialState<NavigationState> | undefined): string | undefined {
  let current: any = state;
  while (current?.routes?.length) {
    const route = current.routes[current.index ?? current.routes.length - 1];
    if (!route?.state) return route?.name;
    current = route.state;
  }
  return undefined;
}
import * as Notifications from 'expo-notifications';
import { requestAdConsent } from '../ads';
import { initializeMobileAds } from '../ads/initMobileAds';
import { usePremium } from '../context/PremiumContext';
import { setForceLogout } from '../../data/api/client';
import { storeApi } from '../../data/api/storeApi';

import { useSalesWidget } from '../hooks/useSalesWidget';

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<MainTabParamList>();

// Placeholder screen for the center "+" tab (never actually rendered)
const DummyScreen = () => null;

const ACTION_MAP: Record<string, { route: keyof RootStackParamList; icon: keyof typeof Ionicons.glyphMap; label: string }> = {
  Home:        { route: 'CreateSale',       icon: 'cart',    label: 'Nova venda' },
  Recipes:     { route: 'CreateRecipe',     icon: 'book',    label: 'Criar receita' },
  Ingredients: { route: 'CreateIngredient', icon: 'basket',  label: 'Adicionar ingrediente' },
  Sales:       { route: 'CreateSale',       icon: 'cart',    label: 'Nova venda' },
};

// CenterTabButton é renderizado DENTRO do Tab navigator,
// então useNavigationState aqui pega o estado correto do Tab.
function CenterTabButton({ onPress }: { onPress?: (e: any) => void }) {
  const activeTab = useNavigationState(s => s?.routes[s.index]?.name ?? 'Home');
  const action = ACTION_MAP[activeTab];

  return (
    <TouchableOpacity style={tabStyles.centerBtn} onPress={onPress} activeOpacity={0.8}
      accessibilityRole="button" accessibilityLabel={action?.label ?? 'Adicionar'}>
      <View style={tabStyles.centerBtnInner}>
        <Ionicons name="add" size={28} color={colors.primaryDark} />
      </View>
      {action && (
        <Text style={tabStyles.centerLabel} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.85}>Adicionar</Text>
      )}
    </TouchableOpacity>
  );
}

function TabNavigator() {
  const insets = useSafeAreaInsets();
  const bottomPadding = Math.max(insets.bottom, 4);

  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        tabBarIcon: ({ focused, color }) => {
          let iconName: keyof typeof Ionicons.glyphMap = 'home';
          if (route.name === 'Home') iconName = focused ? 'home' : 'home-outline';
          else if (route.name === 'Recipes') iconName = focused ? 'book' : 'book-outline';
          else if (route.name === 'Ingredients') iconName = focused ? 'basket' : 'basket-outline';
          else if (route.name === 'Sales') iconName = focused ? 'cart' : 'cart-outline';
          return <Ionicons name={iconName} size={25} color={color} />;
        },
        tabBarActiveTintColor: colors.primaryDark,
        tabBarInactiveTintColor: colors.surface,
        tabBarActiveBackgroundColor: colors.surface,
        tabBarLabelPosition: 'below-icon',
        tabBarIconStyle: { flex: 0, height: 36 },
        tabBarLabel: ({ color, children }) => (
          <Text
            style={[tabStyles.tabLabel, { color }]}
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
          >
            {children}
          </Text>
        ),
        tabBarItemStyle: {
          flex: 1,
          minWidth: 0,
          justifyContent: 'center',
          borderRadius: 16,
          marginHorizontal: 2,
          paddingHorizontal: 3,
          paddingVertical: 4,
        },
        tabBarStyle: {
          backgroundColor: colors.primary,
          borderTopWidth: 0,
          borderTopLeftRadius: 24,
          borderTopRightRadius: 24,
          paddingTop: 6,
          paddingHorizontal: 4,
          paddingBottom: bottomPadding,
          height: 64 + bottomPadding,
          shadowColor: colors.primaryDark,
          shadowOffset: { width: 0, height: -3 },
          shadowOpacity: 0.18,
          shadowRadius: 14,
          elevation: 12,
        },
        headerShown: false,
      })}
    >
      <Tab.Screen name="Home" component={HomeScreen} options={{ title: 'Início' }} />
      <Tab.Screen name="Recipes" component={RecipesScreen} options={{ title: 'Receitas' }} />
      <Tab.Screen
        name="AddAction"
        component={DummyScreen}
        options={{
          tabBarLabel: () => null,
          tabBarButton: (props) => <CenterTabButton onPress={props.onPress} />,
        }}
        listeners={({ navigation }) => ({
          tabPress: (e) => {
            e.preventDefault();
            // Usa getState() para ler o tab ativo no momento do toque
            const state = navigation.getState();
            const currentTab = state?.routes[state.index]?.name ?? 'Home';
            const destination = ACTION_MAP[currentTab]?.route ?? 'CreateSale';
            navigation.getParent()?.navigate(destination);
          },
        })}
      />
      <Tab.Screen name="Ingredients" component={IngredientsScreen} options={{ title: 'Ingredientes' }} />
      <Tab.Screen name="Sales" component={SalesScreen} options={{ title: 'Vendas' }} />
    </Tab.Navigator>
  );
}

// Barra fixa exibida enquanto o admin navega o app como outra empresa
function ImpersonationBanner({ company, onExit }: { company: string; onExit: () => void }) {
  const insets = useSafeAreaInsets();
  return (
    <View style={[bannerStyles.wrap, { paddingTop: insets.top + 6 }]}>
      <Ionicons name="eye" size={14} color="#fff" />
      <Text style={bannerStyles.text} numberOfLines={1}>
        Vendo como <Text style={{ fontWeight: '800' }}>{company}</Text>
      </Text>
      <TouchableOpacity onPress={onExit} style={bannerStyles.btn} activeOpacity={0.8}>
        <Text style={bannerStyles.btnText}>Voltar ao admin</Text>
      </TouchableOpacity>
    </View>
  );
}

const bannerStyles = StyleSheet.create({
  wrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    backgroundColor: '#7C3AED',
    paddingHorizontal: 14,
    paddingBottom: 8,
  },
  text: { flex: 1, color: '#fff', fontSize: 13, fontWeight: '600' },
  btn: { backgroundColor: 'rgba(255,255,255,0.22)', paddingHorizontal: 10, paddingVertical: 5, borderRadius: 12 },
  btnText: { color: '#fff', fontSize: 12, fontWeight: '700' },
});

const tabStyles = StyleSheet.create({
  tabLabel: {
    width: '100%',
    textAlign: 'center',
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '600',
    marginTop: 3,
  },
  centerBtn: {
    flex: 1,
    minWidth: 0,
    marginHorizontal: 2,
    paddingHorizontal: 3,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 3,
  },
  centerBtnInner: {
    width: 36,
    height: 36,
    borderRadius: 12,
    backgroundColor: colors.surface,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: colors.primaryDark,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 8,
  },
  centerLabel: {
    width: '100%',
    fontSize: 11,
    fontWeight: '600',
    color: colors.surface,
    textAlign: 'center',
    lineHeight: 14,
    paddingHorizontal: 2,
  },
});

export function AppNavigator() {
  const [authState, setAuthState] = useState<'loading' | 'auth' | 'app' | 'onboarding' | 'premiumAd' | 'beginnerGuide'>('loading');
  const [showRegister, setShowRegister] = useState(false);
  const [showForgotPassword, setShowForgotPassword] = useState(false);
  const [companyName, setCompanyName] = useState('');
  const [companyLogo, setCompanyLogoState] = useState<string | null>(null);
  const [demoMode, setDemoModeState] = useState(false);
  // Modo "ver como empresa": nome da empresa impersonada (null = sessão normal).
  // sessionKey força a remontagem do NavigationContainer ao trocar de sessão.
  const [impersonatedCompany, setImpersonatedCompany] = useState<string | null>(null);
  const [sessionKey, setSessionKey] = useState(0);
  // Aceite LGPD pendente (contas criadas antes do consentimento obrigatório).
  const [needsLgpd, setNeedsLgpd] = useState(false);
  const [lgpdChecked, setLgpdChecked] = useState(false);
  // null enquanto o storage ainda está sendo consultado; evita sobrepor o
  // convite de pesquisa ao modal de novidades.
  const [whatsNewVisible, setWhatsNewVisible] = useState<boolean | null>(null);
  const navigationRef = useRef<NavigationContainerRef<RootStackParamList>>(null);
  const pendingPaywall = useRef(false);
  const pendingSalesLink = useRef(false);
  const salesRequest = useRef(0);
  const openTodaySales = () => {
    pendingSalesLink.current = false;
    navigationRef.current?.navigate('Main', {
      screen: 'Sales',
      params: { todayRequest: ++salesRequest.current },
      initial: false,
    });
  };
  const pendingSubscriptionLink = useRef<PaywallTrigger | null>(null);
  const { reset: resetPremium, refresh: refreshPremium } = usePremium();

  useSalesWidget(authState === 'loading' ? 'loading' : (
    authState === 'app' && !demoMode && impersonatedCompany === null ? 'active' : 'hidden'
  ), sessionKey);
  const hasAuthenticatedScreen = authState === 'app' || authState === 'premiumAd' || authState === 'beginnerGuide';
  useOnlinePresence(hasAuthenticatedScreen && !demoMode && impersonatedCompany === null, sessionKey);

  // Guarda o destino enquanto a pessoa faz login ou conclui o onboarding.
  useEffect(() => {
    const openSubscription = (url: string | null) => {
      if (!url || !/^docepreco:\/\/assinar\/?(?:[?#].*)?$/i.test(url)) return;
      // Sem ?plano=master o link abre os planos em geral, não só o Master.
      const trigger: PaywallTrigger = /[?&]plano=master(?:[&#]|$)/i.test(url) ? { kind: 'master' } : { kind: 'manual' };
      if (navigationRef.current?.isReady()) {
        navigationRef.current.navigate('Paywall', { trigger });
      } else {
        pendingSubscriptionLink.current = trigger;
      }
    };
    const openLink = (url: string | null) => {
      if (url && /^docepreco:\/\/vendas\/?\?periodo=hoje(?:[&#].*)?$/i.test(url)) {
        if (navigationRef.current?.isReady()) openTodaySales();
        else pendingSalesLink.current = true;
        return;
      }
      openSubscription(url);
    };
    const listener = Linking.addEventListener('url', ({ url }) => openLink(url));
    void Linking.getInitialURL().then(openLink).catch(() => {});
    return () => listener.remove();
  }, []);

  useEffect(() => {
    initializeMobileAds();
    requestAdConsent();
  }, []);

  // Telas fora do NavigationContainer (onboarding, login, cadastro…). As telas
  // dentro dele são registradas pelo onReady/onStateChange.
  useEffect(() => {
    const outside: Partial<Record<typeof authState, string>> = {
      onboarding: 'Onboarding',
      premiumAd: 'PremiumAd',
      beginnerGuide: 'BeginnerGuide',
    };
    const name = authState === 'auth'
      ? (showForgotPassword ? 'ForgotPassword' : showRegister ? 'Register' : 'Login')
      : outside[authState];
    if (name) analytics.screen(name);
  }, [authState, showRegister, showForgotPassword]);

  useEffect(() => {
    (async () => {
      try {
        const isDemo = await loadDemoMode();
        const token = await tokenStorage.getToken();
        const savedLogo = await companyLogoStorage.get();
        if (savedLogo) setCompanyLogoState(savedLogo);
        if (token) {
          const user = await tokenStorage.getUser();
          const impersonating = await impersonationStorage.isActive();
          if (impersonating) setImpersonatedCompany(user?.companyName || 'empresa');
          setCompanyName(user?.companyName || '');
          setDemoModeState(isDemo);
          // Em impersonação não identifica o RevenueCat com o usuário-alvo
          // (senão compras/atributos do device do admin iriam para a conta dele)
          if (!isDemo && user?.id && !impersonating) {
            void identifyRevenueCatUser(user.id);
            void setRevenueCatLocationAttributes();
          }
          setAuthState('app');
        } else {
          const seen = await hasSeenOnboarding();
          setAuthState(seen ? 'auth' : 'onboarding');
        }
      } catch (error) {
        console.error('Erro na inicialização:', error);
        setAuthState('auth');
      }
    })();
  }, []);

  // Exige o aceite LGPD ao entrar no app se a conta ainda não consentiu.
  useEffect(() => {
    if (authState !== 'app' || demoMode) {
      setNeedsLgpd(false);
      setLgpdChecked(authState === 'app');
      return;
    }
    let active = true;
    setLgpdChecked(false);
    (async () => {
      // Não pede aceite durante impersonação (admin "vendo como" outro usuário).
      if (await impersonationStorage.isActive()) {
        if (active) setLgpdChecked(true);
        return;
      }
      try {
        const me = await authApi.me();
        if (active) setNeedsLgpd(!me.lgpdAcceptedAt);
      } catch {
        // offline/erro: não bloqueia o uso do app
      } finally {
        if (active) setLgpdChecked(true);
      }
    })();
    return () => { active = false; };
  }, [authState, demoMode]);

  const handleAcceptLgpd = async () => {
    try {
      await authApi.acceptLgpd();
      setNeedsLgpd(false);
    } catch {
      // mantém o modal aberto para nova tentativa
    }
  };

  // Carrega o nome da confeiteira do storage ao entrar no app (login/registro)
  useEffect(() => {
    if (authState === 'app') {
      if (!demoMode) {
        // Não registra o push token do device do admin na conta impersonada
        void impersonationStorage.isActive().then((active) => {
          if (!active) void registerPushToken();
        });
      }
      if (!companyName) {
        tokenStorage.getUser().then(user => {
          if (user?.companyName) {
            setCompanyName(user.companyName);
          }
        });
      }
    }
  }, [authState]);

  useEffect(() => {
    if (authState !== 'app') return;
    const sub = Notifications.addNotificationResponseReceivedListener(response => {
      const data = response.notification.request.content.data as Record<string, unknown>;
      if (data?.type === 'new_order') {
        navigationRef.current?.navigate('Store', { initialTab: 'orders' });
        return;
      }
      // Campanhas (Black Friday, win-back…) abrem a tela indicada no push.
      if (data?.screen === 'Paywall' || data?.screen === 'SupportChat') {
        navigationRef.current?.navigate(data.screen as never);
      }
    });
    const foregroundSub = Notifications.addNotificationReceivedListener(notification => {
      const data = notification.request.content.data as Record<string, unknown>;
      if (data?.type !== 'new_order') return;
      Alert.alert(
        '🛍️ Novo pedido recebido!',
        notification.request.content.body ?? 'Um cliente fez um pedido na sua loja.',
        [
          { text: 'Ver depois', style: 'cancel' },
          { text: 'Ver pedido', onPress: () => navigationRef.current?.navigate('Store', { initialTab: 'orders' }) },
        ]
      );
    });
    return () => {
      sub.remove();
      foregroundSub.remove();
    };
  }, [authState]);

  const handleSetCompanyLogo = async (logo: string | null) => {
    if (logo) {
      await companyLogoStorage.save(logo);
      const savedPath = await companyLogoStorage.get();
      setCompanyLogoState(savedPath ? `${savedPath}?t=${Date.now()}` : null);
    } else {
      await companyLogoStorage.remove();
      setCompanyLogoState(null);
    }
    // Sincroniza com o servidor: a foto de perfil também é a logo da loja
    // no marketplace (fire-and-forget; sem loja configurada o backend ignora).
    if (!demoMode) {
      storeApi.updateSettings({ logoUrl: logo }).catch(() => {});
    }
  };

  // Admin entra no app como o usuário-alvo: emite o token impersonado (ainda
  // autenticado como admin), guarda a sessão admin e ativa a sessão do alvo.
  const startImpersonation = async (userId: string) => {
    const { token, user } = await adminApi.impersonate(userId);
    const adminToken = await tokenStorage.getToken();
    const adminUser = await tokenStorage.getUser();
    if (!adminToken || !adminUser) throw new Error('Sessão admin não encontrada');
    await impersonationStorage.saveAdminSession(adminToken, adminUser);
    await tokenStorage.saveToken(token);
    await tokenStorage.saveUser(user);
    setCompanyName(user?.companyName || '');
    setCompanyLogoState(null);
    setImpersonatedCompany(user?.companyName || 'empresa');
    await refreshPremium();
    setSessionKey((k) => k + 1);
  };

  // Restaura a sessão admin guardada e sai do modo "ver como empresa"
  const stopImpersonation = async () => {
    const session = await impersonationStorage.getAdminSession();
    await impersonationStorage.clear();
    setImpersonatedCompany(null);
    if (!session) return;
    await tokenStorage.saveToken(session.token);
    await tokenStorage.saveUser(session.user);
    setCompanyName(session.user?.companyName || '');
    const savedLogo = await companyLogoStorage.get();
    setCompanyLogoState(savedLogo);
    await refreshPremium();
    setSessionKey((k) => k + 1);
  };

  const logout = async () => {
    // Em modo "ver como empresa", sair volta para a sessão admin em vez de deslogar
    if (await impersonationStorage.isActive()) {
      await stopImpersonation();
      return;
    }
    await setDemoMode(false);
    setDemoModeState(false);
    await authApi.logout();
    await logoutRevenueCatUser();
    resetPremium();
    setCompanyName('');
    setCompanyLogoState(null);
    setAuthState('auth');
  };

  useEffect(() => { setForceLogout(logout); }, []);

  const deleteAccount = async () => {
    // Proteção: impede o admin de excluir a conta do usuário sem querer
    if (await impersonationStorage.isActive()) {
      throw new Error('Você está no modo "ver como empresa". Volte ao admin antes de excluir uma conta.');
    }
    await authApi.deleteAccount();
    await setDemoMode(false);
    setDemoModeState(false);
    await logoutRevenueCatUser();
    resetPremium();
    setCompanyName('');
    setCompanyLogoState(null);
    await companyLogoStorage.remove();
    setAuthState('auth');
  };

  const goToRegister = async () => {
    // Em impersonação, apenas restaura a sessão admin (não desloga o admin)
    if (await impersonationStorage.isActive()) {
      await stopImpersonation();
      return;
    }
    await setDemoMode(false);
    setDemoModeState(false);
    await authApi.logout();
    await logoutRevenueCatUser();
    resetPremium();
    setCompanyName('');
    setCompanyLogoState(null);
    setShowRegister(true);
    setAuthState('auth');
  };

  const loginAsDemo = async () => {
    await setDemoMode(true);
    setDemoModeState(true);
    await tokenStorage.saveUser({
      id: 'demo',
      companyName: 'Demo User',
      email: 'review@demo.local',
      isPremium: false,
      premiumUntil: null,
      premiumPlatform: null,
    });
    await tokenStorage.saveToken('demo-token');
    setCompanyName('Demo User');
    setAuthState('app');
  };

  if (authState === 'loading') {
    return (
      <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.background }}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (authState === 'onboarding') {
    return <OnboardingScreen onDone={() => setAuthState('auth')} />;
  }

  const handleAuthSuccess = async () => {
    await refreshPremium();
    const user = await tokenStorage.getUser();
    if (user?.isPremium) {
      setAuthState('app');
    } else {
      setAuthState('premiumAd');
    }
  };

  const handleRegisterSuccess = async () => {
    await refreshPremium();
    // Quem acabou de se cadastrar vai direto para o guia em tela cheia. O
    // resetGuide limpa a marca de "dispensado" de um cadastro anterior no mesmo
    // aparelho; ao concluir ou pular, o guia continua acessível pelo banner
    // "Primeiros passos" na dashboard.
    await resetGuide();
    setAuthState('beginnerGuide');
  };

  if (authState === 'auth') {
    if (showForgotPassword) {
      return (
        <ForgotPasswordScreen
          onBack={() => setShowForgotPassword(false)}
        />
      );
    }
    if (showRegister) {
      return (
        <RegisterScreen
          onRegister={() => void handleRegisterSuccess()}
          onGoToLogin={() => setShowRegister(false)}
        />
      );
    }
    return (
      <LoginScreen
        onLogin={() => handleAuthSuccess()}
        onGoToRegister={() => setShowRegister(true)}
        onGoToForgotPassword={() => setShowForgotPassword(true)}
        onSocialLogin={(isNew) => isNew ? handleRegisterSuccess() : handleAuthSuccess()}
      />
    );
  }

  if (authState === 'beginnerGuide') {
    return (
      <AuthContext.Provider value={{ logout, deleteAccount, goToRegister, companyName, isDemoMode: demoMode, companyLogo, setCompanyLogo: handleSetCompanyLogo, impersonatedCompany, startImpersonation, stopImpersonation }}>
        <NavigationContainer onStateChange={(state) => analytics.screen(activeRouteName(state))}>
          <Stack.Navigator screenOptions={{ headerShown: false }}>
            <Stack.Screen name="BeginnerGuide">
              {() => (
                <BeginnerGuideScreen onComplete={() => {
                  AsyncStorage.setItem('@docepreco_beginner_guide_dismissed', 'true').catch(() => {});
                  setAuthState('app');
                }} />
              )}
            </Stack.Screen>
            <Stack.Screen name="CreateIngredient" component={CreateIngredientScreen} />
            <Stack.Screen name="CreateRecipe" component={CreateRecipeScreen} />
            <Stack.Screen name="Recipes" component={RecipesScreen} />
            <Stack.Screen name="RecipeDetail" component={RecipeDetailScreen} />
            <Stack.Screen
              name="Paywall"
              component={PaywallScreen}
              options={{ presentation: 'modal', animation: 'slide_from_bottom' }}
            />
            <Stack.Screen
              name="PixPayment"
              component={PixPaymentScreen}
              options={{ presentation: 'modal', animation: 'slide_from_bottom' }}
            />
          </Stack.Navigator>
        </NavigationContainer>
      </AuthContext.Provider>
    );
  }

  if (authState === 'premiumAd') {
    return (
      <PremiumAdScreen
        onViewPlans={() => {
          pendingPaywall.current = true;
          setAuthState('app');
        }}
        onSkip={() => setAuthState('app')}
      />
    );
  }

  return (
    <AuthContext.Provider value={{ logout, deleteAccount, goToRegister, companyName, isDemoMode: demoMode, companyLogo, setCompanyLogo: handleSetCompanyLogo, impersonatedCompany, startImpersonation, stopImpersonation }}>
      <View style={{ flex: 1 }}>
      {/* Preferências da conta (moeda, unidades, PDF) iguais às da web */}
      <PreferencesSync key={`prefs-${sessionKey}`} />
      {impersonatedCompany !== null && (
        <ImpersonationBanner company={impersonatedCompany} onExit={() => void stopImpersonation()} />
      )}
      <NavigationContainer
        key={`nav-${sessionKey}`}
        ref={navigationRef}
        onStateChange={(state) => analytics.screen(activeRouteName(state))}
        onReady={() => {
          analytics.screen(navigationRef.current?.getCurrentRoute()?.name);
          if (pendingSalesLink.current) {
            pendingPaywall.current = false;
            openTodaySales();
            return;
          }
          if (pendingSubscriptionLink.current) {
            const trigger = pendingSubscriptionLink.current;
            pendingSubscriptionLink.current = null;
            pendingPaywall.current = false;
            navigationRef.current?.navigate('Paywall', { trigger });
            return;
          }
          if (pendingPaywall.current) {
            pendingPaywall.current = false;
            navigationRef.current?.navigate('Paywall');
          }
        }}
      >
        <Stack.Navigator screenOptions={{ headerShown: false }}>
          <Stack.Screen name="Main" component={TabNavigator} />
          <Stack.Screen name="Recipes" component={RecipesScreen} />
          <Stack.Screen name="RecipeDetail" component={RecipeDetailScreen} />
          <Stack.Screen name="CreateRecipe" component={CreateRecipeScreen} />
          <Stack.Screen name="EditRecipe" component={CreateRecipeScreen} />
          <Stack.Screen name="Ingredients" component={IngredientsScreen} />
          <Stack.Screen name="CreateIngredient" component={CreateIngredientScreen} />
          <Stack.Screen name="EditIngredient" component={CreateIngredientScreen} />
          <Stack.Screen name="CreateSale" component={CreateSaleScreen} />
          <Stack.Screen name="Profile" component={ProfileScreen} />
          <Stack.Screen name="Referral" component={ReferralScreen} />
          <Stack.Screen name="PrivacyPolicy" component={PrivacyPolicyScreen} />
          <Stack.Screen name="Orders" component={OrdersScreen} />
          <Stack.Screen name="CreateOrder" component={CreateOrderScreen} />
          <Stack.Screen name="EditOrder" component={CreateOrderScreen} />
          <Stack.Screen name="Clients" component={ClientsScreen} />
          <Stack.Screen name="CreateClient" component={CreateClientScreen} />
          <Stack.Screen name="EditClient" component={CreateClientScreen} />
          <Stack.Screen name="Reports" component={ReportsScreen} />
          <Stack.Screen name="Finance" component={FinanceScreen} />
          <Stack.Screen name="FinancialAssistant" component={FinancialAssistantScreen} />
          <Stack.Screen name="Purchases" component={PurchasesScreen} />
          <Stack.Screen name="CreatePurchase" component={CreatePurchaseScreen} />
          <Stack.Screen name="Expenses" component={ExpensesScreen} />
          <Stack.Screen name="CreateExpense" component={CreateExpenseScreen} />
          <Stack.Screen name="Stock" component={StockScreen} />
          <Stack.Screen name="Production" component={ProductionScreen} />
          <Stack.Screen name="SalesTips" component={SalesTipsScreen} />
          <Stack.Screen name="PdfSettings" component={PdfSettingsScreen} />
          <Stack.Screen name="CurrencySettings" component={CurrencySettingsScreen} />
          <Stack.Screen name="MyPlan" component={MyPlanScreen} />
          <Stack.Screen name="UnitSettings" component={UnitSettingsScreen} />
          <Stack.Screen name="IngredientPriceHistory" component={IngredientPriceHistoryScreen} />
          <Stack.Screen name="PricingTutorial" component={PricingTutorialScreen} />
          <Stack.Screen name="RecipeTutorial" component={RecipeTutorialScreen} />
          <Stack.Screen name="Seasons" component={SeasonsScreen} />
          <Stack.Screen name="CreateSeason" component={CreateSeasonScreen} />
          <Stack.Screen name="EditSeason" component={CreateSeasonScreen} />
          <Stack.Screen name="BeginnerGuide" component={BeginnerGuideScreen} />
          <Stack.Screen name="SupportChat" component={SupportChatScreen} />
          <Stack.Screen name="AdminDashboard">
            {({ navigation: nav }) => (
              <AdminDashboardScreen
                onLogout={() => nav.popToTop()}
              />
            )}
          </Stack.Screen>
          <Stack.Screen name="AdminUsers" component={AdminUsersScreen} />
          <Stack.Screen name="AdminLogs" component={AdminLogsScreen} />
          <Stack.Screen name="AdminUserDetail" component={AdminUserDetailScreen} />
          <Stack.Screen name="AdminPix" component={AdminPixScreen} />
          <Stack.Screen name="AdminSupport" component={AdminSupportScreen} />
          <Stack.Screen name="AdminSupportChat" component={AdminSupportChatScreen} />
          <Stack.Screen name="AdminBanners" component={AdminBannersScreen} />
          <Stack.Screen name="AdminNotifications" component={AdminNotificationsScreen} />
          <Stack.Screen name="AdminCoupons" component={AdminCouponsScreen} />
          <Stack.Screen name="AdminCheckins" component={AdminCheckinsScreen} />
          <Stack.Screen name="Store" component={StoreScreen} />
          <Stack.Screen name="StoreProductForm" component={StoreProductFormScreen} />
          <Stack.Screen name="StoreSettings" component={StoreSettingsScreen} />
          <Stack.Screen name="Notifications" component={NotificationsScreen} />
          <Stack.Screen
            name="Paywall"
            component={PaywallScreen}
            options={{ presentation: 'modal', animation: 'slide_from_bottom' }}
          />
          <Stack.Screen
            name="PixPayment"
            component={PixPaymentScreen}
            options={{ presentation: 'modal', animation: 'slide_from_bottom' }}
          />
          <Stack.Screen
            name="AnnounceBanner"
            component={AnnounceBannerScreen}
            options={{ presentation: 'modal', animation: 'slide_from_bottom' }}
          />
        </Stack.Navigator>
      </NavigationContainer>
      <LgpdConsentModal visible={needsLgpd} required onClose={() => {}} onAccept={handleAcceptLgpd} />
      <WhatsNewModal
        enabled={lgpdChecked && !needsLgpd && !demoMode && impersonatedCompany === null}
        onVisibleChange={setWhatsNewVisible}
        onExplore={() => navigationRef.current?.navigate('FinancialAssistant')}
      />
      <SatisfactionSurveyModal
        enabled={lgpdChecked && !needsLgpd && !demoMode && impersonatedCompany === null && whatsNewVisible === false}
      />
      </View>
    </AuthContext.Provider>
  );
}
