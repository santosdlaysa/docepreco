const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const ts = require('typescript');
const root = path.resolve(process.argv[2] || path.join(__dirname, '..'));
const gate = fs.readFileSync(path.join(root, 'src/presentation/components/UpdateGate.tsx'), 'utf8');
const js = ts.transpileModule(gate, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX } }).outputText;
let nativeRequested = false;
const mock = new Proxy(() => null, { get: (_, key) => key === '__esModule' ? false : mock });
const load = name => {
  if (name === 'expo-application') { nativeRequested = true; throw new Error('Cannot find native module ExpoApplication'); }
  if (name === 'react') return { useState: x => [x, () => {}], useEffect: cb => cb() };
  if (name === 'react/jsx-runtime') return { jsx: () => null, jsxs: () => null };
  if (name === 'react-native') return { Platform: { OS: 'ios' }, StyleSheet: { create: x => x } };
  if (name === 'react-i18next') return { useTranslation: () => ({ t: x => x }) };
  return mock;
};
const output = {};
new Function('require', 'exports', js)(load, output);
assert.equal(nativeRequested, false, 'Native application module must not load during startup');
assert.doesNotThrow(() => output.UpdateGate(), 'Older binaries must tolerate missing ExpoApplication');
assert.equal(nativeRequested, true, 'The missing native module path was exercised');
const home = fs.readFileSync(path.join(root, 'src/presentation/screens/HomeScreen.tsx'), 'utf8');
const sales = fs.readFileSync(path.join(root, 'src/presentation/screens/SalesScreen.tsx'), 'utf8');
assert(home.includes('<AssistantEntryCard') && home.includes('calculateDailyProfit'));
assert(!home.includes('todayRevenue * 0.58'));
assert(sales.includes('<SalesProfitHelp') && sales.includes('calculatePeriodProfit'));
console.log('PASS legacy OTA: missing native module is tolerated, assistant and profit are included.');
