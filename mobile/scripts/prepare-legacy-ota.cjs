// Apply the sales and assistant changes while preserving each native runtime.
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const source = path.resolve(__dirname, '..');
const target = path.resolve(process.argv[2]);
assert(target !== source, 'Use an isolated release directory');
const copy = file => {
  fs.mkdirSync(path.dirname(path.join(target, file)), { recursive: true });
  fs.copyFileSync(path.join(source, file), path.join(target, file));
};
for (const file of [
  'src/domain/services/dailyProfit.ts', 'src/domain/services/todaySales.ts',
  'src/domain/services/salesDateRange.ts', 'src/presentation/components/SalesProfitHelp.tsx',
  'src/presentation/components/AssistantEntryCard.tsx', 'src/presentation/screens/FinancialAssistantScreen.tsx',
  'src/presentation/components/UpdateGate.tsx',
  'src/data/api/assistantActions.ts',
  'src/presentation/components/WhatsNewModal.tsx',
  'assets/assistant-mascot.png',
]) copy(file);
const navigatorPath = path.join(target, 'src/presentation/navigation/AppNavigator.tsx');
const navigator = fs.readFileSync(navigatorPath, 'utf8').replace(
  "onExplore={() => navigationRef.current?.navigate('Finance')}",
  "onExplore={() => navigationRef.current?.navigate('FinancialAssistant')}",
);
fs.writeFileSync(navigatorPath, navigator);
let sales = fs.readFileSync(path.join(source, 'src/presentation/screens/SalesScreen.tsx'), 'utf8');
sales = sales.replace('MainTabParamList, RootStackParamList', 'RootStackParamList')
  .replace("useRoute<RouteProp<MainTabParamList, 'Sales'>>().params?.todayRequest", "(useRoute().params as { todayRequest?: number } | undefined)?.todayRequest");
fs.writeFileSync(path.join(target, 'src/presentation/screens/SalesScreen.tsx'), sales);
const homePath = path.join(target, 'src/presentation/screens/HomeScreen.tsx');
let home = fs.readFileSync(homePath, 'utf8');
const assistantCard = "        <AssistantEntryCard onPress={() => navigation.navigate('FinancialAssistant' as never)} />";
home = home.replace(/^\s*<AssistantEntryCard[^\n]+\/\>\r?\n/m, '');
assert(home.includes('        <View style={s.qaGrid}>'), 'Quick actions grid location');
home = home.replace('        <View style={s.qaGrid}>', assistantCard + '\n\n        <View style={s.qaGrid}>');
if (home.includes('calculateDailyProfit') && home.includes('<SalesProfitHelp')) {
  fs.writeFileSync(homePath, home);
  console.log('Release refreshed with assistant actions; existing profit implementation preserved.');
  process.exit(0);
}
const start = home.indexOf('  const today = ');
const end = home.indexOf('  const weeklyData = ', start);
assert(start >= 0 && end > start, 'Home daily summary location');
const current = fs.readFileSync(path.join(source, 'src/presentation/screens/HomeScreen.tsx'), 'utf8');
const currentStart = current.indexOf('  const today = ');
const currentEnd = current.indexOf('  const weeklyData = ', currentStart);
assert(currentStart >= 0 && currentEnd > currentStart);
home = home.slice(0, start) + current.slice(currentStart, currentEnd) + home.slice(end);
home = home.replace("import { localSalesDate, salesOnDate, sumSaleRevenue } from '../../domain/services/todaySales';", '');
home = home.replace("import { saleApi } from '../../data/api/saleApi';", `import { saleApi } from '../../data/api/saleApi';
import { recipeApi } from '../../data/api/recipeApi';
import { expenseApi } from '../../data/api/expenseApi';
import { calculateDailyProfit, type ProfitSummary } from '../../domain/services/dailyProfit';
import { localSalesDate, salesOnDate, sumSaleRevenue } from '../../domain/services/todaySales';
import { SalesProfitHelp } from '../components/SalesProfitHelp';`);
home = home.replace('demoStatsApi, demoSaleApi, demoStoreApi', 'demoStatsApi, demoSaleApi, demoStoreApi, demoRecipeApi, demoExpenseApi');
home = home.replace('>Lucro estimado hoje</Text>', ">{todayProfit?.missingCostCount ? 'Lucro parcial hoje' : 'Lucro estimado hoje'}</Text>")
  .replace('{formatCurrency(todayProfit)}', "{todayProfit?.amount == null ? 'Indisponível' : formatCurrency(todayProfit.amount)}");
const footer = home.indexOf('Faturamento no mês');
const gradientEnd = home.indexOf('</LinearGradient>', footer);
assert(footer > 0 && gradientEnd > footer);
home = home.slice(0, gradientEnd) + '<SalesProfitHelp summary={todayProfit} onHero />\n          ' + home.slice(gradientEnd);
assert(home.includes('<AssistantEntryCard') && home.includes('calculateDailyProfit'));
fs.writeFileSync(homePath, home);
console.log('Release prepared with assistant, daily profit, sales dates and guarded UpdateGate.');
