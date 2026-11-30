import { useId, useState } from 'react';
import { Calculator } from 'lucide-react';
import { parseLocaleNumber } from '../user/number';

const currency = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });
const percentage = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 2 });
const initialValues = { cost: '48,00', yield: '24', markup: '50' };
const fields = [
  { name: 'cost', label: 'Custo da receita', accessibleLabel: 'Custo da receita em reais', prefix: 'R$', inputMode: 'decimal' },
  { name: 'yield', label: 'Rendimento', accessibleLabel: 'Rendimento em unidades', suffix: 'un.', inputMode: 'numeric' },
  { name: 'markup', label: 'Acréscimo', accessibleLabel: 'Acréscimo em porcentagem', suffix: '%', inputMode: 'decimal' },
] as const;

function parseDecimal(input: string): number {
  const value = input.trim();
  if (/^\d+(?:[,.]\d{1,2})?$/.test(value)) return parseLocaleNumber(value);
  if (/^\d{1,3}(?:\.\d{3})+(?:,\d{1,2})?$/.test(value)) {
    return parseLocaleNumber(value.replace(/\./g, ''));
  }
  return NaN;
}

function calculatePriceReference(totalCost: number, quantity: number, markup: number) {
  if (!Number.isFinite(totalCost) || totalCost <= 0 || !Number.isSafeInteger(quantity) || quantity < 1
    || !Number.isFinite(markup) || markup < 0) return null;

  const totalCents = Math.round(totalCost * 100);
  const numerator = totalCents * (10_000 + Math.round(markup * 100));
  const denominator = quantity * 10_000;
  if (!Number.isSafeInteger(numerator) || !Number.isSafeInteger(denominator) || totalCents < 1) return null;

  // Round up to a sellable cent, then calculate the margin on that actual price.
  const priceCents = Math.ceil(numerator / denominator);
  const costCentsPerUnit = totalCents / quantity;
  return {
    suggestedPrice: priceCents / 100,
    costPerUnit: costCentsPerUnit / 100,
    margin: (priceCents - costCentsPerUnit) / priceCents,
  };
}

export function PriceCalculator() {
  const id = useId();
  const [values, setValues] = useState(initialValues);
  const cost = parseDecimal(values.cost);
  const quantity = /^\d+$/.test(values.yield.trim()) ? Number(values.yield) : NaN;
  const markup = parseDecimal(values.markup);
  const errors = {
    cost: !Number.isFinite(cost) || cost <= 0 ? 'Informe um custo maior que zero.' : '',
    yield: !Number.isSafeInteger(quantity) || quantity < 1 ? 'Informe a quantidade inteira de unidades.' : '',
    markup: !Number.isFinite(markup) || markup < 0 ? 'Informe um acréscimo de zero ou mais.' : '',
  };
  const result = calculatePriceReference(cost, quantity, markup);

  return (
    <section
      id="calculadora"
      aria-labelledby={id + '-title'}
      className="min-w-0 scroll-mt-24 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-6 dark:border-gray-800 dark:bg-gray-900"
    >
      <div className="flex items-start gap-3">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-primary-50 text-primary-700 dark:bg-primary-900/30 dark:text-primary-300">
          <Calculator size={21} aria-hidden="true" />
        </span>
        <div>
          <h2 id={id + '-title'} className="text-xl font-bold tracking-tight">
            Calculadora de preço
          </h2>
          <p className="mt-1 text-sm text-gray-600 dark:text-gray-300">
            Edite os valores do exemplo para simular a sua receita.
          </p>
        </div>
      </div>

      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {fields.map((field) => {
          const inputId = id + '-' + field.name;
          const error = errors[field.name];
          const descriptionIds = [
            field.name === 'markup' ? id + '-markup-hint' : null,
            error ? inputId + '-error' : null,
          ].filter(Boolean).join(' ');
          return (
            <div key={field.name} className={field.name === 'cost' ? 'col-span-2 min-w-0 sm:col-span-1' : 'min-w-0'}>
              <label htmlFor={inputId} className="block text-sm font-semibold text-gray-800 dark:text-gray-100">
                {field.label}
              </label>
              <div className="mt-1.5 flex min-w-0 items-center rounded-lg border border-gray-300 dark:border-gray-700">
                {'prefix' in field && <span aria-hidden="true" className="pl-2.5 text-sm text-gray-500 dark:text-gray-400">{field.prefix}</span>}
                <input
                  id={inputId}
                  type="text"
                  inputMode={field.inputMode}
                  value={values[field.name]}
                  onChange={(event) => {
                    const value = event.target.value;
                    setValues(previous => ({ ...previous, [field.name]: value }));
                  }}
                  aria-label={field.accessibleLabel}
                  aria-describedby={descriptionIds || undefined}
                  aria-invalid={error ? true : undefined}
                  maxLength={16}
                  className="min-h-11 min-w-0 flex-1 rounded-lg bg-transparent px-2.5 text-base font-semibold tabular-nums outline-none focus-visible:ring-2 focus-visible:ring-primary-500"
                />
                {'suffix' in field && <span aria-hidden="true" className="pr-2.5 text-sm text-gray-500 dark:text-gray-400">{field.suffix}</span>}
              </div>
              {error && <p id={inputId + '-error'} className="mt-1 text-xs text-red-700 dark:text-red-300">{error}</p>}
            </div>
          );
        })}
      </div>
      <p id={id + '-markup-hint'} className="mt-2 text-xs text-gray-600 dark:text-gray-400">
        O acréscimo é aplicado sobre o custo de cada unidade.
      </p>

      <div aria-live="polite" aria-atomic="true" className="mt-4">
        {result ? (
          <>
            <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 rounded-xl bg-primary-50 px-4 py-3 dark:bg-primary-900/30">
              <p className="text-sm font-semibold text-primary-800 dark:text-primary-200">Preço sugerido por unidade</p>
              <p className="break-all text-2xl font-extrabold tabular-nums text-primary-800 dark:text-primary-200 sm:text-3xl">{currency.format(result.suggestedPrice)}</p>
            </div>
            <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
              <div>
                <dt className="text-gray-600 dark:text-gray-400">Custo por unidade</dt>
                <dd className="mt-0.5 break-all font-bold tabular-nums">
                  {result.costPerUnit < 0.01 ? 'Menos de R$ 0,01' : currency.format(result.costPerUnit)}
                </dd>
              </div>
              <div>
                <dt className="text-gray-600 dark:text-gray-400">Margem sobre a venda</dt>
                <dd className="mt-0.5 font-bold tabular-nums">{percentage.format(result.margin)}</dd>
              </div>
            </dl>
          </>
        ) : (
          <p className="rounded-xl bg-gray-100 px-4 py-4 text-sm text-gray-700 dark:bg-gray-800 dark:text-gray-300">
            {Object.values(errors).some(Boolean)
              ? 'Confira os campos para ver o preço sugerido.'
              : 'Os valores estão altos demais para a simulação. Reduza o custo, o rendimento ou o acréscimo.'}
          </p>
        )}
      </div>

      <p className="mt-4 border-t border-gray-100 pt-3 text-xs leading-relaxed text-gray-600 dark:border-gray-800 dark:text-gray-400">
        Inclua ingredientes, embalagem e mão de obra no custo. O preço é arredondado para cima ao centavo.
      </p>
    </section>
  );
}
