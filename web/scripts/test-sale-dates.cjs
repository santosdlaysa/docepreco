const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const source = fs.readFileSync(path.join(__dirname, '../src/user/format.ts'), 'utf8');
const code = ts.transpileModule(source, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText;
const moduleExports = {};
vm.runInNewContext(code, {
  exports: moduleExports, Date, Intl,
  require: () => ({ getLang: () => 'pt' }),
});

for (const timezone of ['America/Manaus', 'America/Sao_Paulo', 'UTC', 'Asia/Tokyo']) {
  process.env.TZ = timezone;
  assert.equal(moduleExports.formatDate('2026-12-15'), '15/12/2026');
  assert.equal(moduleExports.formatDate('2026-01-01'), '01/01/2026');
  assert.equal(moduleExports.formatDate('2026-02-30'), '-');
  const now = new Date();
  const expected = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  assert.equal(moduleExports.todayISO(), expected);
}
console.log('PASS datas de venda em quatro fusos. Sem acesso à produção.');
