const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const ts = require('typescript');
const file = path.resolve(__dirname, '../src/data/api/adminPixData.ts');
const compiled = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const moduleObject = { exports: {} };
vm.runInNewContext(compiled, { exports: moduleObject.exports, module: moduleObject });
const { parseAdminPixRequests, adminPixStatusKey, adminPixText, formatAdminPixAmount, formatAdminPixDate } = moduleObject.exports;

function checkPixData() {
  const list = [{ id: 'request-id', status: 'pending', amountCents: 1999 }];
  assert.equal(parseAdminPixRequests(list), list);
  assert.equal(parseAdminPixRequests([]).length, 0);
  for (const invalid of [null, undefined, {}, { requests: [] }, [null], [{}], [{ id: 3 }], [{ id: '' }]]) {
    assert.throws(() => parseAdminPixRequests(invalid), /dados inválidos/);
  }
  for (const status of ['pending', 'approved', 'rejected', 'expired']) {
    assert.equal(adminPixStatusKey(status), status);
  }
  for (const status of [null, undefined, '', 'paid', 'cancelled', '__proto__', 'constructor', {}, 7]) {
    assert.equal(adminPixStatusKey(status), 'unknown');
  }
  assert.equal(adminPixText({ name: 'not a text node' }, 'fallback'), 'fallback');
  assert.equal(adminPixText(null, 'fallback'), 'fallback');
  assert.equal(adminPixText('Nome', 'fallback'), 'Nome');
  assert.equal(formatAdminPixAmount(1999).replace(/\s/g, ''), 'R$19,99');
  assert.equal(formatAdminPixAmount(0).replace(/\s/g, ''), 'R$0,00');
  for (const amount of [null, undefined, {}, '1999', NaN, Infinity]) {
    assert.equal(formatAdminPixAmount(amount), 'Valor não informado');
  }
  for (const date of [null, undefined, {}, '', 'not-a-date']) {
    assert.equal(formatAdminPixDate(date), 'Data não informada');
  }
  assert.notEqual(formatAdminPixDate('2026-12-27T10:00:00Z'), 'Data não informada');
}
checkPixData();
console.log('PASS: PIX data validation, known/unknown statuses, safe text, money and dates. No payments or network used.');
