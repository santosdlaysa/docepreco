import { useEffect, useState } from 'react';
import { api, Banner } from '../lib/api';
import { TableSkeleton, ConfirmModal, ModalOverlay, ToastFn } from '../components';
import { Info, AlertTriangle, Gift, RefreshCw, Pencil, Trash2, Power, Plus, ImagePlus, X } from 'lucide-react';
import { imageFileToJpegDataUrl } from '../lib/image';
import type { LucideIcon } from 'lucide-react';

interface Props {
  toast: ToastFn;
}

const TYPE_CONFIG: Record<Banner['type'], { label: string; color: string; icon: LucideIcon }> = {
  info:    { label: 'Info',        color: 'bg-blue-50 dark:bg-blue-900/20 border-blue-200 text-blue-700', icon: Info },
  warning: { label: 'Aviso',       color: 'bg-yellow-50 dark:bg-yellow-900/20 border-yellow-200 text-yellow-700', icon: AlertTriangle },
  promo:   { label: 'Promoção',    color: 'bg-green-50 dark:bg-green-900/20 border-green-200 text-green-700', icon: Gift },
  update:  { label: 'Atualização', color: 'bg-purple-50 dark:bg-purple-900/20 border-purple-200 text-purple-700', icon: RefreshCw },
};

function fmtDate(iso: string) {
  return new Date(iso).toLocaleString('pt-BR', {
    day: '2-digit', month: '2-digit', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

function getStatus(b: Banner): { label: string; color: string } {
  if (!b.isActive) return { label: 'Inativo', color: 'bg-gray-100 dark:bg-gray-700 text-gray-500 dark:text-gray-400' };
  const now = Date.now();
  const start = new Date(b.startsAt).getTime();
  const end = b.endsAt ? new Date(b.endsAt).getTime() : null;
  if (start > now) return { label: 'Agendado', color: 'bg-blue-100 text-blue-600' };
  if (end && end < now) return { label: 'Expirado', color: 'bg-orange-100 text-orange-600' };
  return { label: 'Ativo', color: 'bg-green-100 text-green-700' };
}

const EMPTY: Omit<Banner, 'id' | 'createdAt' | 'updatedAt'> = {
  title: '',
  message: '',
  type: 'info',
  actionUrl: null,
  startsAt: new Date().toISOString().slice(0, 16),
  endsAt: null,
  isActive: true,
  targetPlans: ['all'],
};

type TargetPlan = 'all' | 'free' | 'premium' | 'master';
const TARGET_PLAN_LABEL: Record<TargetPlan, string> = {
  all: 'Todos', free: 'Free', premium: 'Premium', master: 'Master',
};

type Audience = 'all' | 'free' | 'non_master' | 'master';
type Theme = 'teal' | 'pink' | 'purple' | 'violet';

const THEME_OPTIONS: Array<{ value: Theme; label: string; gradient: string }> = [
  { value: 'pink', label: 'Rosa (Premium)', gradient: 'linear-gradient(135deg,#FF8FC0,#E91E8C,#C42C74)' },
  { value: 'purple', label: 'Roxo (Master)', gradient: 'linear-gradient(135deg,#A97BF0,#7C3AED,#5B21B6)' },
  { value: 'violet', label: 'Vinho/roxo (Teste grátis)', gradient: 'linear-gradient(135deg,#9D174D,#7E22CE,#4C1D95)' },
  { value: 'teal', label: 'Verde (Loja Online)', gradient: 'linear-gradient(135deg,#2DD4BF,#0D9488,#0F766E)' },
];

const AUDIENCE_LABEL: Record<Audience, string> = {
  all: 'Todos',
  free: 'Não assinantes (Free)',
  non_master: 'Não-Master (Free e Premium)',
  master: 'Master',
};

/** Telas do app que o banner do carrossel pode abrir (nomes das rotas do mobile). */
const APP_SCREENS: { value: string; label: string }[] = [
  { value: 'app://Store', label: 'Loja Online' },
  { value: 'app://Paywall', label: 'Planos (assinar)' },
  { value: 'app://Paywall?plano=master', label: 'Planos (abrir no Master)' },
  { value: 'app://MyPlan', label: 'Meu plano' },
  { value: 'app://Recipes', label: 'Receitas' },
  { value: 'app://CreateRecipe', label: 'Nova receita' },
  { value: 'app://Ingredients', label: 'Ingredientes' },
  { value: 'app://Sales', label: 'Vendas' },
  { value: 'app://Orders', label: 'Encomendas' },
  { value: 'app://Clients', label: 'Clientes' },
  { value: 'app://Reports', label: 'Relatórios' },
  { value: 'app://Finance', label: 'Financeiro (Master)' },
  { value: 'app://FinancialAssistant', label: 'Assistente com IA' },
  { value: 'app://Stock', label: 'Estoque (Master)' },
  { value: 'app://SalesTips', label: 'Dicas de vendas (Master)' },
  { value: 'app://Production', label: 'Produção' },
  { value: 'app://Seasons', label: 'Datas comemorativas' },
  { value: 'app://BeginnerGuide', label: 'Guia do iniciante' },
  { value: 'app://PricingTutorial', label: 'Tutorial de precificação' },
  { value: 'app://Referral', label: 'Indique e ganhe' },
  { value: 'app://AnnounceBanner', label: 'Anunciar no carrossel' },
  { value: 'app://SupportChat', label: 'Suporte' },
];
const EXTERNAL_LINK = '__link';

const EMPTY_PLAN = {
  eyebrow: '',
  title: '',
  message: '',
  ctaLabel: '',
  audience: 'non_master' as Audience,
  theme: 'teal' as Theme,
  priority: 0,
  isActive: true,
  imageUrl: null as string | null,
  /** Destino ao tocar: 'app://Tela' ou link https. */
  actionUrl: 'app://Store',
};

export function BannersPage({ toast }: Props) {
  const [banners, setBanners] = useState<Banner[]>([]);
  const [loading, setLoading] = useState(true);
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<Banner | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [confirmDelete, setConfirmDelete] = useState<Banner | null>(null);
  const [showPlanModal, setShowPlanModal] = useState(false);
  const [editingPlan, setEditingPlan] = useState<Banner | null>(null);
  const [planForm, setPlanForm] = useState(EMPTY_PLAN);

  const load = async () => {
    try {
      const data = await api.listBanners();
      setBanners(data);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { load(); }, []);

  const openNew = () => {
    setEditing(null);
    setForm({ ...EMPTY, startsAt: new Date().toISOString().slice(0, 16) });
    setShowModal(true);
  };

  const openEdit = (b: Banner) => {
    setEditing(b);
    setForm({
      title: b.title,
      message: b.message,
      type: b.type,
      actionUrl: b.actionUrl,
      startsAt: b.startsAt.slice(0, 16),
      endsAt: b.endsAt ? b.endsAt.slice(0, 16) : null,
      isActive: b.isActive,
      targetPlans: b.targetPlans?.length ? b.targetPlans : ['all'],
    });
    setShowModal(true);
  };

  const save = async () => {
    try {
      if (editing) {
        await api.updateBanner(editing.id, form);
        toast.success('Banner atualizado!');
      } else {
        await api.createBanner(form);
        toast.success('Banner criado!');
      }
      setShowModal(false);
      load();
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const toggleActive = async (b: Banner) => {
    try {
      await api.updateBanner(b.id, { isActive: !b.isActive });
      toast.success(b.isActive ? 'Banner desativado.' : 'Banner ativado!');
      load();
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const remove = async (b: Banner) => {
    try {
      await api.deleteBanner(b.id);
      toast.success('Banner excluído.');
      load();
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const openNewPlan = () => {
    setEditingPlan(null);
    setPlanForm(EMPTY_PLAN);
    setShowPlanModal(true);
  };

  const openEditPlan = (b: Banner) => {
    setEditingPlan(b);
    setPlanForm({
      eyebrow: b.eyebrow ?? '',
      title: b.title,
      message: b.message,
      ctaLabel: b.ctaLabel ?? '',
      audience: b.audience ?? 'non_master',
      theme: b.theme ?? 'teal',
      priority: b.priority ?? 0,
      isActive: b.isActive,
      imageUrl: b.imageUrl ?? null,
      actionUrl: b.actionUrl || 'app://Store',
    });
    setShowPlanModal(true);
  };

  const pickPlanImage = async (file: File | undefined) => {
    if (!file) return;
    try {
      // 1200px de largura máx. mantém a arte nítida no celular sem pesar o carrossel.
      const dataUrl = await imageFileToJpegDataUrl(file, 1200, 0.85);
      setPlanForm(f => ({ ...f, imageUrl: dataUrl }));
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const savePlan = async () => {
    try {
      if (editingPlan) {
        await api.updateBanner(editingPlan.id, {
          title: planForm.title,
          message: planForm.message,
          eyebrow: planForm.eyebrow || null,
          ctaLabel: planForm.ctaLabel || null,
          audience: planForm.audience,
          theme: planForm.theme,
          priority: planForm.priority,
          isActive: planForm.isActive,
          imageUrl: planForm.imageUrl,
          actionUrl: planForm.actionUrl.trim(),
        });
        toast.success('Banner do carrossel atualizado!');
      } else {
        await api.createBanner({
          title: planForm.title,
          message: planForm.message,
          type: 'promo',
          eyebrow: planForm.eyebrow || null,
          ctaLabel: planForm.ctaLabel || null,
          audience: planForm.audience,
          theme: planForm.theme,
          priority: planForm.priority,
          placement: 'plan',
          isActive: planForm.isActive,
          imageUrl: planForm.imageUrl,
          actionUrl: planForm.actionUrl.trim(),
        } as any);
        toast.success('Banner do carrossel criado!');
      }
      setShowPlanModal(false);
      load();
    } catch (e: any) {
      toast.error(e.message);
    }
  };

  const notificationBanners = banners.filter(b => b.placement !== 'carousel' && b.placement !== 'plan');
  const planBanners = banners.filter(b => b.placement === 'plan');

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between flex-wrap gap-2">
        <h2 className="text-xl font-bold text-gray-900 dark:text-white">Banners</h2>
        <button
          onClick={openNew}
          className="flex items-center gap-1.5 text-sm bg-primary-500 hover:bg-primary-600 text-white px-4 py-2 rounded-lg transition-colors font-medium"
        >
          <Plus size={16} />
          Novo banner
        </button>
      </div>

      <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden overflow-x-auto">
        {loading ? (
          <TableSkeleton rows={4} cols={6} />
        ) : notificationBanners.length === 0 ? (
          <p className="text-center text-gray-400 py-10">Nenhum banner cadastrado</p>
        ) : (
          <table className="w-full text-sm min-w-[600px]">
            <thead>
              <tr className="border-b border-gray-100 dark:border-gray-700 text-left text-gray-500 dark:text-gray-400 text-xs uppercase">
                <th className="px-5 py-3">Título</th>
                <th className="px-3 py-3">Tipo</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3">Início</th>
                <th className="px-3 py-3">Fim</th>
                <th className="px-3 py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50 dark:divide-gray-700">
              {notificationBanners.map(b => {
                const typeCfg = TYPE_CONFIG[b.type];
                const TypeIcon = typeCfg.icon;
                const status = getStatus(b);
                return (
                  <tr key={b.id} className="hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
                    <td className="px-5 py-3 font-medium text-gray-900 dark:text-white">{b.title}</td>
                    <td className="px-3 py-3">
                      <span className={`inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded border ${typeCfg.color}`}>
                        <TypeIcon size={12} />
                        {typeCfg.label}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded ${status.color}`}>
                        {status.label}
                      </span>
                    </td>
                    <td className="px-3 py-3 text-gray-500 dark:text-gray-400 text-xs">{fmtDate(b.startsAt)}</td>
                    <td className="px-3 py-3 text-gray-500 dark:text-gray-400 text-xs">{b.endsAt ? fmtDate(b.endsAt) : '—'}</td>
                    <td className="px-3 py-3 text-right space-x-2">
                      <button
                        onClick={() => toggleActive(b)}
                        className={`inline-flex items-center gap-1 text-xs px-2 py-1 rounded transition-colors ${
                          b.isActive
                            ? 'bg-yellow-50 dark:bg-yellow-900/20 text-yellow-600 hover:bg-yellow-100 dark:hover:bg-yellow-900/30'
                            : 'bg-green-50 dark:bg-green-900/20 text-green-600 hover:bg-green-100 dark:hover:bg-green-900/30'
                        }`}
                      >
                        <Power size={12} />
                        {b.isActive ? 'Desativar' : 'Ativar'}
                      </button>
                      <button
                        onClick={() => openEdit(b)}
                        className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded bg-blue-50 dark:bg-blue-900/20 text-blue-600 hover:bg-blue-100 dark:hover:bg-blue-900/30 transition-colors"
                      >
                        <Pencil size={12} />
                        Editar
                      </button>
                      <button
                        onClick={() => setConfirmDelete(b)}
                        className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded bg-red-50 dark:bg-red-900/20 text-red-600 hover:bg-red-100 dark:hover:bg-red-900/30 transition-colors"
                      >
                        <Trash2 size={12} />
                        Excluir
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* ── Banners do carrossel (Loja Online / planos) ── */}
      <div className="flex items-center justify-between flex-wrap gap-2 pt-4">
        <div>
          <h2 className="text-xl font-bold text-gray-900 dark:text-white">Banners do carrossel</h2>
          <p className="text-xs text-gray-500 dark:text-gray-400">Passam no carrossel da Home do app, por público. Podem ter imagem própria e link; sem link, abrem a Loja Online.</p>
        </div>
        <button
          onClick={openNewPlan}
          className="flex items-center gap-1.5 text-sm bg-primary-500 hover:bg-primary-600 text-white px-4 py-2 rounded-lg transition-colors font-medium"
        >
          <Plus size={16} />
          Novo banner do carrossel
        </button>
      </div>

      <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 overflow-hidden overflow-x-auto">
        {loading ? (
          <TableSkeleton rows={2} cols={4} />
        ) : planBanners.length === 0 ? (
          <p className="text-center text-gray-400 py-10">Nenhum banner do carrossel cadastrado</p>
        ) : (
          <table className="w-full text-sm min-w-[600px]">
            <thead>
              <tr className="border-b border-gray-100 dark:border-gray-700 text-left text-gray-500 dark:text-gray-400 text-xs uppercase">
                <th className="px-5 py-3">Título</th>
                <th className="px-3 py-3">Público</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3 text-right">Ações</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-50 dark:divide-gray-700">
              {planBanners.map(b => {
                const status = getStatus(b);
                return (
                  <tr key={b.id} className="hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-3">
                        {b.imageUrl && <img src={b.imageUrl} alt="" className="w-20 h-10 rounded object-cover border border-gray-200 dark:border-gray-600 shrink-0" />}
                        <div>
                          <div className="font-medium text-gray-900 dark:text-white">{b.title}</div>
                          {b.eyebrow && <div className="text-[11px] uppercase tracking-wide text-gray-400">{b.eyebrow}</div>}
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      <span className="text-xs font-semibold px-2 py-0.5 rounded bg-teal-50 dark:bg-teal-900/20 text-teal-700 border border-teal-200">
                        {AUDIENCE_LABEL[b.audience ?? 'all']}
                      </span>
                    </td>
                    <td className="px-3 py-3">
                      <span className={`text-xs font-semibold px-2 py-0.5 rounded ${status.color}`}>{status.label}</span>
                    </td>
                    <td className="px-3 py-3 text-right space-x-2">
                      <button
                        onClick={() => toggleActive(b)}
                        className={`inline-flex items-center gap-1 text-xs px-2 py-1 rounded transition-colors ${
                          b.isActive
                            ? 'bg-yellow-50 dark:bg-yellow-900/20 text-yellow-600 hover:bg-yellow-100 dark:hover:bg-yellow-900/30'
                            : 'bg-green-50 dark:bg-green-900/20 text-green-600 hover:bg-green-100 dark:hover:bg-green-900/30'
                        }`}
                      >
                        <Power size={12} />
                        {b.isActive ? 'Desativar' : 'Ativar'}
                      </button>
                      <button
                        onClick={() => openEditPlan(b)}
                        className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded bg-blue-50 dark:bg-blue-900/20 text-blue-600 hover:bg-blue-100 dark:hover:bg-blue-900/30 transition-colors"
                      >
                        <Pencil size={12} />
                        Editar
                      </button>
                      <button
                        onClick={() => setConfirmDelete(b)}
                        className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded bg-red-50 dark:bg-red-900/20 text-red-600 hover:bg-red-100 dark:hover:bg-red-900/30 transition-colors"
                      >
                        <Trash2 size={12} />
                        Excluir
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {/* Confirm Delete */}
      <ConfirmModal
        open={!!confirmDelete}
        title="Excluir banner"
        message={`Tem certeza que deseja excluir o banner "${confirmDelete?.title}"?`}
        confirmLabel="Excluir"
        confirmColor="red"
        onConfirm={() => { if (confirmDelete) remove(confirmDelete); setConfirmDelete(null); }}
        onCancel={() => setConfirmDelete(null)}
      />

      {/* Modal */}
      {showModal && (
        <ModalOverlay onClose={() => setShowModal(false)}>
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-xl w-full max-w-lg p-6">
            <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-4">
              {editing ? 'Editar banner' : 'Novo banner'}
            </h3>
            <div className="space-y-3">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">Título</label>
                <input
                  className="w-full border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 text-sm focus:border-primary-400 focus:ring-1 focus:ring-primary-400 outline-none dark:bg-gray-700 dark:text-white dark:placeholder-gray-400"
                  value={form.title}
                  onChange={e => setForm({ ...form, title: e.target.value })}
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">Mensagem</label>
                <textarea
                  className="w-full border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 text-sm focus:border-primary-400 focus:ring-1 focus:ring-primary-400 outline-none dark:bg-gray-700 dark:text-white dark:placeholder-gray-400"
                  rows={3}
                  value={form.message}
                  onChange={e => setForm({ ...form, message: e.target.value })}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">Tipo</label>
                  <select
                    className="w-full border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 text-sm focus:border-primary-400 outline-none dark:bg-gray-700 dark:text-white"
                    value={form.type}
                    onChange={e => setForm({ ...form, type: e.target.value as Banner['type'] })}
                  >
                    <option value="info">Info</option>
                    <option value="warning">Aviso</option>
                    <option value="promo">Promoção</option>
                    <option value="update">Atualização</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">URL de ação (opcional)</label>
                  <input
                    className="w-full border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 text-sm focus:border-primary-400 outline-none dark:bg-gray-700 dark:text-white dark:placeholder-gray-400"
                    value={form.actionUrl ?? ''}
                    onChange={e => setForm({ ...form, actionUrl: e.target.value || null })}
                    placeholder="https://..."
                  />
                </div>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">Início</label>
                  <input
                    type="datetime-local"
                    className="w-full border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 text-sm focus:border-primary-400 outline-none dark:bg-gray-700 dark:text-white"
                    value={form.startsAt}
                    onChange={e => setForm({ ...form, startsAt: e.target.value })}
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">Fim (opcional)</label>
                  <input
                    type="datetime-local"
                    className="w-full border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 text-sm focus:border-primary-400 outline-none dark:bg-gray-700 dark:text-white"
                    value={form.endsAt ?? ''}
                    onChange={e => setForm({ ...form, endsAt: e.target.value || null })}
                  />
                </div>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">Exibir para quais planos?</label>
                <div className="flex flex-wrap gap-3 text-sm text-gray-700 dark:text-gray-200">
                  {(['all', 'free', 'premium', 'master'] as TargetPlan[]).map(plan => {
                    const targets = (form.targetPlans ?? ['all']) as TargetPlan[];
                    const selected = targets.includes(plan);
                    return (
                      <label key={plan} className="flex items-center gap-1.5 cursor-pointer">
                        <input type="checkbox" checked={selected} onChange={() => {
                          if (plan === 'all') setForm({ ...form, targetPlans: ['all'] });
                          else {
                            const next = targets.filter(p => p !== 'all' && p !== plan);
                            setForm({ ...form, targetPlans: (selected ? (next.length ? next : ['all']) : [...next, plan]) as TargetPlan[] });
                          }
                        }} />
                        {TARGET_PLAN_LABEL[plan]}
                      </label>
                    );
                  })}
                </div>
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">Você pode escolher um ou vários planos.</p>
              </div>
            </div>
            <div className="flex justify-end gap-3 mt-6">
              <button
                onClick={() => setShowModal(false)}
                className="text-sm px-4 py-2 rounded-lg text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={save}
                disabled={!form.title || !form.message}
                className="text-sm bg-primary-500 hover:bg-primary-600 disabled:bg-gray-300 text-white px-4 py-2 rounded-lg transition-colors font-medium"
              >
                {editing ? 'Salvar' : 'Criar'}
              </button>
            </div>
          </div>
        </ModalOverlay>
      )}

      {/* Modal — Banner do carrossel */}
      {showPlanModal && (
        <ModalOverlay onClose={() => setShowPlanModal(false)}>
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-xl w-full max-w-lg p-6">
            <h3 className="text-lg font-bold text-gray-900 dark:text-white mb-4">
              {editingPlan ? 'Editar banner do carrossel' : 'Novo banner do carrossel'}
            </h3>
            <div className="space-y-3">
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">Imagem (opcional)</label>
                {planForm.imageUrl ? (
                  <div className="relative">
                    <img src={planForm.imageUrl} alt="Prévia do banner" className="w-full aspect-[2/1] object-cover rounded-xl border border-gray-200 dark:border-gray-600" />
                    <button
                      type="button"
                      onClick={() => setPlanForm({ ...planForm, imageUrl: null })}
                      className="absolute top-2 right-2 inline-flex items-center gap-1 text-xs bg-black/60 hover:bg-black/75 text-white px-2 py-1 rounded"
                    >
                      <X size={12} /> Remover
                    </button>
                  </div>
                ) : (
                  <label className="flex flex-col items-center justify-center gap-1 w-full aspect-[2/1] border-2 border-dashed border-gray-300 dark:border-gray-600 rounded-xl cursor-pointer text-gray-500 dark:text-gray-400 hover:border-primary-400 hover:text-primary-500 transition-colors">
                    <ImagePlus size={24} />
                    <span className="text-sm font-medium">Escolher imagem</span>
                    <span className="text-xs">Formato horizontal, ex: 1200 × 600 px</span>
                    <input type="file" accept="image/*" className="hidden" onChange={e => { void pickPlanImage(e.target.files?.[0]); e.target.value = ''; }} />
                  </label>
                )}
                <p className="text-xs text-gray-500 dark:text-gray-400 mt-1">Com imagem, o app mostra só a arte (os textos abaixo ficam como identificação no painel).</p>
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">Chamada (texto pequeno acima)</label>
                <input
                  className="w-full border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 text-sm focus:border-primary-400 focus:ring-1 focus:ring-primary-400 outline-none dark:bg-gray-700 dark:text-white dark:placeholder-gray-400"
                  value={planForm.eyebrow}
                  onChange={e => setPlanForm({ ...planForm, eyebrow: e.target.value })}
                  placeholder="Ex: NOVA FUNCIONALIDADE"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">Título</label>
                <input
                  className="w-full border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 text-sm focus:border-primary-400 focus:ring-1 focus:ring-primary-400 outline-none dark:bg-gray-700 dark:text-white dark:placeholder-gray-400"
                  value={planForm.title}
                  onChange={e => setPlanForm({ ...planForm, title: e.target.value })}
                  placeholder="Ex: Receba pedidos pelo seu link"
                />
              </div>
              <div>
                <label className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">Descrição</label>
                <textarea
                  className="w-full border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 text-sm focus:border-primary-400 focus:ring-1 focus:ring-primary-400 outline-none dark:bg-gray-700 dark:text-white dark:placeholder-gray-400"
                  rows={3}
                  value={planForm.message}
                  onChange={e => setPlanForm({ ...planForm, message: e.target.value })}
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">Texto do botão</label>
                  <input
                    className="w-full border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 text-sm focus:border-primary-400 outline-none dark:bg-gray-700 dark:text-white dark:placeholder-gray-400"
                    value={planForm.ctaLabel}
                    onChange={e => setPlanForm({ ...planForm, ctaLabel: e.target.value })}
                    placeholder="Ex: Conhecer o Master"
                  />
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">Para onde vai ao tocar</label>
                  <select
                    className="w-full border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 text-sm focus:border-primary-400 outline-none dark:bg-gray-700 dark:text-white"
                    value={planForm.actionUrl.startsWith('app://') ? planForm.actionUrl : EXTERNAL_LINK}
                    onChange={e => setPlanForm({ ...planForm, actionUrl: e.target.value === EXTERNAL_LINK ? 'https://' : e.target.value })}
                  >
                    {APP_SCREENS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
                    {planForm.actionUrl.startsWith('app://') && !APP_SCREENS.some(o => o.value === planForm.actionUrl) && (
                      <option value={planForm.actionUrl}>{planForm.actionUrl.slice('app://'.length)}</option>
                    )}
                    <option value={EXTERNAL_LINK}>Link externo (site, WhatsApp, Instagram…)</option>
                  </select>
                </div>
                {!planForm.actionUrl.startsWith('app://') && (
                  <div className="sm:col-span-2">
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">Link externo</label>
                    <input
                      className="w-full border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 text-sm focus:border-primary-400 outline-none dark:bg-gray-700 dark:text-white dark:placeholder-gray-400"
                      value={planForm.actionUrl}
                      onChange={e => setPlanForm({ ...planForm, actionUrl: e.target.value })}
                      placeholder="https://wa.me/55..."
                    />
                  </div>
                )}
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">Público</label>
                  <select
                    className="w-full border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 text-sm focus:border-primary-400 outline-none dark:bg-gray-700 dark:text-white"
                    value={planForm.audience}
                    onChange={e => setPlanForm({ ...planForm, audience: e.target.value as Audience })}
                  >
                    <option value="all">Todos</option>
                    <option value="free">Não assinantes (Free)</option>
                    <option value="non_master">Não-Master (Free e Premium)</option>
                    <option value="master">Master</option>
                  </select>
                </div>
                <div>
                  <label className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">Ordem (maior aparece primeiro)</label>
                  <input
                    type="number"
                    className="w-full border border-gray-300 dark:border-gray-600 rounded-lg px-3 py-2 text-sm focus:border-primary-400 outline-none dark:bg-gray-700 dark:text-white"
                    value={planForm.priority}
                    onChange={e => setPlanForm({ ...planForm, priority: parseInt(e.target.value) || 0 })}
                  />
                </div>
                {!planForm.imageUrl && (
                  <div className="sm:col-span-2">
                    <label className="block text-sm font-medium text-gray-700 dark:text-gray-200 mb-1">Cor do banner (quando não tem imagem)</label>
                    <div className="flex flex-wrap gap-2">
                      {THEME_OPTIONS.map(t => (
                        <button
                          key={t.value}
                          type="button"
                          onClick={() => setPlanForm({ ...planForm, theme: t.value })}
                          className={`flex items-center gap-2 px-3 py-1.5 rounded-lg border text-xs font-medium ${planForm.theme === t.value ? 'border-primary-500 ring-2 ring-primary-200' : 'border-gray-300 dark:border-gray-600'}`}
                        >
                          <span className="w-5 h-5 rounded-full" style={{ background: t.gradient }} />
                          {t.label}
                        </button>
                      ))}
                    </div>
                    <p className="text-xs text-gray-500 mt-1">Dica: use <code>{'{preco_premium}'}</code> ou <code>{'{preco_master}'}</code> no texto para mostrar o preço atual do plano.</p>
                  </div>
                )}
              </div>
              <label className="flex items-center gap-2 text-sm font-medium text-gray-700 dark:text-gray-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={planForm.isActive}
                  onChange={e => setPlanForm({ ...planForm, isActive: e.target.checked })}
                  className="rounded"
                />
                Ativo
              </label>
            </div>
            <div className="flex justify-end gap-3 mt-6">
              <button
                onClick={() => setShowPlanModal(false)}
                className="text-sm px-4 py-2 rounded-lg text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-gray-700 transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={savePlan}
                disabled={!planForm.title || (!planForm.message && !planForm.imageUrl) || (!planForm.actionUrl.startsWith('app://') && !/^https:\/\/\S+\.\S+/i.test(planForm.actionUrl.trim()))}
                className="text-sm bg-primary-500 hover:bg-primary-600 disabled:bg-gray-300 text-white px-4 py-2 rounded-lg transition-colors font-medium"
              >
                {editingPlan ? 'Salvar' : 'Criar'}
              </button>
            </div>
          </div>
        </ModalOverlay>
      )}
    </div>
  );
}
