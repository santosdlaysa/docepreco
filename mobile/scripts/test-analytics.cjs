// Testes do serviço de Analytics (sem módulos nativos).
// Uso: npm run test:analytics
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const ts = require('typescript');

const root = path.resolve(__dirname, '..');
const cache = {};
function load(file) {
  if (cache[file]) return cache[file].exports;
  const source = fs.readFileSync(path.join(root, file), 'utf8');
  const out = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true, target: ts.ScriptTarget.ES2020 },
  }).outputText;
  const mod = { exports: {} };
  cache[file] = mod;
  const req = (spec) => load(path.join(path.dirname(file), `${spec}.ts`).replace(/\\/g, '/'));
  vm.runInNewContext(out, { exports: mod.exports, module: mod, require: req, JSON, Number, String, Object, Array, Set, Map, Date, Boolean });
  return mod.exports;
}

const core = load('src/data/analytics/analyticsCore.ts');
const { createDomainEvents, periodFromPackage } = load('src/data/analytics/analyticsEvents.ts');

function fakeBackend() {
  const calls = [];
  const rec = (name) => (...args) => { calls.push([name, ...args]); return Promise.resolve(); };
  return {
    calls,
    backend: {
      logEvent: rec('logEvent'),
      logScreenView: rec('logScreenView'),
      setUserId: rec('setUserId'),
      setUserProperty: rec('setUserProperty'),
      setCollectionEnabled: rec('setCollectionEnabled'),
      setConsent: rec('setConsent'),
    },
  };
}

function setup({ demo = false, backend } = {}) {
  let t = 1_000;
  const fake = fakeBackend();
  const warnings = [];
  const analytics = core.createAnalytics({
    getBackend: () => (backend === undefined ? fake.backend : backend()),
    isDemo: () => demo,
    now: () => t,
    warn: (m) => warnings.push(m),
  });
  return { analytics, events: createDomainEvents(analytics), calls: fake.calls, warnings, tick: (ms) => { t += ms; } };
}

// Objetos criados dentro do vm têm outro protótipo; compara por valor.
const eq = (a, b, msg) => assert.deepStrictEqual(JSON.parse(JSON.stringify(a)), JSON.parse(JSON.stringify(b)), msg);

let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log(`ok - ${name}`); };
const events = (calls) => calls.filter((c) => c[0] === 'logEvent').map((c) => c[1]);

test('remove dados pessoais, normaliza tipos e respeita limites', () => {
  const clean = core.sanitizeParams({
    method: 'email', email: 'a@b.com', phone: '9999', companyName: 'X', user_name: 'Y', cpf: '1', instagram_handle: '@x',
    quantity: 3, bad: NaN, flag: true, nada: null, vazio: '   ', longo: 'x'.repeat(150), '1invalido': 'v', 'com-hifen': 'v',
  });
  eq(Object.keys(clean).sort(), ['flag', 'longo', 'method', 'quantity']);
  assert.equal(clean.flag, 'true');
  assert.equal(clean.longo.length, 100);
  const many = Object.fromEntries(Array.from({ length: 40 }, (_, i) => [`p${i}`, i]));
  assert.equal(Object.keys(core.sanitizeParams(many)).length, 25);
  assert.equal(core.sanitizeParams({ email: 'x' }), undefined);
});

test('evento duplicado na janela é ignorado; fora da janela é registrado', () => {
  const s = setup();
  s.events.login('email');
  s.events.login('email');
  s.tick(3_001);
  s.events.login('email');
  eq(events(s.calls), ['login', 'login']);
});

test('criações com o mesmo ID contam uma vez; IDs diferentes contam separado', () => {
  const s = setup();
  s.events.saleCreated({ id: 's1', quantitySold: 2, paymentMethod: 'pix', recipeId: 'r1' });
  s.events.saleCreated({ id: 's1', quantitySold: 2, paymentMethod: 'pix', recipeId: 'r1' });
  s.events.saleCreated({ id: 's2', quantitySold: 1 });
  s.events.ingredientCreated({ id: 'i1', unit: 'g' });
  s.events.ingredientCreated({ id: 'i1', unit: 'g' });
  eq(events(s.calls), ['sale_created', 'sale_created', 'ingredient_created']);
  const sale = s.calls.find((c) => c[1] === 'sale_created')[2];
  eq(sale, { quantity: 2, sale_payment_method: 'pix', has_recipe: 'true', from_order: 'false' });
});

test('receita base x produto geram eventos distintos, sem duplicar', () => {
  const s = setup();
  s.events.recipeCreated({ id: 'a', isProduct: false, ingredients: [1, 2] });
  s.events.recipeCreated({ id: 'b', isProduct: true, ingredients: [] });
  s.events.recipeCreated({ id: 'c' });
  eq(events(s.calls), ['recipe_created', 'product_created', 'product_created']);
  eq(s.calls[0][2], { ingredient_count: 2 });
});

test('assinatura confirmada: polling + verificação manual do mesmo PIX conta uma vez', () => {
  const s = setup();
  const plan = { tier: 'premium', period: 'monthly', method: 'pix' };
  s.events.subscriptionConfirmed(plan, 'pix:123');
  s.tick(5_000);
  s.events.subscriptionConfirmed(plan, 'pix:123');
  s.events.subscriptionConfirmed(plan, 'pix:456');
  eq(events(s.calls), ['subscription_confirmed', 'subscription_confirmed']);
  eq(s.calls[0][2], { plan_tier: 'premium', plan_period: 'monthly', payment_method: 'pix' });
  assert.ok(!events(s.calls).includes('purchase'), 'não usa purchase (evita receita em dobro)');
});

test('funil de planos: plan_selected e begin_checkout com parâmetros do plano', () => {
  const s = setup();
  s.events.planSelected({ tier: 'master', period: 'monthly', method: 'store' });
  s.events.beginCheckout({ tier: 'master', period: 'monthly', method: 'store' });
  eq(events(s.calls), ['plan_selected', 'begin_checkout']);
  assert.equal(periodFromPackage('annual'), 'annual');
  assert.equal(periodFromPackage(null), 'unknown');
});

test('telas: mesma tela consecutiva registrada uma vez', () => {
  const s = setup();
  for (const r of ['Home', 'Home', 'Recipes', 'Home', undefined]) s.analytics.screen(r);
  const screens = s.calls.filter((c) => c[0] === 'logScreenView').map((c) => c[1]);
  eq(screens, ['Home', 'Recipes', 'Home']);
});

test('modo demonstração não registra eventos de negócio', () => {
  const s = setup({ demo: true });
  s.events.signUp('email');
  s.events.saleCreated({ id: 'x' });
  eq(events(s.calls), []);
});

test('opt-out: desliga coleta, não envia eventos nem telas; religar volta a enviar', () => {
  const s = setup();
  s.analytics.setEnabled(false);
  s.events.login('email');
  s.analytics.screen('Home');
  eq(events(s.calls), []);
  assert.ok(s.calls.some((c) => c[0] === 'setCollectionEnabled' && c[1] === false));
  s.analytics.setEnabled(true);
  s.analytics.screen('Home');
  s.events.login('email');
  eq(events(s.calls), ['login']);
  assert.ok(s.calls.some((c) => c[0] === 'logScreenView' && c[1] === 'Home'));
});

test('sem módulo nativo (OTA em build antiga / iOS sem plist) nada quebra', () => {
  const s = setup({ backend: () => { throw new Error('native module missing'); } });
  s.events.login('email');
  s.analytics.screen('Home');
  s.analytics.identify('u1', { plan_tier: 'free' });
  assert.equal(s.warnings.length, 1);
  const n = setup({ backend: () => null });
  n.events.login('email');
  eq(n.calls, []);
});

test('falha assíncrona do SDK não propaga', async () => {
  const s = setup({
    backend: () => ({ ...fakeBackend().backend, logEvent: () => Promise.reject(new Error('boom')) }),
  });
  assert.doesNotThrow(() => s.events.login('email'));
});

test('identify envia ID interno e plano; logout limpa', () => {
  const s = setup();
  s.analytics.identify('uuid-1', { plan_tier: 'premium' });
  s.analytics.identify(null, { plan_tier: null });
  eq(s.calls, [
    ['setUserId', 'uuid-1'], ['setUserProperty', 'plan_tier', 'premium'],
    ['setUserId', null], ['setUserProperty', 'plan_tier', null],
  ]);
});

test('consentimento da AdMob (UMP) → Consent Mode do Firebase', () => {
  const all = { analytics_storage: true, ad_storage: true, ad_user_data: true, ad_personalization: true };
  eq(core.consentFromAdChoices('NOT_REQUIRED'), all);
  eq(core.consentFromAdChoices('OBTAINED', {
    storeAndAccessInformationOnDevice: true, selectBasicAds: true, selectPersonalisedAds: false,
  }), { analytics_storage: true, ad_storage: true, ad_user_data: true, ad_personalization: false });
  eq(core.consentFromAdChoices('OBTAINED', {
    storeAndAccessInformationOnDevice: false, selectBasicAds: true, selectPersonalisedAds: true,
  }), { analytics_storage: true, ad_storage: false, ad_user_data: false, ad_personalization: false });
  for (const st of ['REQUIRED', 'UNKNOWN']) {
    eq(core.consentFromAdChoices(st), { analytics_storage: true, ad_storage: false, ad_user_data: false, ad_personalization: false });
  }
});

test('firebase.json: tela automática desligada e padrões de consentimento conservadores', () => {
  const cfg = JSON.parse(fs.readFileSync(path.join(root, 'firebase.json'), 'utf8'))['react-native'];
  assert.equal(cfg.google_analytics_automatic_screen_reporting_enabled, false);
  assert.equal(cfg.analytics_default_allow_ad_storage, false);
  assert.equal(cfg.analytics_default_allow_ad_user_data, false);
  assert.equal(cfg.analytics_default_allow_ad_personalization_signals, false);
  assert.equal(cfg.google_analytics_adid_collection_enabled, false);
  const schema = require(path.join(root, 'node_modules/@react-native-firebase/app/firebase-schema.json'));
  const known = Object.keys(schema.properties['react-native'].properties);
  for (const key of Object.keys(cfg)) assert.ok(known.includes(key), `chave desconhecida: ${key}`);
});

test('nenhum evento de anúncio é registrado manualmente (coleta automática da AdMob)', () => {
  const src = fs.readdirSync(path.join(root, 'src'), { recursive: true })
    .filter((f) => /\.(ts|tsx)$/.test(f))
    .map((f) => fs.readFileSync(path.join(root, 'src', f), 'utf8'))
    .join('\n');
  assert.ok(!/['"]ad_(impression|click|exposure|reward|query)['"]/.test(src));
});

console.log(`\n${passed} testes passaram`);
