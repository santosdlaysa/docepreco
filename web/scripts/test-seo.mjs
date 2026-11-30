// Verifica a configuração de SEO e, se existir, o resultado do build em dist/.
// Uso: npm run test:seo   (rode depois de `npm run build` para checar o dist)
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';
import {
  config, canonicalUrl, htmlFileFor, prerenderPages, renderHtml, sitemapXml, structuredData,
} from './seo-prerender.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CANONICAL_HOST = 'https://www.doceprecoapp.com.br';
let passed = 0;
const test = (name, fn) => {
  fn();
  passed++;
  console.log(`ok - ${name}`);
};

test('domínio canônico é www.doceprecoapp.com.br', () => {
  assert.equal(config.siteUrl, CANONICAL_HOST);
  assert.equal(canonicalUrl('/'), `${CANONICAL_HOST}/`);
  assert.equal(canonicalUrl('/assinar'), `${CANONICAL_HOST}/assinar`);
});

test('nenhuma referência ao domínio antigo na configuração/HTML base', () => {
  for (const f of ['src/seo/seoConfig.json', 'index.html', 'public/robots.txt', 'vercel.json']) {
    assert.ok(!readFileSync(join(ROOT, f), 'utf8').includes('docepreco.site'), f);
  }
});

test('títulos e descrições: únicos e dentro dos limites', () => {
  const titles = new Set();
  for (const p of config.pages) {
    assert.ok(p.title.length >= 10 && p.title.length <= 70, `título ${p.path}: ${p.title.length}`);
    if (p.indexable) assert.ok(p.description.length >= 50 && p.description.length <= 160, `descrição ${p.path}: ${p.description.length}`);
    assert.ok(!titles.has(p.title), `título duplicado: ${p.title}`);
    titles.add(p.title);
  }
});

test('rotas do config existem no App.tsx', () => {
  const app = readFileSync(join(ROOT, 'src/App.tsx'), 'utf8');
  for (const p of config.pages) assert.ok(app.includes(`path="${p.path}"`), p.path);
});

test('vercel.json reescreve cada página pré-renderizada e o fallback vai ao shell', () => {
  const vercel = JSON.parse(readFileSync(join(ROOT, 'vercel.json'), 'utf8'));
  for (const p of prerenderPages().filter((p) => p.path !== '/')) {
    const rule = vercel.rewrites.find((r) => r.source === p.path);
    assert.ok(rule, `rewrite ausente: ${p.path}`);
    assert.equal(rule.destination, `/${htmlFileFor(p.path)}`);
  }
  const last = vercel.rewrites.at(-1);
  assert.deepEqual(last, { source: '/(.*)', destination: '/app-shell.html' });
});

test('robots.txt aponta para o sitemap e bloqueia áreas privadas sem bloquear imagens', () => {
  const robots = readFileSync(join(ROOT, 'public/robots.txt'), 'utf8').replace(/\r\n/g, '\n');
  assert.match(robots, new RegExp(`Sitemap: ${CANONICAL_HOST}/sitemap.xml`));
  for (const d of ['/admin', '/app$', '/app/', '/meus-pedidos', '/perfil']) assert.ok(robots.includes(`Disallow: ${d}\n`), d);
  assert.ok(!/Disallow: \/app\s*\n/.test(robots), 'Disallow: /app sem $ bloquearia /app-preview.png');
});

test('sitemap só tem URLs canônicas indexáveis', () => {
  const xml = sitemapXml();
  const locs = [...xml.matchAll(/<loc>(.*?)<\/loc>/g)].map((m) => m[1]);
  assert.deepEqual(locs, prerenderPages().map((p) => canonicalUrl(p.path)));
  assert.ok(locs.includes(`${CANONICAL_HOST}/`) && locs.includes(`${CANONICAL_HOST}/assinar`));
  for (const l of locs) assert.ok(l.startsWith(`${CANONICAL_HOST}/`));
  for (const priv of ['/app', '/admin', '/perfil', '/meus-pedidos']) assert.ok(!locs.includes(canonicalUrl(priv)));
});

test('Schema.org SoftwareApplication válido', () => {
  const graph = structuredData()['@graph'];
  const app = graph.find((n) => n['@type'] === 'SoftwareApplication');
  assert.ok(app && app.name && app.applicationCategory && app.operatingSystem);
  assert.ok(app.offers.length >= 1 && app.offers.every((o) => o.priceCurrency === 'BRL' && !Number.isNaN(Number(o.price))));
});

test('renderHtml: canônico próprio por página, shell sem canônico', () => {
  const template = readFileSync(join(ROOT, 'index.html'), 'utf8');
  for (const p of prerenderPages()) {
    const html = renderHtml(template, p);
    const canon = [...html.matchAll(/rel="canonical" href="([^"]+)"/g)].map((m) => m[1]);
    assert.deepEqual(canon, [canonicalUrl(p.path)], p.path);
    assert.equal((html.match(/<title>/g) || []).length, 1);
    assert.ok(html.includes(`<h1`), `conteúdo estático em ${p.path}`);
    assert.equal(html.includes('application/ld+json'), Boolean(p.structuredData), p.path);
  }
  const shell = renderHtml(template, null);
  assert.ok(!shell.includes('rel="canonical"'));
  assert.ok(!shell.includes('og:url'));
});

const dist = join(ROOT, 'dist');
if (existsSync(join(dist, 'app-shell.html'))) {
  test('dist: arquivos gerados pelo build', () => {
    for (const p of prerenderPages()) {
      const html = readFileSync(join(dist, htmlFileFor(p.path)), 'utf8');
      assert.ok(html.includes(`<link rel="canonical" href="${canonicalUrl(p.path)}" />`), p.path);
      assert.match(html, /<script type="module" crossorigin src="\/assets\/index-[^"]+\.js"><\/script>/, `bundle em ${p.path}`);
      const ld = html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s);
      if (ld) JSON.parse(ld[1].replace(/\\u003c/g, '<'));
    }
    assert.equal(readFileSync(join(dist, 'sitemap.xml'), 'utf8'), sitemapXml());
    assert.ok(existsSync(join(dist, 'robots.txt')));
  });
} else {
  console.log('# dist/ não encontrado — rode `npm run build` para testar os arquivos gerados');
}

console.log(`\n${passed} testes passaram`);
