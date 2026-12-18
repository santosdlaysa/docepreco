import type { Sale, Expense } from './userApi';

export type ProfitSummary = { amount: number | null; missingCostCount: number; customSaleCount: number };

export function calculateSalesProfit(sales: Sale[], expenses: Expense[], costs: Record<string, number>, start: string, end: string): ProfitSummary {
  let profit = 0;
  let knownCount = 0;
  let missingCostCount = 0;
  let customSaleCount = 0;
  for (const sale of sales) {
    if ((start && sale.saleDate < start) || (end && sale.saleDate > end)) continue;
    const cost = sale.recipeId ? costs[sale.recipeId] : undefined;
    if (!sale.recipeId) customSaleCount++;
    if (cost === undefined || !Number.isFinite(cost)) {
      missingCostCount++;
      continue;
    }
    knownCount++;
    profit += sale.totalRevenue - cost * sale.quantitySold;
  }
  const periodExpenses = expenses.filter(e => (!start || e.expenseDate >= start) && (!end || e.expenseDate <= end))
    .reduce((sum, e) => sum + e.amount, 0);
  return { amount: knownCount === 0 && missingCostCount > 0 ? null : profit - periodExpenses, missingCostCount, customSaleCount };
}
