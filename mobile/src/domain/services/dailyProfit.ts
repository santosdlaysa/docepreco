import type { Sale } from '../entities/Sale';
import type { Expense } from '../../data/api/expenseApi';

export type ProfitSummary = {
  amount: number | null;
  missingCostCount: number;
  customSaleCount: number;
};

/** Estimativa com custos atuais das receitas e despesas lançadas no dia. */
export function calculateDailyProfit(
  sales: Sale[], expenses: Expense[], costs: Record<string, number>, date: string,
): ProfitSummary {
  return calculatePeriodProfit(sales, expenses, costs, date, date);
}

export function calculatePeriodProfit(
  sales: Sale[], expenses: Expense[], costs: Record<string, number>, start: string, end: string,
): ProfitSummary {
  let profit = 0;
  let knownCount = 0;
  let missingCostCount = 0;
  let customSaleCount = 0;
  for (const sale of sales) {
    if (sale.saleDate < start || sale.saleDate > end) continue;
    const cost = sale.recipeId ? costs[sale.recipeId] : undefined;
    if (!sale.recipeId) customSaleCount++;
    if (cost === undefined || !Number.isFinite(cost)) {
      missingCostCount++;
      continue;
    }
    knownCount++;
    profit += sale.totalRevenue - cost * sale.quantitySold;
  }
  const periodExpenses = expenses.filter(e => e.expenseDate >= start && e.expenseDate <= end).reduce((sum, e) => sum + e.amount, 0);
  return {
    amount: knownCount === 0 && missingCostCount > 0 ? null : profit - periodExpenses,
    missingCostCount,
    customSaleCount,
  };
}
