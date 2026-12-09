const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { createRequire } = require('node:module');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

const root = path.resolve(__dirname, '..');
const page = path.join(root, 'src/pages/AgentMaterialsPage.tsx');
const localRequire = createRequire(page);
const dataPath = path.join(root, 'src/data/agentMaterials.ts');
const dataSource = fs.readFileSync(dataPath, 'utf8');
const dataModule = { exports: {} };
vm.runInNewContext(ts.transpileModule(dataSource, { compilerOptions: { module: ts.ModuleKind.CommonJS, esModuleInterop: true } }).outputText, {
  exports: dataModule.exports, module: dataModule, require: createRequire(dataPath),
});
const { agentMaterials } = dataModule.exports;
const source = fs.readFileSync(page, 'utf8');
const output = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2020 } }).outputText;
const mod = { exports: {} };
vm.runInNewContext(output, { exports: mod.exports, module: mod, require: id => id === '../data/agentMaterials' ? { agentMaterials } : localRequire(id) });
const { filterAgentMaterials, AgentMaterialsPage } = mod.exports;
assert.equal(agentMaterials.length, 97);
assert.equal(new Set(agentMaterials.map(item => item.id)).size, 97);
assert.ok(agentMaterials.every(item => item.title.trim() && item.text.trim()));
assert.equal(agentMaterials.filter(item => item.caption?.trim()).length, 17);
assert.ok(agentMaterials.filter(item => item.caption).every(item => !item.caption.includes('Visual:') && !item.caption.includes('Objetivo:')));
assert.equal(new Set(agentMaterials.map(item => item.category)).size, 12);
const generatedImageCount = Object.keys(reqGeneratedImages()).length;
assert.equal(generatedImageCount, 7);
assert.equal(agentMaterials.filter(item => item.imageUrl).length, 13 + generatedImageCount);
function reqGeneratedImages() { return JSON.parse(fs.readFileSync(path.join(root, 'src/data/agentGeneratedImages.json'), 'utf8').replace(/^\uFEFF/, '')); }
const missingImages = [];
for (const item of agentMaterials.filter(item => item.imageUrl)) {
  assert.ok(item.imageAlt?.trim());
  assert.ok(item.imageUrl.startsWith('/agent-materials/') || /^\/mobile-screen-[a-z0-9-]+\.jpg$/.test(item.imageUrl));
  const assetPath = path.join(root, 'public', item.imageUrl);
  if (!fs.existsSync(assetPath)) {
    missingImages.push(item.imageUrl);
    continue;
  }
  const asset = fs.readFileSync(assetPath);
  assert.ok(asset.length > 1000, `Image must not be a placeholder: ${item.imageUrl}`);
  if (item.imageUrl.endsWith('.png')) {
    assert.equal(asset.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.ok(asset.readUInt32BE(16) >= 512 && asset.readUInt32BE(20) >= 512);
  } else {
    assert.equal(asset.subarray(0, 2).toString('hex'), 'ffd8');
    assert.equal(asset.subarray(-2).toString('hex'), 'ffd9');
  }
}
assert.equal(agentMaterials.filter(item => item.notification).length, 22);
for (const item of agentMaterials.filter(item => item.notification)) {
  assert.ok(item.notification.title.length <= 60);
  assert.ok(item.notification.body.length <= 180);
  assert.ok(item.notification.eligibility);
}
assert.equal(filterAgentMaterials(agentMaterials, '   ', '').length, 97);
assert.equal(filterAgentMaterials(agentMaterials, 'ATENDIMENTO', 'Atendimento').length, 12);
assert.deepEqual(Array.from(filterAgentMaterials(agentMaterials, 'ATENDIMENTO', ''), item => item.id), Array.from(filterAgentMaterials(agentMaterials, 'atendimento', ''), item => item.id));
assert.equal(filterAgentMaterials(agentMaterials, 'cobrancas', 'Cobranças').length, 6);
assert.equal(filterAgentMaterials(agentMaterials, 'termo inexistente xyz', '').length, 0);
assert.equal(filterAgentMaterials(agentMaterials, 'boas-vindas', 'Suporte').length, 0);
assert.equal(filterAgentMaterials(agentMaterials, '', 'Conteúdo').length, 24);
const daily = agentMaterials.filter(item => item.id.startsWith('dia-2026-11-25-'));
assert.equal(daily.length, 11);
assert.equal(new Set(daily.map(item => item.area)).size, 8);
assert.ok(daily.every(item => filterAgentMaterials(agentMaterials, '25/11/2026', item.area).some(found => found.id === item.id)));
assert.ok(daily.filter(item => item.notification).every(item => item.notification.target === 'individual' && item.notification.requiresIndividualTargeting));
const campaign = agentMaterials.filter(item => item.id.startsWith('campanha-2026-11-25-'));
assert.equal(campaign.length, 6);
assert.equal(campaign.filter(item => item.category === 'Stories').length, 3);
assert.ok(campaign.every(item => item.imageUrl && item.caption && item.action));
assert.ok(campaign.every(item => !item.notification));
const carousels = agentMaterials.filter(item => item.id.startsWith('campanha-2026-11-30-'));
assert.equal(carousels.length, 3);
assert.equal(filterAgentMaterials(carousels, '30/11/2026', 'Conteúdo').length, 3);
const carouselImages = carousels.flatMap(item => {
  assert.equal(item.category, 'Conteúdos para redes sociais');
  assert.ok(item.caption?.trim() && item.slides?.length === 3);
  assert.ok(!item.imageUrl && !item.notification);
  for (const [index, slide] of item.slides.entries()) {
    assert.ok(slide.imageUrl.startsWith('/agent-materials/2026-11-30/'));
    assert.ok(slide.imageUrl.endsWith(`/0${index + 1}.png`));
    assert.ok(slide.imageAlt.startsWith(`Tela ${index + 1} de 3:`));
    const asset = fs.readFileSync(path.join(root, 'public', slide.imageUrl));
    assert.ok(asset.length > 1000);
    assert.equal(asset.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    assert.equal(asset.readUInt32BE(16), 1080);
    assert.equal(asset.readUInt32BE(20), 1350);
  }
  return item.slides;
});
assert.equal(new Set(carouselImages.map(slide => slide.imageUrl)).size, 9);
const carouselZip = '/agent-materials/2026-11-30/carrosseis-da-semana.zip';
assert.equal(fs.readFileSync(path.join(root, 'public', carouselZip)).subarray(0, 4).toString('hex'), '504b0304');
const html = renderToStaticMarkup(React.createElement(AgentMaterialsPage));
assert.equal((html.match(/<article /g) || []).length, 97);
assert.ok(html.includes('Materiais do time'));
assert.ok(html.includes('agent-material-search'));
assert.ok(html.includes('agent-material-area'));
assert.ok(html.includes('aria-live="polite"'));
assert.equal((html.match(/<img /g) || []).length, 13 + generatedImageCount + carouselImages.length);
assert.equal((html.match(/Telas do carrossel na ordem de publicação/g) || []).length, 3);
assert.ok(html.includes(`href="${carouselZip}"`));
for (const slide of carouselImages) {
  assert.ok(html.includes(`src="${slide.imageUrl}"`));
  assert.ok(html.includes(`href="${slide.imageUrl}"`));
}
assert.ok(html.includes('Categorias de materiais'));
assert.ok(!source.includes('dangerouslySetInnerHTML'));
const admin = fs.readFileSync(path.join(root, 'src/admin/AdminApp.tsx'), 'utf8');
assert.ok(admin.includes("id: 'agent-materials'"));
assert.ok(admin.includes("page === 'agent-materials' && <AgentMaterialsPage onPrepareNotification="));
console.log('PASS: catalog, accent/case/combined filters, empty results, SSR 97 cards, carousels, download links and admin integration.');
console.log('SSR checks completed; component handler interaction checks follow below.');

// Component interaction tests with deterministic React hook state and mocked DOM refs.
// This runs the actual component handlers. It does not emulate browser permissions/layout.
function makeHarness(clipboard) {
  const state = [];
  let cursor = 0;
  let pendingEffects = [];
  const textarea = { focusCalls: 0, selectCalls: 0, focus() { this.focusCalls++; }, select() { this.selectCalls++; } };
  const hooks = {
    useState(initial) {
      const index = cursor++;
      if (!(index in state)) state[index] = initial;
      return [state[index], next => { state[index] = typeof next === 'function' ? next(state[index]) : next; }];
    },
    useRef(initial) { const index = cursor++; if (!(index in state)) state[index] = { current: initial }; return state[index]; },
    useMemo(factory) { return factory(); },
    useEffect(effect, deps) {
      const index = cursor++;
      if (!state[index] || deps.some((value, i) => value !== state[index][i])) pendingEffects.push(effect);
      state[index] = deps;
    },
  };
  const componentModule = { exports: {} };
  vm.runInNewContext(output, {
    exports: componentModule.exports, module: componentModule,
    navigator: { clipboard },
    require: id => id === 'react' ? hooks : id === '../data/agentMaterials' ? { agentMaterials } : localRequire(id),
  });
  function elements(node) {
    if (node == null || typeof node !== 'object') return [];
    if (Array.isArray(node)) return node.flatMap(elements);
    return [node, ...elements(node.props?.children)];
  }
  return {
    textarea,
    render(props) {
      cursor = 0;
      pendingEffects = [];
      const tree = componentModule.exports.AgentMaterialsPage(props);
      const nodes = elements(tree);
      for (const node of nodes) if (node.type === 'textarea' && node.ref) node.ref.current = textarea;
      for (const effect of pendingEffects) effect();
      return nodes;
    },
  };
}
function copyButton(nodes) { return nodes.find(node => node.type === 'button' && node.props['aria-label']?.startsWith('Copiar texto')); }
const flushPromises = () => new Promise(resolve => setImmediate(resolve));
(async () => {
  let written;
  let release;
  const clipboard = makeHarness({ writeText(text) { written = text; return new Promise(resolve => { release = resolve; }); } });
  let nodes = clipboard.render();
  const trigger = { focus() {} };
  copyButton(nodes).props.onClick({ currentTarget: trigger });
  nodes = clipboard.render();
  assert.ok(nodes.filter(node => node.type === 'button' && node.props['aria-label']?.startsWith('Copiar texto')).every(node => node.props.disabled));
  assert.equal(written, agentMaterials[0].text);
  release();
  await flushPromises();
  nodes = clipboard.render();
  assert.ok(nodes.some(node => node.props?.role === 'status' && typeof node.props.children === 'string' && node.props.children.includes('copiado')));
  assert.ok(!nodes.some(node => node.type === 'textarea'));
  assert.ok(!copyButton(nodes).props.disabled);

  for (const api of [undefined, { writeText() { return Promise.reject(new Error('Permission denied')); } }]) {
    const fallback = makeHarness(api);
    let focusRestored = false;
    nodes = fallback.render();
    copyButton(nodes).props.onClick({ currentTarget: { focus() { focusRestored = true; } } });
    await flushPromises();
    nodes = fallback.render();
    const textarea = nodes.find(node => node.type === 'textarea');
    assert.equal(textarea.props.value, agentMaterials[0].text);
    assert.equal(textarea.props.readOnly, true);
    assert.equal(textarea.props['aria-describedby'], 'manual-copy-instructions');
    assert.ok(nodes.some(node => node.props?.role === 'alert'));
    assert.equal(fallback.textarea.focusCalls, 1);
    assert.equal(fallback.textarea.selectCalls, 1);
    textarea.props.onFocus({ currentTarget: fallback.textarea });
    assert.equal(fallback.textarea.selectCalls, 2);
    assert.ok(!nodes.some(node => node.props?.role === 'status' && String(node.props.children).includes('copiado')));
    nodes.find(node => node.props?.['aria-label'] === 'Fechar cópia manual').props.onClick();
    assert.equal(focusRestored, true);
    assert.ok(!fallback.render().some(node => node.type === 'textarea'));
  }
  const filters = makeHarness(undefined);
  nodes = filters.render();
  nodes.find(node => node.props?.id === 'agent-material-search').props.onChange({ target: { value: 'inexistente xyz' } });
  nodes = filters.render();
  assert.equal(nodes.filter(node => node.type === 'article').length, 0);
  nodes.find(node => node.type === 'button' && node.props.children === 'Limpar filtros').props.onClick();
  assert.equal(filters.render().filter(node => node.type === 'article').length, 94);
  assert.ok(agentMaterials.every(item => filterAgentMaterials(agentMaterials, item.title, item.area).some(found => found.id === item.id)));
  const categories = makeHarness(undefined);
  let copiedCaption;
  const captions = makeHarness({ writeText(text) { copiedCaption = text; return Promise.resolve(); } });
  const captionNodes = captions.render();
  captionNodes.find(node => node.type === 'button' && node.props.children === 'Copiar legenda').props.onClick({ currentTarget: { focus() {} } });
  await flushPromises();
  assert.equal(copiedCaption, agentMaterials.find(item => item.caption).caption);
  const carouselGallery = makeHarness(undefined);
  const [firstSlide, secondSlide] = carouselImages;
  nodes = carouselGallery.render();
  nodes.find(node => node.type === 'img' && node.props.src === firstSlide.imageUrl).props.onError();
  nodes = carouselGallery.render();
  assert.ok(!nodes.some(node => node.type === 'img' && node.props.src === firstSlide.imageUrl));
  assert.ok(nodes.some(node => node.type === 'a' && node.props.href === firstSlide.imageUrl && node.props.download));
  assert.ok(nodes.some(node => node.type === 'img' && node.props.src === secondSlide.imageUrl));
  let prepared;
  const props = { onPrepareNotification(draft) { prepared = draft; } };
  nodes = categories.render(props);
  const notificationChip = nodes.find(node => node.type === 'button' && node.key === 'Notificações');
  assert.ok(notificationChip);
  notificationChip.props.onClick();
  nodes = categories.render(props);
  assert.equal(nodes.filter(node => node.type === 'article').length, 22);
  const prepareButton = nodes.find(node => node.type === 'button' && node.props.children === 'Preparar notificação');
  prepareButton.props.onClick();
  const firstNotification = agentMaterials.find(item => item.notification).notification;
  assert.equal(prepared.title, firstNotification.title);
  assert.equal(prepared.body, firstNotification.body);
  assert.equal(prepared.target, firstNotification.target);
  assert.equal(prepared.eligibility, firstNotification.eligibility);
  console.log('PASS: 11 categories, 29 image previews including 9 carousel slides, 17 captions and 22 notification drafts.');
  console.log('PASS: clipboard and fallback handlers, carousel preview error isolation, empty/reset filters and all 94 titles.');
  console.log('Limits: hook/ref harness and SSR; no browser layout, native clipboard permissions, assistive technology or production was exercised.');
  assert.deepEqual(missingImages, [], 'Missing single-image assets in the catalog');
})().catch(error => { console.error(error); process.exitCode = 1; });
