const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const source = fs.readFileSync(path.join(__dirname, '../src/domain/services/dailyProfit.ts'), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const moduleExports = {};
new Function('exports', code)(moduleExports);
const { calculateDailyProfit, calculatePeriodProfit } = moduleExports;
const date = '2026-12-18';
const sales = [
  { saleDate: date, recipeId: 'a', quantitySold: 2, totalRevenue: 50 },
  { saleDate: '2026-12-17', recipeId: 'a', quantitySold: 10, totalRevenue: 250 },
];
const expenses = [{ expenseDate: date, amount: 5 }, { expenseDate: '2026-12-17', amount: 30 }];
const summary = (amount, missingCostCount = 0, customSaleCount = 0) => ({ amount, missingCostCount, customSaleCount });
assert.deepEqual(calculateDailyProfit(sales, expenses, { a: 10 }, date), summary(25));
assert.deepEqual(calculateDailyProfit([], expenses, {}, date), summary(-5));
assert.deepEqual(calculateDailyProfit(sales, expenses, {}, date), summary(null, 1));
const custom = { saleDate: date, recipeId: null, quantitySold: 1, totalRevenue: 40 };
assert.deepEqual(calculateDailyProfit([custom], [], {}, date), summary(null, 1, 1));
assert.deepEqual(calculateDailyProfit([...sales, custom], expenses, { a: 10 }, date), summary(25, 1, 1));
assert.deepEqual(calculateDailyProfit(sales, [], { a: 0 }, date), summary(50));
assert.deepEqual(calculatePeriodProfit(sales, expenses, { a: 10 }, '2026-12-17', date), summary(145));
assert.deepEqual(calculatePeriodProfit(sales, expenses, {}, '2026-12-17', date), summary(null, 2));
assert.deepEqual(calculateDailyProfit([sales[0], custom], [], { a: NaN }, date), summary(null, 2, 1));
console.log('PASS lucro diário: custos, despesas, datas e custos ausentes.');
