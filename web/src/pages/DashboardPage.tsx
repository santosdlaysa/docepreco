import { useEffect, useState, useCallback, useMemo } from 'react';
import {
  api, Stats, TopRevenueUser, TopActivityUser, PremiumSubscriber, RecentUser, PixRequestItem,
  SubscriptionDashboard, SubscriptionTimeseriesPoint,
} from '../lib/api';
import { Skeleton, TableSkeleton, ModalOverlay, PageSizeSelect, ToastFn } from '../components';
import { OnlineUsersCard } from './OnlineUsersCard';
import { UserActionsModal } from './UsersPage';
import {
  Users, Crown, Mail, Loader2, X, RefreshCw, Search,
  ChevronLeft, ChevronRight, ChevronDown, QrCode, CheckCircle,
  ArrowUpRight, ArrowDownRight, Check, Wallet, TrendingUp, Percent, AlertTriangle,
  CalendarClock, UserX, BookOpen, Egg, ShoppingCart,
} from 'lucide-react';
import { PieChart, Pie, Cell, ResponsiveContainer, XAxis, YAxis, Tooltip, AreaChart, Area, CartesianGrid, BarChart, Bar } from 'recharts';
import type { LucideIcon } from 'lucide-react';

/* ─── helpers ─── */
const fmt = (n: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(n);
const fmtCompact = (n: number) => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL', notation: 'compact', maximumFractionDigits: 1 }).format(n);
const fmtInt = (n: number) => n.toLocaleString('pt-BR');
const fmtDate = (d: string) => new Date(d).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' });
const fmtShort = (d: string) => new Date(d).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' });
const DAY = 24 * 60 * 60 * 1000;
const OWNER_EMAIL = 'santosdlaysa@gmail.com';

type OpenUser = (id: string) => void;

/* card base */
const card = 'bg-white dark:bg-gray-800 rounded-2xl shadow-sm border border-gray-100 dark:border-gray-700/50';
const cardTitle = 'text-base font-bold text-gray-900 dark:text-white';
const cardHint = 'text-xs text-gray-500 dark:text-gray-400';

/* linha clicável que abre o modal do usuário (mouse e teclado) */
function clickableProps(onOpen: () => void) {
  return {
    role: 'button' as const,
    tabIndex: 0,
    title: 'Ver detalhes do usuário',
    onClick: onOpen,
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); onOpen(); } },
  };
}
const clickableRow = 'cursor-pointer transition-colors hover:bg-gray-50 dark:hover:bg-gray-700/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/40';

/* ─── KPI ─── */
type Tone = 'blue' | 'pink' | 'violet' | 'emerald' | 'amber';
const TONES: Record<Tone, string> = {
  blue: 'bg-blue-50 text-blue-600 dark:bg-blue-900/30 dark:text-blue-300',
  pink: 'bg-primary-50 text-primary-600 dark:bg-primary-900/30 dark:text-primary-300',
  violet: 'bg-violet-50 text-violet-600 dark:bg-violet-900/30 dark:text-violet-300',
  emerald: 'bg-emerald-50 text-emerald-600 dark:bg-emerald-900/30 dark:text-emerald-300',
  amber: 'bg-amber-50 text-amber-600 dark:bg-amber-900/30 dark:text-amber-300',
};

function DeltaBadge({ value }: { value: number }) {
  const up = value >= 0;
  return (
    <span className={`inline-flex items-center gap-0.5 text-xs font-semibold px-1.5 py-0.5 rounded-md ${up
      ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-400'
      : 'bg-red-50 text-red-700 dark:bg-red-900/20 dark:text-red-400'}`}>
      {up ? <ArrowUpRight size={12} /> : <ArrowDownRight size={12} />}
      {Math.abs(value).toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%
    </span>
  );
}

function KpiCard({ icon: Icon, label, value, hint, delta, tone }: {
  icon: LucideIcon; label: string; value: string; hint?: string; delta?: number | null; tone: Tone;
}) {
  return (
    <div className={`${card} p-4 sm:p-5 flex flex-col gap-3 min-w-0`}>
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wider truncate">{label}</p>
        <span className={`w-8 h-8 rounded-lg flex items-center justify-center shrink-0 ${TONES[tone]}`}><Icon size={16} /></span>
      </div>
      <p className="text-2xl sm:text-3xl font-bold text-gray-900 dark:text-white tracking-tight tabular-nums truncate">{value}</p>
      <div className="flex items-center gap-2 flex-wrap min-h-[22px]">
        {delta != null && Number.isFinite(delta) && <DeltaBadge value={delta} />}
        {hint && <span className={cardHint}>{hint}</span>}
      </div>
    </div>
  );
}

/* ─── Avatar initials ─── */
const AVATAR_COLORS = ['bg-blue-100 text-blue-700', 'bg-green-100 text-green-700', 'bg-orange-100 text-orange-700', 'bg-purple-100 text-purple-700', 'bg-pink-100 text-pink-700', 'bg-teal-100 text-teal-700', 'bg-red-100 text-red-700', 'bg-indigo-100 text-indigo-700'];

function Avatar({ name, index }: { name: string; index: number }) {
  const initials = name.split(' ').slice(0, 2).map(w => w[0]?.toUpperCase() ?? '').join('');
  const c = AVATAR_COLORS[index % AVATAR_COLORS.length];
  return (
    <div className={`w-9 h-9 rounded-full flex items-center justify-center text-xs font-bold shrink-0 ${c}`}>
      {initials}
    </div>
  );
}

/* ─── Pagination ─── */
function Pagination({ page, totalPages, onPrev, onNext }: { page: number; totalPages: number; onPrev: () => void; onNext: () => void }) {
  if (totalPages <= 1) return null;
  return (
    <div className="px-5 py-3 border-t border-gray-100 dark:border-gray-700/50 flex items-center justify-between">
      <span className={cardHint}>Página {page} de {totalPages}</span>
      <div className="flex gap-1">
        <button onClick={onPrev} disabled={page === 1} aria-label="Página anterior" className="w-7 h-7 rounded-lg flex items-center justify-center text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-30 transition-colors"><ChevronLeft size={14} /></button>
        <button onClick={onNext} disabled={page === totalPages} aria-label="Próxima página" className="w-7 h-7 rounded-lg flex items-center justify-center text-gray-400 hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-30 transition-colors"><ChevronRight size={14} /></button>
      </div>
    </div>
  );
}

/* ─── Status badge ─── */
type Variant = 'green' | 'orange' | 'red' | 'gray';
function StatusBadge({ label, variant }: { label: string; variant: Variant }) {
  const styles = {
    green: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-900/20 dark:text-emerald-400',
    orange: 'bg-amber-50 text-amber-700 dark:bg-amber-900/20 dark:text-amber-400',
    red: 'bg-red-50 text-red-700 dark:bg-red-900/20 dark:text-red-400',
    gray: 'bg-gray-100 text-gray-600 dark:bg-gray-700 dark:text-gray-400',
  };
  return <span className={`px-2 py-0.5 rounded-md text-[11px] font-semibold whitespace-nowrap ${styles[variant]}`}>{label}</span>;
}

function daysUntil(dateStr: string) {
  return Math.floor((new Date(dateStr).getTime() - Date.now()) / DAY);
}

function timeRemaining(dateStr: string | null): { label: string; variant: Variant } {
  if (!dateStr) return { label: 'Vitalício', variant: 'green' };
  const diff = new Date(dateStr).getTime() - Date.now();
  if (diff <= 0) return { label: 'Expirado', variant: 'red' };
  const days = Math.floor(diff / DAY);
  if (days === 0) return { label: 'Vence hoje', variant: 'red' };
  if (days <= 7) return { label: `Vence em ${days}d`, variant: 'orange' };
  if (days <= 30) return { label: `${days} dias`, variant: 'green' };
  const m = Math.floor(days / 30);
  const rd = days % 30;
  return { label: rd ? `${m}m ${rd}d` : `${m} ${m > 1 ? 'meses' : 'mês'}`, variant: 'green' };
}

function timeSinceExpired(dateStr: string) {
  const days = Math.floor((Date.now() - new Date(dateStr).getTime()) / DAY);
  if (days === 0) return 'Hoje';
  if (days < 30) return `há ${days}d`;
  const m = Math.floor(days / 30);
  return `há ${m} ${m > 1 ? 'meses' : 'mês'}`;
}

function platformLabel(p: string | null) {
  switch (p) {
    case 'ios': return 'App Store';
    case 'android': return 'Google Play';
    case 'pix': return 'PIX automático';
    case 'manual': return 'PIX / Manual';
    case 'stripe': return 'Cartão (Stripe)';
    case null: case undefined: case '': return 'Sem plataforma';
    default: return p.charAt(0).toUpperCase() + p.slice(1);
  }
}

const PLATFORM_COLORS: Record<string, string> = {
  ios: '#2563eb', android: '#059669', pix: '#e91e8c', manual: '#f59e0b', stripe: '#7c3aed',
};
const platformColor = (p: string) => PLATFORM_COLORS[p] ?? '#9ca3af';

/* ─── Cabeçalho de coluna "Plataforma" com filtro dropdown ─── */
function FilterOption({ label, active, onClick }: { label: string; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`flex items-center justify-between w-full text-left px-3 py-1.5 text-xs font-medium transition-colors ${
        active
          ? 'text-pink-600 dark:text-pink-400 bg-pink-50 dark:bg-pink-900/20'
          : 'text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700/50'
      }`}
    >
      {label}
      {active && <Check size={13} />}
    </button>
  );
}

function PlatformFilterTh({ value, onChange, options }: {
  value: string | null;
  onChange: (v: string | null) => void;
  options: string[];
}) {
  const [open, setOpen] = useState(false);
  return (
    <th className="text-left px-5 py-2.5 text-xs font-medium text-gray-400 uppercase tracking-wider">
      <div className="relative inline-block">
        <button
          type="button"
          onClick={() => setOpen(o => !o)}
          className="inline-flex items-center gap-1 uppercase tracking-wider hover:text-gray-600 dark:hover:text-gray-200 transition-colors"
        >
          Plataforma
          <ChevronDown size={12} className={value ? 'text-pink-500' : 'text-gray-400'} />
        </button>
        {open && (
          <>
            <div className="fixed inset-0 z-10" onClick={() => setOpen(false)} />
            <div className="absolute left-0 mt-1.5 z-20 min-w-[170px] bg-white dark:bg-gray-800 rounded-xl shadow-lg border border-gray-100 dark:border-gray-700 py-1 normal-case tracking-normal">
              <FilterOption label="Todas" active={value === null} onClick={() => { onChange(null); setOpen(false); }} />
              {options.map(p => (
                <FilterOption key={p} label={platformLabel(p)} active={value === p} onClick={() => { onChange(p); setOpen(false); }} />
              ))}
            </div>
          </>
        )}
      </div>
    </th>
  );
}

function PlanBadge({ planTier }: { planTier?: string | null }) {
  if (planTier === 'master') {
    return <span className="inline-block text-[10px] font-bold px-1.5 py-0.5 rounded bg-violet-100 dark:bg-violet-900/30 text-violet-600 dark:text-violet-300 uppercase">Master</span>;
  }
  if (planTier === 'premium') {
    return <span className="inline-block text-[10px] font-bold px-1.5 py-0.5 rounded bg-primary-50 dark:bg-primary-900/20 text-primary-600 dark:text-primary-400 uppercase">Premium</span>;
  }
  return null;
}

/* ─── Lista simples de pessoas (rankings, novos cadastros, atenção) ─── */
function PersonRow({ name, index, sub, right, onOpen }: {
  name: string; index: number; sub: React.ReactNode; right?: React.ReactNode; onOpen: () => void;
}) {
  return (
    <div {...clickableProps(onOpen)} className={`flex items-center gap-3 rounded-lg px-2 py-1.5 -mx-2 ${clickableRow}`}>
      <Avatar name={name} index={index} />
      <div className="flex-1 min-w-0">
        <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">{name}</p>
        <p className="text-xs text-gray-500 dark:text-gray-400 truncate">{sub}</p>
      </div>
      {right}
      <ChevronRight size={14} className="text-gray-300 dark:text-gray-600 shrink-0" />
    </div>
  );
}

function ListCard({ title, hint, children, empty }: { title: string; hint?: React.ReactNode; children: React.ReactNode; empty?: boolean }) {
  return (
    <div className={`${card} flex flex-col`}>
      <div className="px-5 pt-5 pb-3 flex items-center justify-between gap-2">
        <h3 className={cardTitle}>{title}</h3>
        {hint}
      </div>
      <div className="px-5 pb-4 space-y-1">
        {empty ? <p className="text-sm text-gray-400 py-6 text-center">Nada por aqui ainda</p> : children}
      </div>
    </div>
  );
}

function TopCustomersCard({ users, onOpenUser }: { users: TopRevenueUser[]; onOpenUser: OpenUser }) {
  return (
    <ListCard title="Top confeiteiras" hint={<span className={cardHint}>por vendas registradas</span>} empty={!users.length}>
      {users.slice(0, 5).map((u, i) => (
        <PersonRow key={u.id} name={u.companyName} index={i} onOpen={() => onOpenUser(u.id)}
          sub={u.isPremium ? 'Assinante' : 'Gratuito'}
          right={<span className="text-sm font-bold text-gray-900 dark:text-white whitespace-nowrap tabular-nums">{fmt(u.totalRevenue)}</span>} />
      ))}
    </ListCard>
  );
}

function ActivityCard({ users, onOpenUser }: { users: TopActivityUser[]; onOpenUser: OpenUser }) {
  return (
    <ListCard title="Mais ativas" hint={<span className={cardHint}>últimos 30 dias</span>} empty={!users.length}>
      {users.slice(0, 5).map((u, i) => (
        <PersonRow key={u.id} name={u.companyName} index={i + 3} onOpen={() => onOpenUser(u.id)}
          sub={`${fmtInt(u.salesMonth)} vendas · ${fmtInt(u.recipeCount)} receitas · ${fmtInt(u.ingredientCount)} ingredientes`} />
      ))}
    </ListCard>
  );
}

function NewUsersCard({ users, newToday, onOpenUser }: { users: RecentUser[]; newToday: number; onOpenUser: OpenUser }) {
  return (
    <ListCard title="Novos cadastros" hint={<StatusBadge label={`+${newToday} hoje`} variant="green" />} empty={!users.length}>
      {users.slice(0, 5).map((u, i) => (
        <PersonRow key={u.id} name={u.companyName} index={i + 5} onOpen={() => onOpenUser(u.id)}
          sub={<>{fmtShort(u.createdAt)} · {u.email}</>}
          right={u.isPremium ? <PlanBadge planTier="premium" /> : undefined} />
      ))}
    </ListCard>
  );
}

/* ─── Precisa de atenção: vencendo e expirados recentes ─── */
function AttentionCard({ expiring, recentlyExpired, onOpenUser }: {
  expiring: PremiumSubscriber[]; recentlyExpired: PremiumSubscriber[]; onOpenUser: OpenUser;
}) {
  if (!expiring.length && !recentlyExpired.length) return null;
  const Column = ({ icon: Icon, title, hint, items, badge }: {
    icon: LucideIcon; title: string; hint: string; items: PremiumSubscriber[]; badge: (s: PremiumSubscriber) => React.ReactNode;
  }) => (
    <div className="min-w-0">
      <div className="flex items-center gap-2 mb-2">
        <Icon size={15} className="text-amber-600 dark:text-amber-400" />
        <p className="text-sm font-semibold text-gray-900 dark:text-white">{title}</p>
        <span className="text-xs font-semibold text-amber-700 dark:text-amber-300 bg-amber-100 dark:bg-amber-900/30 px-1.5 rounded">{items.length}</span>
      </div>
      <p className={`${cardHint} mb-2`}>{hint}</p>
      {items.length === 0
        ? <p className="text-sm text-gray-400 py-3">Ninguém no momento</p>
        : <div className="space-y-1">
            {items.slice(0, 5).map((s, i) => (
              <PersonRow key={s.id} name={s.companyName} index={i} onOpen={() => onOpenUser(s.id)}
                sub={<>{platformLabel(s.premiumPlatform)} · {s.email}</>} right={badge(s)} />
            ))}
            {items.length > 5 && <p className={`${cardHint} pt-1`}>+{items.length - 5} na tabela de assinaturas abaixo</p>}
          </div>}
    </div>
  );
  return (
    <div className={`${card} p-5 border-amber-200 dark:border-amber-800/50`}>
      <div className="flex items-center gap-2 mb-4">
        <span className={`w-8 h-8 rounded-lg flex items-center justify-center ${TONES.amber}`}><AlertTriangle size={16} /></span>
        <div>
          <h3 className={cardTitle}>Precisa de atenção</h3>
          <p className={cardHint}>Contato na hora certa ajuda a renovar e recuperar assinaturas</p>
        </div>
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Column icon={CalendarClock} title="Vencem em até 7 dias" hint="Lembre da renovação antes de vencer" items={expiring}
          badge={s => { const r = timeRemaining(s.premiumUntil); return <StatusBadge label={r.label} variant={r.variant} />; }} />
        <Column icon={UserX} title="Expiraram nos últimos 30 dias" hint="Boas candidatas para uma oferta de retorno" items={recentlyExpired}
          badge={s => <StatusBadge label={s.premiumUntil ? timeSinceExpired(s.premiumUntil) : '—'} variant="red" />} />
      </div>
    </div>
  );
}

/* ─── Receita de assinaturas (90 dias, dados reais) ─── */
function RevenueChartCard({ points, monthBRL, loading }: { points: SubscriptionTimeseriesPoint[]; monthBRL?: number; loading: boolean }) {
  const data = useMemo(() => {
    const byDay = new Map(points.map(p => [String(p.date).slice(0, 10), p]));
    const out: { date: string; label: string; total: number; payments: number }[] = [];
    const today = new Date();
    for (let i = 89; i >= 0; i--) {
      const d = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
      const key = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const p = byDay.get(key);
      out.push({ date: key, label: `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}`, total: p ? Number(p.totalBRL) : 0, payments: p ? p.eventCount : 0 });
    }
    return out;
  }, [points]);
  const total90 = data.reduce((s, p) => s + p.total, 0);
  const payments90 = data.reduce((s, p) => s + p.payments, 0);

  return (
    <div className={`${card} p-5 lg:col-span-8 min-w-0`}>
      <div className="flex items-start justify-between gap-4 flex-wrap mb-4">
        <div>
          <h3 className={cardTitle}>Receita de assinaturas</h3>
          <p className={cardHint}>Pagamentos recebidos por dia · últimos 90 dias</p>
        </div>
        <div className="flex gap-6">
          <div className="text-right">
            <p className={cardHint}>90 dias</p>
            <p className="text-lg font-bold text-gray-900 dark:text-white tabular-nums">{loading ? '—' : fmt(total90)}</p>
          </div>
          <div className="text-right">
            <p className={cardHint}>Este mês</p>
            <p className="text-lg font-bold text-gray-900 dark:text-white tabular-nums">{monthBRL == null ? '—' : fmt(monthBRL)}</p>
          </div>
          <div className="text-right hidden sm:block">
            <p className={cardHint}>Pagamentos</p>
            <p className="text-lg font-bold text-gray-900 dark:text-white tabular-nums">{loading ? '—' : fmtInt(payments90)}</p>
          </div>
        </div>
      </div>
      {loading ? <Skeleton className="h-[200px] w-full" /> : (
        <ResponsiveContainer width="100%" height={200}>
          <AreaChart data={data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="dash-revenue" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#e91e8c" stopOpacity={0.28} />
                <stop offset="100%" stopColor="#e91e8c" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="currentColor" className="text-gray-100 dark:text-gray-700" />
            <XAxis dataKey="label" tick={{ fontSize: 11, fill: '#9ca3af' }} axisLine={false} tickLine={false} interval={14} />
            <YAxis tick={{ fontSize: 11, fill: '#9ca3af' }} axisLine={false} tickLine={false} width={56} tickFormatter={v => fmtCompact(Number(v))} />
            <Tooltip
              formatter={(v, name) => name === 'total' ? [fmt(Number(v)), 'Receita'] : [v, name]}
              labelFormatter={l => `Dia ${l}`}
              contentStyle={{ borderRadius: 12, border: '1px solid #e5e7eb', fontSize: 12 }}
            />
            <Area type="monotone" dataKey="total" stroke="#e91e8c" strokeWidth={2} fill="url(#dash-revenue)" dot={false} activeDot={{ r: 4 }} />
          </AreaChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}

/* ─── Assinantes por plataforma (todas as plataformas, incluindo PIX automático) ─── */
function PlatformCard({ subscribers }: { subscribers: PremiumSubscriber[] }) {
  const rows = useMemo(() => {
    const counts = new Map<string, number>();
    subscribers.forEach(s => { const k = s.premiumPlatform || 'manual'; counts.set(k, (counts.get(k) ?? 0) + 1); });
    return [...counts.entries()].sort((a, b) => b[1] - a[1]);
  }, [subscribers]);
  const total = subscribers.length || 1;
  return (
    <div className={`${card} p-5 lg:col-span-4`}>
      <h3 className={cardTitle}>Assinantes por plataforma</h3>
      <p className={`${cardHint} mb-4`}>{fmtInt(subscribers.length)} assinaturas ativas</p>
      {rows.length === 0 ? <p className="text-sm text-gray-400 py-6 text-center">Nenhum assinante ativo</p> : (
        <div className="space-y-3.5">
          {rows.map(([p, n]) => (
            <div key={p}>
              <div className="flex items-center justify-between text-sm mb-1.5">
                <span className="flex items-center gap-2 text-gray-600 dark:text-gray-300">
                  <span className="w-2.5 h-2.5 rounded-full" style={{ background: platformColor(p) }} />{platformLabel(p)}
                </span>
                <span className="font-semibold text-gray-900 dark:text-white tabular-nums">{n} <span className="text-xs font-normal text-gray-400">· {((n / total) * 100).toFixed(0)}%</span></span>
              </div>
              <div className="w-full bg-gray-100 dark:bg-gray-700 rounded-full h-1.5">
                <div className="h-1.5 rounded-full" style={{ width: `${(n / total) * 100}%`, background: platformColor(p) }} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/* ─── Gráficos diários (30 dias) ─── */
const axisTick = { fontSize: 11, fill: '#9ca3af' };
const tooltipStyle = { borderRadius: 12, border: '1px solid #e5e7eb', fontSize: 12 };
const dayLabel = (date: string) => `${date.slice(8, 10)}/${date.slice(5, 7)}`;

function ChartStat({ label, value }: { label: string; value: string }) {
  return (
    <div className="text-right">
      <p className={cardHint}>{label}</p>
      <p className="text-lg font-bold text-gray-900 dark:text-white tabular-nums">{value}</p>
    </div>
  );
}

function NoSeries() {
  return <p className="text-sm text-gray-400 h-[180px] flex items-center justify-center text-center px-4">Gráfico disponível após a atualização do servidor</p>;
}

function SignupsChartCard({ stats }: { stats: Stats }) {
  const data = (stats.daily ?? []).map(d => ({ label: dayLabel(d.date), value: d.signups }));
  return (
    <div className={`${card} p-5 min-w-0`}>
      <div className="flex items-start justify-between gap-4 flex-wrap mb-4">
        <div>
          <h3 className={cardTitle}>Cadastros por dia</h3>
          <p className={cardHint}>Últimos 30 dias · média de {(stats.newUsersMonth / 30).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} por dia</p>
        </div>
        <div className="flex gap-5">
          <ChartStat label="Hoje" value={fmtInt(stats.newUsersToday)} />
          <ChartStat label="Semana" value={fmtInt(stats.newUsersWeek)} />
          <ChartStat label="Mês" value={fmtInt(stats.newUsersMonth)} />
        </div>
      </div>
      {data.length === 0 ? <NoSeries /> : (
        <ResponsiveContainer width="100%" height={180}>
          <BarChart data={data} margin={{ top: 4, right: 4, left: -16, bottom: 0 }}>
            <CartesianGrid vertical={false} stroke="currentColor" className="text-gray-100 dark:text-gray-700" />
            <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} interval={4} />
            <YAxis tick={axisTick} axisLine={false} tickLine={false} allowDecimals={false} />
            <Tooltip formatter={v => [fmtInt(Number(v)), 'Cadastros']} labelFormatter={l => `Dia ${l}`} contentStyle={tooltipStyle} cursor={{ fill: 'rgba(37,99,235,0.06)' }} />
            <Bar dataKey="value" fill="#2563eb" radius={[4, 4, 0, 0]} maxBarSize={18} />
          </BarChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}

function SalesChartCard({ stats }: { stats: Stats }) {
  const series = stats.daily ?? [];
  const data = series.map(d => ({ label: dayLabel(d.date), value: Number(d.salesRevenue), count: d.sales }));
  const total = data.reduce((s, d) => s + d.value, 0);
  const count = data.reduce((s, d) => s + d.count, 0);
  return (
    <div className={`${card} p-5 min-w-0`}>
      <div className="flex items-start justify-between gap-4 flex-wrap mb-4">
        <div>
          <h3 className={cardTitle}>Vendas das confeiteiras</h3>
          <p className={cardHint}>Valor registrado no app por dia · últimos 30 dias</p>
        </div>
        <div className="flex gap-5">
          <ChartStat label="30 dias" value={series.length ? fmtCompact(total) : '—'} />
          <ChartStat label="Vendas" value={series.length ? fmtInt(count) : '—'} />
        </div>
      </div>
      {data.length === 0 ? <NoSeries /> : (
        <ResponsiveContainer width="100%" height={180}>
          <AreaChart data={data} margin={{ top: 4, right: 4, left: 0, bottom: 0 }}>
            <defs>
              <linearGradient id="dash-sales" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#059669" stopOpacity={0.25} />
                <stop offset="100%" stopColor="#059669" stopOpacity={0} />
              </linearGradient>
            </defs>
            <CartesianGrid vertical={false} stroke="currentColor" className="text-gray-100 dark:text-gray-700" />
            <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} interval={4} />
            <YAxis tick={axisTick} axisLine={false} tickLine={false} width={56} tickFormatter={v => fmtCompact(Number(v))} />
            <Tooltip
              formatter={(v, name) => name === 'value' ? [fmt(Number(v)), 'Vendido'] : [fmtInt(Number(v)), 'Vendas']}
              labelFormatter={l => `Dia ${l}`} contentStyle={tooltipStyle} />
            <Area type="monotone" dataKey="value" stroke="#059669" strokeWidth={2} fill="url(#dash-sales)" dot={false} activeDot={{ r: 4 }} />
          </AreaChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}

/* ─── Donut genérico com legenda ─── */
function DonutCard({ title, hint, rows, centerLabel }: {
  title: string; hint?: string; centerLabel: string;
  rows: { label: string; value: number; color: string }[];
}) {
  const total = rows.reduce((s, r) => s + r.value, 0);
  const pct = (n: number) => (total > 0 ? ((n / total) * 100).toLocaleString('pt-BR', { maximumFractionDigits: 1 }) : '0');
  return (
    <div className={`${card} p-5`}>
      <h3 className={cardTitle}>{title}</h3>
      {hint && <p className={cardHint}>{hint}</p>}
      <div className="flex items-center gap-5 mt-4">
        <div className="relative w-[124px] h-[124px] shrink-0">
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie data={total ? rows : [{ label: '—', value: 1, color: '#e5e7eb' }]} cx="50%" cy="50%" innerRadius={42} outerRadius={60} dataKey="value" strokeWidth={0}>
                {(total ? rows : [{ label: '—', value: 1, color: '#e5e7eb' }]).map(r => <Cell key={r.label} fill={r.color} />)}
              </Pie>
              {total > 0 && <Tooltip formatter={(v, _n, item) => [`${fmtInt(Number(v))} (${pct(Number(v))}%)`, (item?.payload as { label?: string })?.label ?? '']} contentStyle={tooltipStyle} />}
            </PieChart>
          </ResponsiveContainer>
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
            <span className="text-lg font-bold text-gray-900 dark:text-white tabular-nums">{fmtInt(total)}</span>
            <span className="text-[10px] text-gray-400 uppercase tracking-wider">{centerLabel}</span>
          </div>
        </div>
        <div className="space-y-2.5 flex-1 min-w-0">
          {rows.map(r => (
            <div key={r.label} className="flex items-center gap-2.5">
              <span className="w-3 h-3 rounded shrink-0" style={{ background: r.color }} />
              <span className="text-sm text-gray-600 dark:text-gray-300 truncate">{r.label}</span>
              <span className="text-sm font-bold text-gray-900 dark:text-white ml-auto tabular-nums">{fmtInt(r.value)}</span>
              <span className="text-xs text-gray-400 w-11 text-right tabular-nums">{pct(r.value)}%</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/* ─── Receita por plataforma (histórico de pagamentos) ─── */
function RevenueByPlatformCard({ subs, loading }: { subs: SubscriptionDashboard | null; loading: boolean }) {
  const data = (subs?.byPlatform ?? [])
    .map(p => ({ platform: p.platform, label: platformLabel(p.platform === 'unknown' ? null : p.platform), total: Number(p.totalBRL), subscribers: p.subscriberCount }))
    .filter(p => p.total > 0)
    .sort((a, b) => b.total - a.total);
  return (
    <div className={`${card} p-5 min-w-0`}>
      <h3 className={cardTitle}>Receita por plataforma</h3>
      <p className={`${cardHint} mb-3`}>Total recebido desde o início</p>
      {loading ? <Skeleton className="h-[150px] w-full" /> : data.length === 0 ? (
        <p className="text-sm text-gray-400 h-[150px] flex items-center justify-center">Sem pagamentos registrados</p>
      ) : (
        <ResponsiveContainer width="100%" height={Math.max(120, data.length * 36)}>
          <BarChart data={data} layout="vertical" margin={{ top: 0, right: 8, left: 0, bottom: 0 }}>
            <XAxis type="number" hide />
            <YAxis type="category" dataKey="label" tick={axisTick} axisLine={false} tickLine={false} width={124} />
            <Tooltip formatter={(v, _n, item) => [`${fmt(Number(v))} · ${fmtInt((item?.payload as { subscribers?: number })?.subscribers ?? 0)} assinantes`, 'Recebido']} contentStyle={tooltipStyle} cursor={{ fill: 'rgba(0,0,0,0.03)' }} />
            <Bar dataKey="total" radius={[0, 6, 6, 0]} maxBarSize={22}>
              {data.map(d => <Cell key={d.platform} fill={platformColor(d.platform)} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      )}
    </div>
  );
}

/* ─── Renovações previstas: assinaturas que vencem nas próximas 8 semanas ─── */
function RenewalsForecastCard({ subscribers }: { subscribers: PremiumSubscriber[] }) {
  const data = useMemo(() => {
    const weeks = Array.from({ length: 8 }, (_, i) => {
      const start = new Date(Date.now() + i * 7 * DAY);
      return { label: i === 0 ? 'Esta sem.' : `${String(start.getDate()).padStart(2, '0')}/${String(start.getMonth() + 1).padStart(2, '0')}`, premium: 0, master: 0 };
    });
    subscribers.forEach(s => {
      if (!s.premiumUntil) return;
      const w = Math.floor((new Date(s.premiumUntil).getTime() - Date.now()) / (7 * DAY));
      if (w >= 0 && w < 8) weeks[w][s.planTier === 'master' ? 'master' : 'premium']++;
    });
    return weeks;
  }, [subscribers]);
  const total = data.reduce((s, w) => s + w.premium + w.master, 0);
  return (
    <div className={`${card} p-5 min-w-0`}>
      <div className="flex items-start justify-between gap-4 flex-wrap mb-4">
        <div>
          <h3 className={cardTitle}>Vencimentos nas próximas semanas</h3>
          <p className={cardHint}>Assinaturas ativas que precisam renovar · próximas 8 semanas</p>
        </div>
        <ChartStat label="Total" value={fmtInt(total)} />
      </div>
      <ResponsiveContainer width="100%" height={180}>
        <BarChart data={data} margin={{ top: 4, right: 4, left: -16, bottom: 0 }}>
          <CartesianGrid vertical={false} stroke="currentColor" className="text-gray-100 dark:text-gray-700" />
          <XAxis dataKey="label" tick={axisTick} axisLine={false} tickLine={false} />
          <YAxis tick={axisTick} axisLine={false} tickLine={false} allowDecimals={false} />
          <Tooltip formatter={(v, name) => [fmtInt(Number(v)), name === 'master' ? 'Master' : 'Premium']} labelFormatter={l => `Semana de ${l}`} contentStyle={tooltipStyle} cursor={{ fill: 'rgba(0,0,0,0.03)' }} />
          <Bar dataKey="premium" stackId="a" fill="#e91e8c" maxBarSize={28} />
          <Bar dataKey="master" stackId="a" fill="#7C3AED" radius={[4, 4, 0, 0]} maxBarSize={28} />
        </BarChart>
      </ResponsiveContainer>
      <div className="flex gap-4 mt-2 text-xs text-gray-500 dark:text-gray-400">
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: '#e91e8c' }} />Premium</span>
        <span className="flex items-center gap-1.5"><span className="w-2.5 h-2.5 rounded-sm" style={{ background: '#7C3AED' }} />Master</span>
      </div>
    </div>
  );
}

/* ─── Uso do app pelas confeiteiras ─── */
function UsageCard({ stats }: { stats: Stats }) {
  const items: { icon: LucideIcon; label: string; value: string }[] = [
    { icon: BookOpen, label: 'Receitas', value: fmtInt(stats.totalRecipes) },
    { icon: Egg, label: 'Ingredientes', value: fmtInt(stats.totalIngredients) },
    { icon: ShoppingCart, label: 'Vendas', value: fmtInt(stats.totalSales) },
  ];
  return (
    <div className={`${card} p-5`}>
      <h3 className={cardTitle}>Uso do app</h3>
      <p className={`${cardHint} mb-4`}>Vendas que as confeiteiras registraram no DocePreço</p>
      <div className="grid grid-cols-2 gap-3 mb-4">
        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-900/20 p-3">
          <p className="text-xs text-emerald-700 dark:text-emerald-300">Este mês</p>
          <p className="text-lg font-bold text-gray-900 dark:text-white tabular-nums">{fmtCompact(stats.revenueThisMonth)}</p>
        </div>
        <div className="rounded-xl bg-violet-50 dark:bg-violet-900/20 p-3">
          <p className="text-xs text-violet-700 dark:text-violet-300">Desde o início</p>
          <p className="text-lg font-bold text-gray-900 dark:text-white tabular-nums">{fmtCompact(stats.totalRevenue)}</p>
        </div>
      </div>
      <div className="grid grid-cols-3 gap-2 pt-3 border-t border-gray-100 dark:border-gray-700">
        {items.map(({ icon: Icon, label, value }) => (
          <div key={label} className="min-w-0">
            <Icon size={14} className="text-gray-400 mb-1" />
            <p className="text-base font-bold text-gray-900 dark:text-white tabular-nums truncate">{value}</p>
            <p className="text-xs text-gray-500 dark:text-gray-400">{label}</p>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ─── Busca nas tabelas de assinantes ─── */
function SearchInput({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  return (
    <label className="relative block">
      <span className="sr-only">Buscar por nome ou e-mail</span>
      <Search size={14} className="absolute left-2.5 top-1/2 -translate-y-1/2 text-gray-400" />
      <input value={value} onChange={e => onChange(e.target.value)} placeholder="Buscar nome ou e-mail"
        className="w-44 sm:w-52 pl-8 pr-3 py-1.5 text-xs rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700 text-gray-900 dark:text-white outline-none focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500" />
    </label>
  );
}

const matches = (s: PremiumSubscriber, q: string) => {
  const t = q.trim().toLowerCase();
  return !t || s.companyName.toLowerCase().includes(t) || s.email.toLowerCase().includes(t);
};

/* ─── Subscriber tables ─── */
function PremiumSubscribersTable({ subscribers, onOpenUser }: { subscribers: PremiumSubscriber[]; onOpenUser: OpenUser }) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [platform, setPlatform] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [onlyExpiring, setOnlyExpiring] = useState(false);

  const platforms = useMemo(() => {
    const set = new Set<string>();
    subscribers.forEach(s => { if (s.premiumPlatform) set.add(s.premiumPlatform); });
    return Array.from(set).sort();
  }, [subscribers]);

  const filtered = useMemo(
    () => subscribers.filter(s =>
      (!platform || s.premiumPlatform === platform) &&
      (!onlyExpiring || (s.premiumUntil != null && daysUntil(s.premiumUntil) <= 7)) &&
      matches(s, query)),
    [subscribers, platform, onlyExpiring, query],
  );

  useEffect(() => { setPage(1); }, [platform, pageSize, query, onlyExpiring]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className={`${card} overflow-hidden`}>
      <div className="px-5 py-4 flex items-center justify-between gap-3 flex-wrap border-b border-gray-100 dark:border-gray-700/50">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-bold text-gray-900 dark:text-white">Assinantes ativos</h3>
          <span className="text-xs font-semibold text-emerald-600 bg-emerald-50 dark:bg-emerald-900/20 px-2 py-0.5 rounded-md">{filtered.length}</span>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <button type="button" onClick={() => setOnlyExpiring(v => !v)} aria-pressed={onlyExpiring}
            className={`text-xs font-semibold px-2.5 py-1.5 rounded-lg border transition-colors ${onlyExpiring
              ? 'border-amber-300 bg-amber-50 text-amber-700 dark:border-amber-700 dark:bg-amber-900/20 dark:text-amber-300'
              : 'border-gray-200 text-gray-500 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700'}`}>
            Vencem em 7 dias
          </button>
          <SearchInput value={query} onChange={setQuery} />
          <PageSizeSelect value={pageSize} onChange={setPageSize} />
        </div>
      </div>
      {filtered.length === 0 ? (
        <p className="text-center text-gray-400 py-8 text-sm">Nenhum assinante encontrado</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100 dark:border-gray-700/50">
                  <th className="text-left px-5 py-2.5 text-xs font-medium text-gray-400 uppercase tracking-wider">Nome</th>
                  <PlatformFilterTh value={platform} onChange={setPlatform} options={platforms} />
                  <th className="text-left px-5 py-2.5 text-xs font-medium text-gray-400 uppercase tracking-wider">Válido até</th>
                  <th className="text-right px-5 py-2.5 text-xs font-medium text-gray-400 uppercase tracking-wider">Restam</th>
                </tr>
              </thead>
              <tbody>
                {paged.map((s, i) => {
                  const r = timeRemaining(s.premiumUntil);
                  return (
                    <tr key={s.id} {...clickableProps(() => onOpenUser(s.id))} className={`border-b border-gray-50 dark:border-gray-700/30 ${clickableRow}`}>
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-3">
                          <Avatar name={s.companyName} index={i} />
                          <div className="min-w-0">
                            <p className="font-medium text-gray-900 dark:text-white flex items-center gap-1.5">{s.companyName} <PlanBadge planTier={s.planTier} /></p>
                            <p className="text-xs text-gray-400 truncate">{s.email}</p>
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3 text-gray-500 dark:text-gray-400 whitespace-nowrap">{platformLabel(s.premiumPlatform)}</td>
                      <td className="px-5 py-3 text-gray-500 dark:text-gray-400 whitespace-nowrap">{s.premiumUntil ? fmtDate(s.premiumUntil) : '—'}</td>
                      <td className="px-5 py-3 text-right"><StatusBadge label={r.label} variant={r.variant} /></td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <Pagination page={page} totalPages={totalPages} onPrev={() => setPage(p => p - 1)} onNext={() => setPage(p => p + 1)} />
        </>
      )}
    </div>
  );
}

function ExpiredSubscribersTable({ subscribers, onOpenUser }: { subscribers: PremiumSubscriber[]; onOpenUser: OpenUser }) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [query, setQuery] = useState('');

  // Mais recentes primeiro: são as com mais chance de voltar.
  const filtered = useMemo(
    () => subscribers
      .filter(s => matches(s, query))
      .sort((a, b) => new Date(b.premiumUntil ?? 0).getTime() - new Date(a.premiumUntil ?? 0).getTime()),
    [subscribers, query],
  );
  useEffect(() => { setPage(1); }, [pageSize, query]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  return (
    <div className={`${card} overflow-hidden`}>
      <div className="px-5 py-4 flex items-center justify-between gap-3 flex-wrap border-b border-gray-100 dark:border-gray-700/50">
        <div className="flex items-center gap-2">
          <h3 className="text-sm font-bold text-gray-900 dark:text-white">Assinantes expirados</h3>
          <span className="text-xs font-semibold text-gray-500 bg-gray-100 dark:bg-gray-700 px-2 py-0.5 rounded-md">{filtered.length}</span>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <SearchInput value={query} onChange={setQuery} />
          <PageSizeSelect value={pageSize} onChange={setPageSize} />
        </div>
      </div>
      {filtered.length === 0 ? (
        <p className="text-center text-gray-400 py-8 text-sm">Nenhuma assinatura expirada encontrada</p>
      ) : (
        <>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-gray-100 dark:border-gray-700/50">
                  <th className="text-left px-5 py-2.5 text-xs font-medium text-gray-400 uppercase tracking-wider">Nome</th>
                  <th className="text-left px-5 py-2.5 text-xs font-medium text-gray-400 uppercase tracking-wider">Plataforma</th>
                  <th className="text-left px-5 py-2.5 text-xs font-medium text-gray-400 uppercase tracking-wider">Expirou em</th>
                  <th className="text-right px-5 py-2.5 text-xs font-medium text-gray-400 uppercase tracking-wider">Tempo</th>
                </tr>
              </thead>
              <tbody>
                {paged.map((s, i) => (
                  <tr key={s.id} {...clickableProps(() => onOpenUser(s.id))} className={`border-b border-gray-50 dark:border-gray-700/30 ${clickableRow}`}>
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3">
                        <Avatar name={s.companyName} index={i + 4} />
                        <div className="min-w-0">
                          <p className="font-medium text-gray-900 dark:text-white flex items-center gap-1.5">{s.companyName} <PlanBadge planTier={s.planTier} /></p>
                          <p className="text-xs text-gray-400 truncate">{s.email}</p>
                        </div>
                      </div>
                    </td>
                    <td className="px-5 py-3 text-gray-500 dark:text-gray-400 whitespace-nowrap">{platformLabel(s.premiumPlatform)}</td>
                    <td className="px-5 py-3 text-gray-500 dark:text-gray-400 whitespace-nowrap">{s.premiumUntil ? fmtDate(s.premiumUntil) : '—'}</td>
                    <td className="px-5 py-3 text-right"><StatusBadge label={s.premiumUntil ? timeSinceExpired(s.premiumUntil) : '—'} variant="red" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination page={page} totalPages={totalPages} onPrev={() => setPage(p => p - 1)} onNext={() => setPage(p => p + 1)} />
        </>
      )}
    </div>
  );
}

/* ─── Skeleton ─── */
function DashboardSkeleton() {
  return (
    <div className="space-y-6">
      <Skeleton className="h-7 w-40" />
      <div className="grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-6 gap-4">
        {[...Array(6)].map((_, i) => <div key={i} className={`${card} p-5 space-y-3`}><Skeleton className="h-3 w-20" /><Skeleton className="h-8 w-24" /></div>)}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className={`${card} p-5 lg:col-span-8`}><Skeleton className="h-[240px] w-full" /></div>
        <div className={`${card} p-5 lg:col-span-4`}><Skeleton className="h-[240px] w-full" /></div>
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        {[...Array(2)].map((_, i) => <div key={i} className={`${card}`}><div className="p-5"><Skeleton className="h-5 w-32" /></div><TableSkeleton rows={5} cols={3} /></div>)}
      </div>
    </div>
  );
}

/* ─── PIX Pending ─── */
function PixPendingCard({ toast }: { toast: ToastFn }) {
  const [requests, setRequests] = useState<PixRequestItem[]>([]);
  const [approving, setApproving] = useState<string | null>(null);

  const load = useCallback(async () => { try { setRequests(await api.listPixRequests('pending')); } catch { /* card some quando falha */ } }, []);
  useEffect(() => { load(); const i = setInterval(load, 15000); return () => clearInterval(i); }, [load]);

  if (requests.length === 0) return null;

  const fmtMoney = (c: number) => (c / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
  const timeSince = (iso: string) => {
    const m = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
    if (m < 1) return 'agora'; if (m < 60) return `${m}min`;
    const h = Math.floor(m / 60); return h < 24 ? `${h}h` : `${Math.floor(h / 24)}d`;
  };

  return (
    <div className={`${card} border-amber-200 dark:border-amber-800/50 bg-amber-50/50 dark:bg-amber-900/10 p-5`}>
      <div className="flex items-center gap-3 mb-4">
        <div className="w-9 h-9 rounded-xl bg-amber-100 dark:bg-amber-800/30 flex items-center justify-center">
          <QrCode size={16} className="text-amber-600" />
        </div>
        <div>
          <p className="text-sm font-bold text-gray-900 dark:text-white">{requests.length} PIX pendente{requests.length !== 1 ? 's' : ''}</p>
          <p className="text-xs text-amber-600">Atualiza a cada 15s</p>
        </div>
      </div>
      <div className="space-y-2">
        {requests.map(req => (
          <div key={req.id} className="bg-white dark:bg-gray-800 rounded-xl border border-gray-100 dark:border-gray-700 px-4 py-3 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <Avatar name={req.companyName} index={0} />
              <div className="min-w-0">
                <p className="text-sm font-semibold text-gray-900 dark:text-white truncate">{req.companyName}</p>
                <p className="text-xs text-gray-400">{req.email}</p>
              </div>
            </div>
            <div className="flex items-center gap-3 flex-wrap">
              <StatusBadge label={req.planLabel} variant="gray" />
              <span className="text-sm font-bold text-gray-900 dark:text-white">{fmtMoney(req.amountCents)}</span>
              <span className="text-xs text-gray-400">{timeSince(req.createdAt)}</span>
              <button onClick={() => { setApproving(req.id); api.approvePixRequest(req.id, req.planLabel === 'Anual' ? 365 : 30).then(() => { toast.success(`Premium liberado para ${req.companyName}`); load(); }).catch((e: any) => toast.error(e.message || 'Erro')).finally(() => setApproving(null)); }}
                disabled={approving === req.id}
                className="px-3.5 py-1.5 bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-semibold rounded-lg transition-colors disabled:opacity-50">
                Aprovar
              </button>
              <button onClick={() => { api.rejectPixRequest(req.id).then(() => { toast.success('Rejeitado'); load(); }).catch((e: any) => toast.error(e.message || 'Erro')); }}
                className="px-3.5 py-1.5 text-xs font-semibold text-gray-500 hover:text-red-600 bg-white dark:bg-gray-700 border border-gray-200 dark:border-gray-600 rounded-lg transition-colors">
                Rejeitar
              </button>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

/* ═══════════ MAIN DASHBOARD ═══════════ */
export function DashboardPage({ toast, onImpersonate }: { toast: ToastFn; onImpersonate?: (userId: string) => void }) {
  const [stats, setStats] = useState<Stats | null>(null);
  const [subs, setSubs] = useState<SubscriptionDashboard | null>(null);
  const [subsLoading, setSubsLoading] = useState(true);
  const [error, setError] = useState('');
  const [updatedAt, setUpdatedAt] = useState<Date | null>(null);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);
  const [emailModalOpen, setEmailModalOpen] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [emailSubject, setEmailSubject] = useState('Nova versao disponivel! Atualize seu Precifica Doces');
  const [emailIntro, setEmailIntro] = useState('Temos uma <strong>nova versao</strong> do Precifica Doces com varias melhorias para voce!');
  const [emailFeatures, setEmailFeatures] = useState(
    'Notificacoes push — Receba avisos importantes direto no celular\nDicas motivacionais — Dicas diarias para impulsionar seu negocio\nBanners informativos — Fique por dentro das novidades\nMelhorias de desempenho — App mais rapido e estavel'
  );
  const [emailCtaText, setEmailCtaText] = useState('Atualizar agora');
  const [emailCtaUrl, setEmailCtaUrl] = useState('https://apps.apple.com/app/precifica-doces/id6744712907');
  const [confirmEmail, setConfirmEmail] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const loadStats = useCallback(() => {
    setRefreshing(true);
    Promise.allSettled([
      api.getStats().then(s => { setStats(s); setError(''); }),
      api.getSubscriptionDashboard().then(setSubs),
    ]).then(([statsResult]) => {
      if (statsResult.status === 'rejected') setError(statsResult.reason?.message ?? 'Não foi possível carregar a dashboard.');
      else setUpdatedAt(new Date());
    }).finally(() => { setRefreshing(false); setSubsLoading(false); });
  }, []);
  useEffect(() => { loadStats(); const i = setInterval(loadStats, 60_000); return () => clearInterval(i); }, [loadStats]);

  const closeUser = useCallback(() => setSelectedUserId(null), []);

  const derived = useMemo(() => {
    if (!stats) return null;
    const now = Date.now();
    const list = stats.premiumSubscribers.filter(s => s.email !== OWNER_EMAIL);
    const active = list.filter(s => !s.premiumUntil || new Date(s.premiumUntil).getTime() > now);
    const expired = list.filter(s => s.premiumUntil && new Date(s.premiumUntil).getTime() <= now);
    const expiring = active
      .filter(s => s.premiumUntil && new Date(s.premiumUntil).getTime() - now <= 7 * DAY)
      .sort((a, b) => new Date(a.premiumUntil!).getTime() - new Date(b.premiumUntil!).getTime());
    const recentlyExpired = expired
      .filter(s => now - new Date(s.premiumUntil!).getTime() <= 30 * DAY)
      .sort((a, b) => new Date(b.premiumUntil!).getTime() - new Date(a.premiumUntil!).getTime());
    const master = stats.masterUsers ?? 0;
    return {
      active, expired, expiring, recentlyExpired,
      activeMaster: active.filter(s => s.planTier === 'master').length,
      master,
      premiumOnly: Math.max(0, stats.premiumUsers - master),
      free: Math.max(0, stats.totalUsers - stats.premiumUsers),
    };
  }, [stats]);

  if (error && !stats) {
    return (
      <div className={`${card} p-6 text-center space-y-3`}>
        <p className="text-red-600">{error}</p>
        <button onClick={loadStats} className="px-4 py-2 rounded-xl bg-primary-500 hover:bg-primary-600 text-white text-sm font-semibold">Tentar de novo</button>
      </div>
    );
  }
  if (!stats || !derived) return <DashboardSkeleton />;

  const { active, expired, expiring, recentlyExpired, activeMaster, master, premiumOnly, free } = derived;
  const overview = subs?.overview;
  const conversion = stats.totalUsers > 0 ? (active.length / stats.totalUsers) * 100 : 0;
  const greeting = (() => { const h = new Date().getHours(); return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'; })();
  const todayLabel = new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-end justify-between flex-wrap gap-3">
        <div>
          <p className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wider font-medium">{greeting} · {todayLabel}</p>
          <h2 className="text-2xl font-bold text-gray-900 dark:text-white mt-0.5">Visão geral</h2>
        </div>
        <div className="flex items-center gap-3">
          {updatedAt && <span className={cardHint}>Atualizado às {updatedAt.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>}
          <button onClick={loadStats} disabled={refreshing}
            className={`${card} px-4 py-2 flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors disabled:opacity-50`}>
            <RefreshCw size={14} className={refreshing ? 'animate-spin' : ''} />
            Atualizar
          </button>
        </div>
      </div>

      <PixPendingCard toast={toast} />

      {/* KPI row */}
      <div className="grid grid-cols-2 md:grid-cols-3 2xl:grid-cols-6 gap-3 sm:gap-4">
        <OnlineUsersCard />
        <KpiCard icon={Users} tone="blue" label="Usuários" value={fmtInt(stats.totalUsers)}
          hint={`+${fmtInt(stats.newUsersToday)} hoje · +${fmtInt(stats.newUsersWeek)} em 7 dias`} />
        <KpiCard icon={Crown} tone="pink" label="Assinantes ativos" value={fmtInt(active.length)}
          hint={`${fmtInt(active.length - activeMaster)} Premium · ${fmtInt(activeMaster)} Master`} />
        <KpiCard icon={Wallet} tone="violet" label="MRR" value={overview ? fmt(overview.mrr) : '—'}
          hint={overview ? `ARR ${fmtCompact(overview.arr)}` : subsLoading ? 'Carregando…' : 'Indisponível'} />
        <KpiCard icon={TrendingUp} tone="emerald" label="Receita do mês" value={overview ? fmt(overview.monthlyReceivedBRL) : '—'}
          delta={overview && overview.lastMonthBRL > 0 ? overview.momGrowth : null}
          hint={overview ? `vs. ${fmtCompact(overview.lastMonthBRL)} no mês passado` : undefined} />
        <KpiCard icon={Percent} tone="amber" label="Conversão" value={`${conversion.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`}
          hint={`${fmtInt(active.length)} de ${fmtInt(stats.totalUsers)} contas pagam`} />
      </div>

      <AttentionCard expiring={expiring} recentlyExpired={recentlyExpired} onOpenUser={setSelectedUserId} />

      {/* Receita + plataformas */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <RevenueChartCard points={subs?.timeseries ?? []} monthBRL={overview?.monthlyReceivedBRL} loading={subsLoading} />
        <PlatformCard subscribers={active} />
      </div>

      {/* Movimento diário */}
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5">
        <SignupsChartCard stats={stats} />
        <SalesChartCard stats={stats} />
      </div>

      {/* Composição da base */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        <DonutCard title="Distribuição de planos" hint={`Conversão total: ${conversion.toLocaleString('pt-BR', { maximumFractionDigits: 1 })}%`} centerLabel="contas"
          rows={[
            { label: 'Master', value: master, color: '#7C3AED' },
            { label: 'Premium', value: premiumOnly, color: '#e91e8c' },
            { label: 'Gratuito', value: free, color: '#d1d5db' },
          ]} />
        <DonutCard title="Cadastros por plataforma" hint="Onde as contas foram criadas" centerLabel="contas"
          rows={[
            { label: 'Android', value: stats.androidUsers ?? 0, color: '#059669' },
            { label: 'iPhone', value: stats.iosUsers ?? 0, color: '#2563eb' },
            { label: 'Web', value: stats.webUsers ?? 0, color: '#f59e0b' },
            { label: 'Não informado', value: stats.unknownPlatformUsers ?? 0, color: '#d1d5db' },
          ]} />
        <RevenueByPlatformCard subs={subs} loading={subsLoading} />
      </div>

      {/* Renovações + uso */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-8 min-w-0"><RenewalsForecastCard subscribers={active} /></div>
        <div className="lg:col-span-4"><UsageCard stats={stats} /></div>
      </div>

      {/* Pessoas */}
      <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-5">
        <TopCustomersCard users={stats.topByRevenue} onOpenUser={setSelectedUserId} />
        <ActivityCard users={stats.topByActivity} onOpenUser={setSelectedUserId} />
        <NewUsersCard users={stats.recentUsers ?? []} newToday={stats.newUsersToday} onOpenUser={setSelectedUserId} />
      </div>

      {/* Assinaturas */}
      <section className="space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h3 className={cardTitle}>Assinaturas</h3>
          <p className={cardHint}>Clique em uma pessoa para ver detalhes, alterar o plano ou falar com ela</p>
        </div>
        <div className="grid grid-cols-1 2xl:grid-cols-2 gap-5">
          <PremiumSubscribersTable subscribers={active} onOpenUser={setSelectedUserId} />
          <ExpiredSubscribersTable subscribers={expired} onOpenUser={setSelectedUserId} />
        </div>
      </section>

      {/* Email */}
      <div className={`${card} px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3`}>
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-900/20 flex items-center justify-center"><Mail size={18} className="text-blue-600" /></div>
          <div>
            <p className="text-sm font-bold text-gray-900 dark:text-white">E-mail de atualização</p>
            <p className={cardHint}>Enviar para {fmtInt(stats.totalUsers)} usuários</p>
          </div>
        </div>
        <button onClick={() => setEmailModalOpen(true)}
          className="px-5 py-2.5 bg-primary-500 hover:bg-primary-600 text-white rounded-xl text-sm font-semibold transition-colors shrink-0 inline-flex items-center gap-2">
          Compor e-mail
        </button>
      </div>

      {selectedUserId && (
        <UserActionsModal
          key={selectedUserId}
          userId={selectedUserId}
          onClose={closeUser}
          toast={toast}
          onImpersonate={onImpersonate}
          onUserUpdated={() => loadStats()}
        />
      )}

      {/* Email modal */}
      {emailModalOpen && (
        <ModalOverlay onClose={() => { if (!sendingEmail) setEmailModalOpen(false); }}>
          <div className="bg-white dark:bg-gray-800 rounded-2xl w-full max-w-4xl max-h-[90vh] overflow-y-auto shadow-xl border border-gray-100 dark:border-gray-700">
            <div className="flex items-center justify-between px-6 py-4 border-b border-gray-100 dark:border-gray-700">
              <h3 className={cardTitle}>Compor e-mail</h3>
              <button onClick={() => { if (!sendingEmail) setEmailModalOpen(false); }} aria-label="Fechar" className="text-gray-400 hover:text-gray-600"><X size={18} /></button>
            </div>
            <div className="grid grid-cols-1 lg:grid-cols-2 divide-y lg:divide-y-0 lg:divide-x divide-gray-100 dark:divide-gray-700">
              <div className="p-6 space-y-4">
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1.5 uppercase tracking-wider">Assunto</label>
                  <input type="text" value={emailSubject} onChange={e => setEmailSubject(e.target.value)} className="w-full border border-gray-200 dark:border-gray-600 rounded-xl px-4 py-2.5 text-sm focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 outline-none dark:bg-gray-700 dark:text-white" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1.5 uppercase tracking-wider">Introdução</label>
                  <textarea rows={2} value={emailIntro} onChange={e => setEmailIntro(e.target.value)} className="w-full border border-gray-200 dark:border-gray-600 rounded-xl px-4 py-2.5 text-sm focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 outline-none resize-none dark:bg-gray-700 dark:text-white" />
                </div>
                <div>
                  <label className="block text-xs font-medium text-gray-500 mb-1.5 uppercase tracking-wider">Novidades (1 por linha)</label>
                  <textarea rows={5} value={emailFeatures} onChange={e => setEmailFeatures(e.target.value)} className="w-full border border-gray-200 dark:border-gray-600 rounded-xl px-4 py-2.5 text-sm focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 outline-none resize-none dark:bg-gray-700 dark:text-white" />
                </div>
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium text-gray-500 mb-1.5 uppercase tracking-wider">Botão</label>
                    <input type="text" value={emailCtaText} onChange={e => setEmailCtaText(e.target.value)} className="w-full border border-gray-200 dark:border-gray-600 rounded-xl px-4 py-2.5 text-sm focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 outline-none dark:bg-gray-700 dark:text-white" />
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-gray-500 mb-1.5 uppercase tracking-wider">URL</label>
                    <input type="url" value={emailCtaUrl} onChange={e => setEmailCtaUrl(e.target.value)} className="w-full border border-gray-200 dark:border-gray-600 rounded-xl px-4 py-2.5 text-sm focus:ring-2 focus:ring-primary-500/20 focus:border-primary-500 outline-none dark:bg-gray-700 dark:text-white" />
                  </div>
                </div>
              </div>
              <div className="p-6">
                <p className="text-xs font-medium text-gray-400 uppercase tracking-wider mb-3">Prévia</p>
                <div className="bg-gray-50 dark:bg-gray-900 rounded-xl p-4 text-sm space-y-3">
                  <div className="bg-primary-500 rounded-t-xl p-4 text-center text-white"><p className="font-bold">Precifica Doces</p><p className="text-xs opacity-80">Gestao inteligente para confeiteiros</p></div>
                  <div className="bg-white rounded-b-xl p-4 space-y-3">
                    <p className="font-semibold text-gray-800 text-sm">Ola, [Nome]!</p>
                    <p className="text-gray-600 text-xs" dangerouslySetInnerHTML={{ __html: emailIntro }} />
                    <ul className="space-y-1">{emailFeatures.split('\n').filter(Boolean).map((f, i) => (<li key={i} className="text-xs text-gray-600 flex items-start gap-1.5"><CheckCircle size={12} className="text-primary-500 mt-0.5 shrink-0" /><span>{f}</span></li>))}</ul>
                    <div className="text-center pt-2"><span className="inline-block bg-primary-500 text-white text-xs font-bold px-4 py-2 rounded-lg">{emailCtaText}</span></div>
                  </div>
                </div>
              </div>
            </div>
            <div className="px-6 py-4 border-t border-gray-100 dark:border-gray-700 flex items-center gap-3 justify-end">
              {!confirmEmail ? (
                <>
                  <button onClick={() => { if (!sendingEmail) setEmailModalOpen(false); }} className="px-4 py-2 text-sm text-gray-500 hover:text-gray-700 transition-colors">Cancelar</button>
                  <button onClick={() => setConfirmEmail(true)} className="px-5 py-2.5 bg-primary-500 hover:bg-primary-600 text-white rounded-xl text-sm font-semibold transition-colors">Enviar para {fmtInt(stats.totalUsers)} usuários</button>
                </>
              ) : (
                <>
                  <span className="text-sm text-amber-600 font-medium mr-2">Confirmar envio?</span>
                  <button onClick={() => setConfirmEmail(false)} disabled={sendingEmail} className="px-4 py-2 text-sm text-gray-500 hover:text-gray-700 disabled:opacity-50 transition-colors">Voltar</button>
                  <button onClick={async () => {
                    setSendingEmail(true);
                    try { const f = emailFeatures.split('\n').filter(Boolean); const r = await api.sendUpdateEmail({ subject: emailSubject, intro: emailIntro, features: f, ctaText: emailCtaText, ctaUrl: emailCtaUrl }); toast.success(`${r.sent} enviados, ${r.failed} falhas.`); setEmailModalOpen(false); }
                    catch (e: any) { toast.error(e.message); } finally { setSendingEmail(false); setConfirmEmail(false); }
                  }} disabled={sendingEmail}
                    className="px-5 py-2.5 bg-primary-500 hover:bg-primary-600 text-white rounded-xl text-sm font-semibold transition-colors disabled:opacity-50 flex items-center gap-2">
                    {sendingEmail && <Loader2 size={14} className="animate-spin" />}
                    {sendingEmail ? 'Enviando...' : 'Confirmar'}
                  </button>
                </>
              )}
            </div>
          </div>
        </ModalOverlay>
      )}
    </div>
  );
}
