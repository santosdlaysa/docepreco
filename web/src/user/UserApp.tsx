import { useState, useEffect } from 'react';
import {
  Cake,
  LayoutDashboard,
  ChefHat,
  Package,
  ShoppingCart,
  ClipboardList,
  CookingPot,
  Wallet,
  CalendarRange,
  User,
  Store,
  PieChart,
  Receipt,
  FileText,
  Boxes,
  Users,
  Lightbulb,
  LogOut,
  Menu,
  X,
  Moon,
  Sun,
  Loader2,
  Gift,
  Megaphone,
  MessageCircle,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Lock, Headset } from 'lucide-react';
import { DemoBanner, DemoBlockedModal } from './demo/DemoUi';
import { UserAuthProvider, useAuth } from './UserAuthContext';
import { UserLoginPage } from './UserLoginPage';
import { userApi, effectiveTier } from './userApi';
import { PAGE_REQUIREMENT, tierSatisfies, TIER_META } from './plan';
import { Paywall } from './pages/Paywall';
import { LgpdModal } from './lgpd';
import { slugify } from './format';
import { useToast, ToastContainer, PageTransition } from '../components';
import { RecipesPage } from './pages/RecipesPage';
import { IngredientsPage } from './pages/IngredientsPage';
import { SalesPage } from './pages/SalesPage';
import { OrdersPage } from './pages/OrdersPage';
import { ProductionPage } from './pages/ProductionPage';
import { CashPage } from './pages/CashPage';
import { SeasonsPage } from './pages/SeasonsPage';
import { ReportsPage } from './pages/ReportsPage';
import { ProfilePage } from './pages/ProfilePage';
import { StorePage } from './pages/StorePage';
import { FinancePage } from './pages/FinancePage';
import { FinancialAssistantPage } from './pages/FinancialAssistantPage';
import { ExpensesPage } from './pages/ExpensesPage';
import { PurchasesPage } from './pages/PurchasesPage';
import { StockPage } from './pages/StockPage';
import { ClientsPage } from './pages/ClientsPage';
import { SalesTipsPage } from './pages/SalesTipsPage';
import { SupportPage } from './pages/SupportPage';
import { ReferralPage } from './pages/ReferralPage';
import { AnnounceBannerPage } from './pages/AnnounceBannerPage';
import { NotificationsBell } from './NotificationsBell';
import { BeginnerGuide, SponsoredCarousel } from './HomeExtras';
import { SubscriptionExpiringModal, SatisfactionSurveyModal } from './EngagementModals';
import { DailyCheckin } from './DailyCheckin';
import { SubscribeModal } from './SubscribeModal';
import { pullPreferences } from './prefsSync';

type Page =
  | 'reports' | 'recipes' | 'ingredients' | 'sales' | 'orders' | 'production'
  | 'cash' | 'seasons' | 'store' | 'profile' | 'finance' | 'purchases' | 'expenses' | 'stock'
  | 'clients' | 'tips' | 'support' | 'referral' | 'announce' | 'financialAssistant';

// Rótulos traduzidos na renderização: t(`nav.${id}`) no namespace 'app'.
const NAV: { id: Page; icon: LucideIcon }[] = [
  { id: 'cash', icon: Wallet },
  { id: 'reports', icon: LayoutDashboard },
  { id: 'finance', icon: PieChart },
  { id: 'financialAssistant', icon: MessageCircle },
  { id: 'purchases', icon: FileText },
  { id: 'expenses', icon: Receipt },
  { id: 'recipes', icon: ChefHat },
  { id: 'ingredients', icon: Package },
  { id: 'stock', icon: Boxes },
  { id: 'sales', icon: ShoppingCart },
  { id: 'orders', icon: ClipboardList },
  { id: 'production', icon: CookingPot },
  { id: 'clients', icon: Users },
  { id: 'store', icon: Store },
  { id: 'seasons', icon: CalendarRange },
  { id: 'tips', icon: Lightbulb },
  { id: 'referral', icon: Gift },
  { id: 'announce', icon: Megaphone },
  { id: 'support', icon: Headset },
  { id: 'profile', icon: User },
];

function useDarkMode() {
  const [dark, setDark] = useState(() => {
    const stored = localStorage.getItem('theme');
    if (stored === 'dark') return true;
    if (stored === 'light') return false;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });
  useEffect(() => {
    const root = document.documentElement;
    if (dark) root.classList.add('dark');
    else root.classList.remove('dark');
    localStorage.setItem('theme', dark ? 'dark' : 'light');
  }, [dark]);
  return { dark, toggle: () => setDark(d => !d) };
}

function Shell() {
  const { user, loading, logout, setUser, isDemo, leaveDemo } = useAuth();
  const [page, setPage] = useState<Page>('reports');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  // Renovação aberta pelo aviso de assinatura vencendo.
  const [renewOpen, setRenewOpen] = useState(false);
  const [expiringVisible, setExpiringVisible] = useState(false);
  const [checkinVisible, setCheckinVisible] = useState(false);
  const { toasts, toast, removeToast } = useToast();
  const { dark, toggle: toggleDark } = useDarkMode();
  const routerNavigate = useNavigate();
  const { t } = useTranslation('app');

  // Preferências da conta (moeda, unidades, idioma, PDF): aplica as salvas no
  // app/outro navegador; recarrega uma vez se algo mudou.
  const userId = user?.id;
  useEffect(() => {
    if (!userId || isDemo) return;
    let sending = false;
    const sendPresence = () => {
      if (document.visibilityState !== 'visible' || sending) return;
      sending = true;
      void userApi.reportPresence().catch(() => {}).finally(() => { sending = false; });
    };

    sendPresence();
    const timer = window.setInterval(sendPresence, 20_000);
    document.addEventListener('visibilitychange', sendPresence);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', sendPresence);
    };
  }, [userId, isDemo]);

  useEffect(() => {
    if (!userId) return;
    void pullPreferences(userId).then(changed => { if (changed) window.location.reload(); });
  }, [userId]);

  // Volta do checkout de cartão (Stripe): o webhook libera o plano em alguns
  // segundos, então confere algumas vezes antes de desistir.
  const hasUser = !!user;
  useEffect(() => {
    if (!hasUser) return;
    const params = new URLSearchParams(window.location.search);
    const checkout = params.get('checkout');
    if (!checkout) return;
    params.delete('checkout');
    params.delete('session_id');
    const qs = params.toString();
    window.history.replaceState(window.history.state, '', window.location.pathname + (qs ? `?${qs}` : ''));
    if (checkout !== 'success') {
      toast(t('checkout.cancelled'));
      return;
    }
    let active = true;
    (async () => {
      toast(t('checkout.confirming'));
      for (let i = 0; i < 8 && active; i++) {
        try {
          const me = await userApi.me();
          if (effectiveTier(me) !== 'free') {
            if (active) { setUser(me); toast.success(t('checkout.confirmed')); }
            return;
          }
        } catch { /* tenta de novo */ }
        await new Promise(r => setTimeout(r, 2500));
      }
      if (active) toast.warning(t('checkout.pending'));
    })();
    return () => { active = false; };
  }, [hasUser]); // eslint-disable-line react-hooks/exhaustive-deps

  // Reflete o nome da confeitaria logada na URL (ex.: /app/doces-da-marina)
  useEffect(() => {
    if (user) {
      const target = `/app/${slugify(user.companyName)}`;
      if (window.location.pathname !== target) {
        routerNavigate(target, { replace: true });
      }
    }
  }, [user, routerNavigate]);

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-gray-50 dark:bg-gray-900">
        <Loader2 size={28} className="animate-spin-slow text-primary-500" />
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <UserLoginPage />
        <ToastContainer toasts={toasts} onRemove={removeToast} />
      </>
    );
  }

  const tier = effectiveTier(user);

  const navigate = (p: Page) => {
    setPage(p);
    setSidebarOpen(false);
  };

  const sidebarContent = (
    <>
      <div className="p-5 border-b border-gray-100 dark:border-gray-700 bg-gradient-to-br from-primary-50 to-white dark:from-gray-800 dark:to-gray-800">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-primary-500 flex items-center justify-center shadow-sm">
            <Cake size={18} className="text-white" />
          </div>
          <div className="min-w-0">
            <p className="font-bold text-gray-900 dark:text-white text-sm tracking-tight">Doce Preço</p>
            <p className="text-[11px] text-gray-400 font-medium truncate">{user.companyName}</p>
          </div>
        </div>
      </div>

      <nav className="flex-1 p-3 space-y-0.5 overflow-y-auto">
        {NAV.map(n => {
          const Icon = n.icon;
          const active = page === n.id;
          const req = PAGE_REQUIREMENT[n.id];
          const locked = req && !tierSatisfies(tier, req);
          return (
            <button
              key={n.id}
              onClick={() => navigate(n.id)}
              className={`w-full flex items-center gap-2.5 px-3 py-2 rounded-lg text-[13px] font-medium transition-all text-left relative ${
                n.id === 'financialAssistant'
                  ? 'bg-primary-700 hover:bg-primary-800 text-white font-bold py-3 mb-2'
                  : active
                  ? 'bg-primary-50 dark:bg-primary-900/30 text-primary-700 dark:text-primary-300'
                  : 'text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700'
              }`}
            >
              {active && <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-5 bg-primary-500 rounded-r-full" />}
              <Icon size={n.id === 'financialAssistant' ? 20 : 16} className={n.id === 'financialAssistant' ? 'text-white' : active ? 'text-primary-500' : 'text-gray-400 dark:text-gray-500'} />
              <span className="flex-1">{t(`nav.${n.id}`)}</span>
              {locked && (
                <span
                  className={`inline-flex items-center justify-center w-4 h-4 rounded-full ${TIER_META[req].bg}`}
                  title={t('lockedFeature', { tier: TIER_META[req].label })}
                >
                  <Lock size={10} className={TIER_META[req].color} />
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="p-3 border-t border-gray-100 dark:border-gray-700">
        <button
          onClick={() => { logout(); routerNavigate('/', { replace: true }); }}
          className="w-full flex items-center gap-2.5 px-3 py-2.5 rounded-lg text-sm font-medium text-gray-500 dark:text-gray-400 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
        >
          <LogOut size={18} className="text-gray-400" />
          {t('logout')}
        </button>
      </div>
    </>
  );

  return (
    <div className="min-h-screen bg-gray-50 dark:bg-gray-900 flex">
      <aside className="hidden md:flex w-56 bg-white dark:bg-gray-800 border-r border-gray-200 dark:border-gray-700 flex-col">
        {sidebarContent}
      </aside>

      {sidebarOpen && (
        <div className="fixed inset-0 bg-black/40 z-40 md:hidden animate-fade-in" onClick={() => setSidebarOpen(false)} />
      )}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 bg-white dark:bg-gray-800 border-r border-gray-200 dark:border-gray-700 flex flex-col transform transition-transform duration-200 md:hidden ${
          sidebarOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="absolute top-4 right-4">
          <button onClick={() => setSidebarOpen(false)} className="text-gray-400 hover:text-gray-600 dark:hover:text-gray-300">
            <X size={20} />
          </button>
        </div>
        {sidebarContent}
      </aside>

      <main className="flex-1 min-w-0 overflow-y-auto">
        {isDemo && <DemoBanner onCreateAccount={() => leaveDemo(true)} onExit={() => leaveDemo(false)} />}
        <div className="md:hidden flex items-center gap-3 p-4 bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700 sticky top-0 z-30">
          <button onClick={() => setSidebarOpen(true)} className="text-gray-600 dark:text-gray-300">
            <Menu size={22} />
          </button>
          <div className="flex items-center gap-2 flex-1">
            <div className="w-7 h-7 rounded-md bg-primary-500 flex items-center justify-center">
              <Cake size={14} className="text-white" />
            </div>
            <p className="font-bold text-gray-900 dark:text-white text-sm">Doce Preço</p>
          </div>
          <NotificationsBell tier={tier} onNavigate={navigate} />
          <ThemeToggle dark={dark} toggle={toggleDark} />
        </div>

        <div className="hidden md:flex items-center justify-end gap-1 px-6 pt-4">
          <NotificationsBell tier={tier} onNavigate={navigate} />
          <ThemeToggle dark={dark} toggle={toggleDark} />
        </div>

        <div className="p-4 pb-24 md:px-6 md:pb-24 md:pt-2">
          <PageTransition pageKey={page}>
            {(() => {
              const req = PAGE_REQUIREMENT[page];
              if (req && !tierSatisfies(tier, req)) {
                const nav = NAV.find(n => n.id === page);
                return <Paywall featureKey={page} required={req} featureLabel={nav ? t(`nav.${nav.id}`) : ''} featureIcon={nav?.icon} toast={toast} />;
              }
              return (
                <>
                  {page === 'reports' && (
                    <>
                      {!!user.lgpdAcceptedAt && <DailyCheckin onVisibleChange={setCheckinVisible} />}
                      <BeginnerGuide onNavigate={navigate} />
                      <SponsoredCarousel onAnnounce={() => navigate('announce')} />
                      <ReportsPage toast={toast} />
                    </>
                  )}
                  {page === 'finance' && <FinancePage toast={toast} />}
                  {page === 'financialAssistant' && <FinancialAssistantPage />}
                  {page === 'purchases' && <PurchasesPage toast={toast} />}
                  {page === 'expenses' && <ExpensesPage toast={toast} />}
                  {page === 'recipes' && <RecipesPage toast={toast} />}
                  {page === 'ingredients' && <IngredientsPage toast={toast} />}
                  {page === 'stock' && <StockPage toast={toast} />}
                  {page === 'sales' && <SalesPage toast={toast} />}
                  {page === 'orders' && <OrdersPage toast={toast} />}
                  {page === 'production' && <ProductionPage toast={toast} />}
                  {page === 'clients' && <ClientsPage toast={toast} />}
                  {page === 'store' && <StorePage toast={toast} />}
                  {page === 'cash' && <CashPage toast={toast} />}
                  {page === 'seasons' && <SeasonsPage toast={toast} />}
                  {page === 'tips' && <SalesTipsPage toast={toast} />}
                  {page === 'support' && <SupportPage toast={toast} />}
                  {page === 'profile' && <ProfilePage toast={toast} />}
                  {page === 'referral' && <ReferralPage toast={toast} />}
                  {page === 'announce' && <AnnounceBannerPage toast={toast} onDone={() => navigate('reports')} />}
                </>
              );
            })()}
          </PageTransition>
        </div>
      </main>

      <ToastContainer toasts={toasts} onRemove={removeToast} />
      {isDemo && <DemoBlockedModal onCreateAccount={() => leaveDemo(true)} />}

      {/* Assinatura vencendo (≤ 3 dias, 1x/dia) e pesquisa de satisfação — iguais ao app. */}
      <SubscriptionExpiringModal
        enabled={!!user.lgpdAcceptedAt && tier !== 'free'}
        premiumUntil={user.premiumUntil}
        onRenew={() => setRenewOpen(true)}
        onVisibleChange={setExpiringVisible}
      />
      <SatisfactionSurveyModal enabled={!!user.lgpdAcceptedAt && !expiringVisible && !checkinVisible && !renewOpen} />
      {renewOpen && tier !== 'free' && (
        <SubscribeModal initialTier={tier} source="expiring_modal" onClose={() => setRenewOpen(false)} toast={toast} />
      )}

      {/* Aceite LGPD obrigatório para contas criadas antes do consentimento. */}
      {!user.lgpdAcceptedAt && (
        <LgpdModal
          required
          onClose={() => {}}
          onAccept={async () => {
            try {
              const { user: updated } = await userApi.acceptLgpd();
              setUser(updated);
              toast.success(t('lgpdAccepted'));
            } catch (e) {
              toast.error((e as Error).message);
            }
          }}
        />
      )}
    </div>
  );
}

function ThemeToggle({ dark, toggle }: { dark: boolean; toggle: () => void }) {
  const { t } = useTranslation('app');
  return (
    <button
      onClick={toggle}
      className="p-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
      title={dark ? t('lightMode') : t('darkMode')}
    >
      {dark ? <Sun size={20} className="text-yellow-400" /> : <Moon size={20} className="text-gray-500" />}
    </button>
  );
}

export default function UserApp() {
  return (
    <UserAuthProvider>
      <Shell />
    </UserAuthProvider>
  );
}
