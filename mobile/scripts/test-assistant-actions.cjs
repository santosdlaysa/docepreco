const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const source = fs.readFileSync(path.join(__dirname, '../src/data/api/assistantActions.ts'), 'utf8');
const code = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText;
const output = {};
const sent = [];
new Function('require', 'exports', code)(() => ({ apiClient: { request: async r => { sent.push(r); } } }), output);
(async () => {
  const good = { method: 'POST', path: '/ingredients', payload: { name: 'Trigo', purchaseQuantity: 1, unit: 'kg', purchasePrice: 7 }, summary: 'Trigo' };
  for (const change of [{ method: 'DELETE' }, { path: 'https://example.com' }, { path: '/admin/users' }, { method: 'PUT', path: '/sales/id' }]) {
    const invalid = { ...good, ...change };
    assert.equal(output.isAssistantAction(invalid), false);
    await assert.rejects(output.saveAssistantAction(invalid));
  }
  assert.equal(sent.length, 0);
  await output.saveAssistantAction(good);
  assert.deepEqual(sent, [{ method: 'POST', url: '/ingredients', data: good.payload }]);
  assert.equal(output.isAssistantAction({ ...good, method: 'PUT', path: '/ingredients/abc-123' }), true);
  console.log('PASS assistant actions: only supported authenticated routes, no requests for invalid actions.');
})().catch(e => { console.error(e); process.exitCode = 1; });
