import { useEffect, useState, useCallback } from 'react';
import { Trash2, ShoppingCart, Pencil } from 'lucide-react';
import { userApi, Sale, Recipe, CreateSaleDTO, UpdateSaleDTO } from '../userApi';
import { ToastFn, ConfirmModal, ModalOverlay, TableSkeleton } from '../../components';
import { formatBRL, formatDate, todayISO } from '../format';
import { Header, EmptyState, FormField, FormActions, inputClass, iconBtn, iconBtnDanger } from './IngredientsPage';
import { parseLocaleNumber } from '../number';
import { deductStockForItems, reverseStockForItems } from '../stockDeduction';
import { getCustomProducts, addCustomProduct, computeDiscountAmount, DiscountType } from '../customProducts';
import { useTranslation } from 'react-i18next';
import { salesInDateRange } from '../salesDateRange';
import { calculateSalesProfit, type ProfitSummary } from '../salesProfit';

const PAYMENT_KEYS = ['pix', 'dinheiro', 'credito', 'debito', 'cartao'];

export function SalesPage({ toast }: { toast: ToastFn }) {
  const { t } = useTranslation('ops');
  const [sales, setSales] = useState<Sale[]>([]);
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<Sale | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [startDate, setStartDate] = useState('');
  const [endDate, setEndDate] = useState('');
  const [profit, setProfit] = useState<ProfitSummary | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [s, r] = await Promise.all([userApi.listSales(), userApi.listRecipes()]);
      setSales(s);
      setRecipes(r);
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, [toast]);

  useEffect(() => {
    load();
  }, [load]);

  const invalidRange = !!(startDate && endDate && endDate < startDate);
  const visibleSales = invalidRange ? [] : salesInDateRange(sales, startDate, endDate);
  const total = visibleSales.reduce((sum, s) => sum + (s.totalRevenue || 0), 0);

  useEffect(() => {
    let cancelled = false;
    setProfit(null);
    if ((!startDate && !endDate) || (startDate && endDate && endDate < startDate) || loading) return;
    const selected = salesInDateRange(sales, startDate, endDate);
    const ids = [...new Set(selected.map(s => s.recipeId).filter(Boolean))];
    void Promise.all([
      userApi.listExpenses(),
      Promise.all(ids.map(async id => {
        try { return [id, (await userApi.calculateRecipe(id)).costPerUnit] as const; }
        catch { return null; }
      })),
    ]).then(([expenses, entries]) => {
      const costs = Object.fromEntries(entries.filter((entry): entry is readonly [string, number] => entry !== null));
      if (!cancelled) setProfit(calculateSalesProfit(sales, expenses, costs, startDate, endDate));
    }).catch(() => { if (!cancelled) setProfit(null); });
    return () => { cancelled = true; };
  }, [sales, startDate, endDate, loading]);

  const handleDelete = async () => {
    if (!confirmId) return;
    try {
      await userApi.deleteSale(confirmId);
      toast.success(t('sales.deleted'));
      setConfirmId(null);
      load();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  return (
    <div>
      <Header
        title={t('sales.title')}
        subtitle={t('sales.subtitle', { count: visibleSales.length, total: formatBRL(total) })}
        onAdd={() => setCreating(true)}
        addLabel={t('sales.register')}
      />

      <div className="mb-4 flex flex-wrap items-end gap-3 rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800">
        <label className="text-sm text-gray-700 dark:text-gray-200">
          {t('sales.filterFrom')}
          <input type="date" value={startDate} onChange={e => {
            const value = e.target.value;
            if (!endDate || endDate === startDate) setEndDate(value);
            setStartDate(value);
          }} className={`${inputClass} mt-1 block`} />
        </label>
        <label className="text-sm text-gray-700 dark:text-gray-200">
          {t('sales.filterTo')}
          <input type="date" value={endDate} min={startDate || undefined} onChange={e => setEndDate(e.target.value)} className={`${inputClass} mt-1 block`} />
        </label>
        {(startDate || endDate) && <button type="button" onClick={() => { setStartDate(''); setEndDate(''); }} className="px-3 py-2 text-sm font-medium text-primary-600">{t('sales.clearFilter')}</button>}
        {invalidRange && <p role="alert" className="text-sm text-red-600">{t('sales.invalidRange')}</p>}
      </div>

      {(startDate || endDate) && !invalidRange && (
        <div className="mb-4 rounded-xl border border-gray-200 bg-white p-4 dark:border-gray-700 dark:bg-gray-800" aria-live="polite">
          <p className="text-sm text-gray-600 dark:text-gray-300">{profit?.missingCostCount ? t('sales.partialProfit') : t('sales.estimatedProfit')}</p>
          <p className="text-2xl font-bold text-green-600 dark:text-green-400">{profit?.amount == null ? t('sales.profitUnavailable') : formatBRL(profit.amount)}</p>
          {!!profit?.missingCostCount && <p className="text-sm text-gray-600 dark:text-gray-300">{t('sales.missingCost', { count: profit.missingCostCount, custom: profit.customSaleCount })}</p>}
        </div>
      )}

      {loading ? (
        <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700">
          <TableSkeleton rows={6} cols={3} />
        </div>
      ) : visibleSales.length === 0 ? (
        <EmptyState icon={ShoppingCart} text={startDate || endDate ? t('sales.noMatches') : t('sales.empty')} />
      ) : (
        <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 divide-y divide-gray-100 dark:divide-gray-700">
          {visibleSales.map(s => (
            <div key={s.id} className="flex items-center gap-3 px-4 py-3">
              <div className="flex-1 min-w-0">
                <p className="font-medium text-gray-900 dark:text-white truncate">
                  {s.recipeName}
                  {s.orderId && (
                    <span className="ml-2 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-pink-100 text-pink-700 dark:bg-pink-900/40 dark:text-pink-300">
                      {t('sales.orderBadge')}
                    </span>
                  )}
                </p>
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {s.quantitySold}× · {formatDate(s.saleDate)}
                  {s.paymentMethod ? ` · ${PAYMENT_KEYS.includes(s.paymentMethod) ? t(`pay.${s.paymentMethod}`) : s.paymentMethod}` : ''}
                  {s.clientName && !s.orderId ? ` · ${t('sales.soldTo', { name: s.clientName })}` : ''}
                  {s.notes ? ` · ${s.notes}` : ''}
                </p>
                {!s.recipeId && <p className="text-xs text-gray-500 dark:text-gray-400">{t('sales.customNoCost')}</p>}
              </div>
              <span className="font-semibold text-green-600 dark:text-green-400">{formatBRL(s.totalRevenue)}</span>
              <button onClick={() => setEditing(s)} className={iconBtn} title={t('sales.edit')}>
                <Pencil size={16} />
              </button>
              <button onClick={() => setConfirmId(s.id)} className={iconBtnDanger} title={t('sales.delete')}>
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </div>
      )}

      {creating && (
        <SaleForm
          recipes={recipes}
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            load();
          }}
          toast={toast}
        />
      )}

      {editing && (
        <SaleForm
          recipes={recipes}
          sale={editing}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            load();
          }}
          toast={toast}
        />
      )}

      <ConfirmModal
        open={!!confirmId}
        title={t('sales.delete')}
        message={t('sales.confirmMsg')}
        onConfirm={handleDelete}
        onCancel={() => setConfirmId(null)}
      />
    </div>
  );
}

export function SaleForm({
  recipes: allRecipes,
  sale,
  onClose,
  onSaved,
  toast,
}: {
  /** Todas as receitas; o formulário oferece só os produtos (bases não se vendem). */
  recipes: Recipe[];
  /** Quando presente, o formulário edita esta venda em vez de criar uma nova. */
  sale?: Sale;
  onClose: () => void;
  onSaved: () => void;
  toast: ToastFn;
}) {
  const { t } = useTranslation('ops');
  const editing = !!sale;
  // Bases (massas, recheios…) não aparecem para vender — exceto a receita de uma
  // venda antiga em edição que depois virou base.
  const recipes = allRecipes.filter(r => r.isProduct !== false || r.id === sale?.recipeId);
  // Venda nova: receita ou produto avulso (sem ficha técnica), igual ao app.
  // Venda existente sem receita: a identidade não é editável, preservamos productName.
  const [mode, setMode] = useState<'recipe' | 'custom'>(editing && !sale!.recipeId ? 'custom' : 'recipe');
  const isCustom = mode === 'custom';
  const [customName, setCustomName] = useState(editing && !sale!.recipeId ? sale!.recipeName : '');
  const [savedProducts] = useState(getCustomProducts);
  const [discountType, setDiscountType] = useState<DiscountType>('fixed');
  const [discountValue, setDiscountValue] = useState(sale?.discount ? String(sale.discount).replace('.', ',') : '');
  const [recipeId, setRecipeId] = useState(sale?.recipeId || recipes[0]?.id || '');
  const [quantity, setQuantity] = useState(sale ? String(sale.quantitySold) : '1');
  const [price, setPrice] = useState(sale ? String(sale.salePrice) : '');
  const [date, setDate] = useState(sale?.saleDate ?? todayISO());
  const [clientName, setClientName] = useState(sale?.clientName ?? '');
  const [notes, setNotes] = useState(sale?.notes ?? '');
  const initialPayment = sale?.paymentMethod && sale.paymentMethod !== 'cartao' ? sale.paymentMethod : 'dinheiro';
  const [paymentMethod, setPaymentMethod] = useState<'dinheiro' | 'credito' | 'debito' | 'pix'>(initialPayment);
  const [saving, setSaving] = useState(false);

  const warnLowStock = (names: string[]) => {
    if (names.length > 0) toast.warning(t('lowStock', { names: names.join(', ') }));
  };

  const qtyNum = parseLocaleNumber(quantity) || 1;
  const subtotal = qtyNum * parseLocaleNumber(price);
  const discountAmount = computeDiscountAmount(subtotal, discountType, parseLocaleNumber(discountValue));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isCustom && !recipeId) return toast.error(t('sales.errRecipe'));
    if (isCustom && !customName.trim()) return toast.error(t('sales.errProduct'));
    setSaving(true);
    try {
      if (editing) {
        const data: UpdateSaleDTO = {
          recipeId: isCustom ? null : recipeId,
          productName: isCustom ? customName.trim() : undefined,
          quantitySold: qtyNum,
          salePrice: parseLocaleNumber(price),
          discount: discountAmount,
          saleDate: date,
          clientName: clientName.trim() || undefined,
          notes: notes.trim() || undefined,
          paymentMethod,
        };
        await userApi.updateSale(sale!.id, data);
        toast.success(t('sales.updated'));
        // Mudou receita ou quantidade: estorna a baixa antiga e aplica a nova (igual ao app).
        const newQty = data.quantitySold ?? 1;
        if (!isCustom && (sale!.recipeId !== recipeId || sale!.quantitySold !== newQty)) {
          if (sale!.recipeId) await reverseStockForItems([{ recipeId: sale!.recipeId, quantity: sale!.quantitySold }]);
          warnLowStock(await deductStockForItems([{ recipeId, quantity: newQty }]));
        }
      } else {
        const data: CreateSaleDTO = {
          recipeId: isCustom ? null : recipeId,
          productName: isCustom ? customName.trim() : undefined,
          discount: discountAmount || undefined,
          quantitySold: qtyNum,
          salePrice: parseLocaleNumber(price),
          saleDate: date,
          clientName: clientName.trim() || undefined,
          notes: notes.trim() || undefined,
          paymentMethod,
        };
        await userApi.createSale(data);
        toast.success(t('sales.registered'));
        if (isCustom) addCustomProduct(customName);
        else warnLowStock(await deductStockForItems([{ recipeId, quantity: data.quantitySold }]));
      }
      onSaved();
    } catch (err) {
      toast.error((err as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <ModalOverlay onClose={onClose}>
      <form onSubmit={submit} className="bg-white dark:bg-gray-800 rounded-2xl shadow-xl p-6 space-y-4">
        <h3 className="font-bold text-lg text-gray-900 dark:text-white">{editing ? t('sales.edit') : t('sales.register')}</h3>

        {!editing && (
          <div className="grid grid-cols-2 gap-1 rounded-xl bg-gray-100 dark:bg-gray-700/50 p-1">
            {([['recipe', t('sales.recipe')], ['custom', t('sales.custom')]] as const).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => setMode(m)}
                className={`rounded-lg py-2 text-sm font-semibold transition-colors ${
                  mode === m ? 'bg-white dark:bg-gray-800 text-primary-600 shadow-sm' : 'text-gray-500 dark:text-gray-400'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        )}

        {isCustom ? (
          <FormField label={t('sales.product')}>
            {editing ? (
              <input value={sale!.recipeName} disabled className={`${inputClass} opacity-70`} />
            ) : (
              <>
                <input
                  value={customName}
                  onChange={e => setCustomName(e.target.value)}
                  list="custom-products"
                  placeholder={t('sales.productPh')}
                  className={inputClass}
                  autoFocus
                />
                <datalist id="custom-products">
                  {savedProducts.map(n => <option key={n} value={n} />)}
                </datalist>
              </>
            )}
          </FormField>
        ) : recipes.length === 0 ? (
          <p className="text-sm text-gray-500">{t('sales.noRecipes')}</p>
        ) : (
          <FormField label={t('sales.recipe')}>
            <select value={recipeId} onChange={e => setRecipeId(e.target.value)} className={inputClass}>
              {recipes.map(r => (
                <option key={r.id} value={r.id}>
                  {r.name}
                </option>
              ))}
            </select>
          </FormField>
        )}

        <div className="grid grid-cols-2 gap-3">
          <FormField label={t('sales.qty')}>
            <input
              type="text"
              inputMode="numeric"
              step="any"
              value={quantity}
              onChange={e => setQuantity(e.target.value)}
              className={inputClass}
            />
          </FormField>
          <FormField label={t('sales.unitPrice')}>
            <input
              type="text"
              inputMode="decimal"
              value={price}
              onChange={e => setPrice(e.target.value)}
              className={inputClass}
            />
          </FormField>
        </div>

        <FormField label={t('sales.discount')}>
          <div className="flex gap-2">
            <select value={discountType} onChange={e => setDiscountType(e.target.value as DiscountType)} className={`${inputClass} w-24 shrink-0`}>
              <option value="fixed">{t('sales.discFixed')}</option>
              <option value="percent">%</option>
            </select>
            <input
              type="text"
              inputMode="decimal"
              value={discountValue}
              onChange={e => setDiscountValue(e.target.value)}
              placeholder="0"
              className={inputClass}
            />
          </div>
        </FormField>
        {subtotal > 0 && (
          <p className="text-sm text-gray-600 dark:text-gray-300 -mt-2">
            {t('sales.total')} <span className="font-semibold text-gray-900 dark:text-white">{formatBRL(subtotal - discountAmount)}</span>
            {discountAmount > 0 && <span className="text-xs text-gray-500"> {t('sales.discountOf', { amount: formatBRL(discountAmount) })}</span>}
          </p>
        )}

        <div className="grid grid-cols-2 gap-3">
          <FormField label={t('sales.date')}>
            <input type="date" value={date} onChange={e => setDate(e.target.value)} className={inputClass} />
          </FormField>
          <FormField label={t('sales.payment')}>
            <select value={paymentMethod} onChange={e => setPaymentMethod(e.target.value as 'dinheiro' | 'credito' | 'debito' | 'pix')} className={inputClass}>
              <option value="dinheiro">{t('pay.dinheiro')}</option>
              <option value="credito">{t('pay.credito')}</option>
              <option value="debito">{t('pay.debito')}</option>
              <option value="pix">{t('pay.PIX')}</option>
            </select>
          </FormField>
        </div>

        <FormField label={t('sales.soldToLabel')}>
          <input
            value={clientName}
            onChange={e => setClientName(e.target.value)}
            placeholder={t('sales.soldToPh')}
            className={inputClass}
          />
        </FormField>

        <FormField label={t('sales.notes')}>
          <input value={notes} onChange={e => setNotes(e.target.value)} className={inputClass} />
        </FormField>

        <FormActions saving={saving} onClose={onClose} />
      </form>
    </ModalOverlay>
  );
}
