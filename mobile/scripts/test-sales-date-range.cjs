const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');

function loadModule(file) {
  const source = fs.readFileSync(path.join(__dirname, file), 'utf8');
  const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
  const module = { exports: {} };
  new Function('module', 'exports', code)(module, module.exports);
  return module.exports;
}

const mobile = loadModule('../src/domain/services/salesDateRange.ts');
const web = loadModule('../../web/src/user/salesDateRange.ts');
assert.equal(mobile.parseSalesDate('18/12/2026'), '2026-12-18');
assert.equal(mobile.parseSalesDate('29/02/2024'), '2024-02-29');
for (const date of ['29/02/2025', '31/04/2026', '00/12/2026', '1/2/2026', '']) {
  assert.equal(mobile.parseSalesDate(date), null);
}
const sales = ['2026-12-16', '2026-12-17', '2026-12-18', '2026-12-19'].map(saleDate => ({ saleDate }));
assert.deepEqual(mobile.salesInRange(sales, '2026-12-17', '2026-12-18'), sales.slice(1, 3));
assert.deepEqual(web.salesInDateRange(sales, '2026-12-18', '2026-12-18'), [sales[2]]);
assert.deepEqual(web.salesInDateRange(sales, '', '2026-12-17'), sales.slice(0, 2));
assert.deepEqual(web.salesInDateRange(sales, '2026-12-19', ''), [sales[3]]);
assert.deepEqual(web.salesInDateRange(sales, '', ''), sales);
assert.deepEqual(mobile.salesInRange(sales, '2026-11-01', '2026-11-30'), []);
console.log('PASS filtros de vendas mobile e web.');
