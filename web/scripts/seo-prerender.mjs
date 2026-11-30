// Pré-renderização leve de SEO, executada depois do `vite build`.
//
// Para cada página pública do sitemap (src/seo/seoConfig.json) gera um HTML
// próprio com título, descrição, canônico, Open Graph e um conteúdo estático
// mínimo no #root (que o React substitui ao montar). Assim o rastreador recebe
// o canônico certo já no HTML inicial, sem depender da execução do JavaScript.
//
// Arquivos gerados em dist/:
//   index.html      → "/"   (landing)
//   <rota>.html     → demais páginas do sitemap (servidas via rewrites do vercel.json)
//   app-shell.html  → fallback do SPA (sem canônico; o SeoManager define no cliente)
//   sitemap.xml     → gerado a partir da mesma configuração
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const config = JSON.parse(readFileSync(join(ROOT, 'src/seo/seoConfig.json'), 'utf8'));

const PLAY_STORE_URL = 'https://play.google.com/store/apps/details?id=com.orgenyx';
const APP_STORE_URL = 'https://apps.apple.com/us/app/docepre%C3%A7o/id6761034172';
const INSTAGRAM_URL = 'https://www.instagram.com/doceprecoapp/';

export const esc = (s) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export const canonicalUrl = (path) => (path === '/' ? `${config.siteUrl}/` : `${config.siteUrl}${path}`);

/** Nome do arquivo HTML servido para a rota ("/" → index.html, "/assinar" → assinar.html). */
export const htmlFileFor = (path) => (path === '/' ? 'index.html' : `${path.slice(1).replace(/\//g, '-')}.html`);

export const prerenderPages = () => config.pages.filter((p) => p.sitemap && p.indexable);

export function structuredData() {
  const url = canonicalUrl('/');
  const home = config.pages.find((p) => p.path === '/');
  return {
    '@context': 'https://schema.org',
    '@graph': [
      {
        '@type': 'WebSite',
        '@id': `${url}#website`,
        name: config.siteName,
        url,
        inLanguage: 'pt-BR',
      },
      {
        '@type': 'SoftwareApplication',
        '@id': `${url}#app`,
        name: config.siteName,
        description: home.description,
        url,
        image: `${config.siteUrl}${config.defaultImage}`,
        applicationCategory: 'BusinessApplication',
        applicationSubCategory: 'Precificação e gestão para confeitarias',
        operatingSystem: 'Android, iOS',
        inLanguage: 'pt-BR',
        downloadUrl: [PLAY_STORE_URL, APP_STORE_URL],
        sameAs: [PLAY_STORE_URL, APP_STORE_URL, INSTAGRAM_URL],
        offers: [
          { '@type': 'Offer', name: 'Gratuito', price: '0', priceCurrency: 'BRL' },
          { '@type': 'Offer', name: 'Premium mensal', price: '19.99', priceCurrency: 'BRL' },
          { '@type': 'Offer', name: 'Master mensal', price: '39.99', priceCurrency: 'BRL' },
        ],
      },
    ],
  };
}

/** Bloco de <head> entre <!--seo:start--> e <!--seo:end-->. `page` null = shell do SPA. */
export function headBlock(page) {
  const data = page ?? config.fallback;
  const image = `${config.siteUrl}${config.defaultImage}`;
  const url = page ? canonicalUrl(page.path) : null;
  const lines = [
    `<title>${esc(data.title)}</title>`,
    `<meta name="description" content="${esc(data.description)}" />`,
    `<meta name="robots" content="${data.indexable === false ? 'noindex, nofollow' : 'index, follow'}" />`,
    url && `<link rel="canonical" href="${esc(url)}" />`,
    `<meta property="og:type" content="website" />`,
    `<meta property="og:site_name" content="${esc(config.siteName)}" />`,
    `<meta property="og:locale" content="pt_BR" />`,
    `<meta property="og:title" content="${esc(data.title)}" />`,
    `<meta property="og:description" content="${esc(data.description)}" />`,
    url && `<meta property="og:url" content="${esc(url)}" />`,
    `<meta property="og:image" content="${esc(image)}" />`,
    `<meta property="og:image:alt" content="${esc(config.defaultImageAlt)}" />`,
    `<meta name="twitter:card" content="summary_large_image" />`,
    `<meta name="twitter:title" content="${esc(data.title)}" />`,
    `<meta name="twitter:description" content="${esc(data.description)}" />`,
    `<meta name="twitter:image" content="${esc(image)}" />`,
    page?.structuredData &&
      `<script type="application/ld+json">${JSON.stringify(structuredData()).replace(/</g, '\\u003c')}</script>`,
  ].filter(Boolean);
  return lines.join('\n    ');
}

/** Conteúdo estático do #root: texto real da página + links internos (o React substitui ao montar). */
export function bodyBlock(page) {
  if (!page) return '';
  const links = prerenderPages()
    .filter((p) => p.path !== page.path)
    .map((p) => `<a href="${p.path}" style="color:#EA4B92;margin:0 8px">${esc(p.heading ?? p.title)}</a>`)
    .join('');
  return [
    '<main style="font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;max-width:640px;margin:0 auto;padding:64px 16px;text-align:center;color:#111827">',
    `<h1 style="font-size:2rem;line-height:1.2;margin:0 0 16px">${esc(page.heading ?? page.title)}</h1>`,
    `<p style="color:#4B5563;margin:0 0 24px">${esc(page.summary ?? page.description)}</p>`,
    `<p><a href="${PLAY_STORE_URL}" style="color:#EA4B92;margin:0 8px">Google Play</a><a href="${APP_STORE_URL}" style="color:#EA4B92;margin:0 8px">App Store</a></p>`,
    `<nav style="margin-top:24px;font-size:.9rem">${links}</nav>`,
    '</main>',
  ].join('');
}

export function renderHtml(template, page) {
  const start = template.indexOf('<!--seo:start-->');
  const end = template.indexOf('<!--seo:end-->');
  if (start < 0 || end < 0 || !template.includes('<!--seo:body-->')) {
    throw new Error('index.html sem os marcadores <!--seo:start-->, <!--seo:end--> e <!--seo:body-->');
  }
  return (
    template.slice(0, start) +
    `<!--seo:start-->\n    ${headBlock(page)}\n    ` +
    template.slice(end).replace('<!--seo:body-->', `<!--seo:body-->${bodyBlock(page)}`)
  );
}

export function sitemapXml() {
  const urls = config.pages
    .filter((p) => p.sitemap && p.indexable)
    .map(
      (p) =>
        `  <url>\n    <loc>${esc(canonicalUrl(p.path))}</loc>\n` +
        (p.changefreq ? `    <changefreq>${p.changefreq}</changefreq>\n` : '') +
        (p.priority ? `    <priority>${p.priority}</priority>\n` : '') +
        '  </url>',
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`;
}

function main() {
  const dist = join(ROOT, 'dist');
  const template = readFileSync(join(dist, 'index.html'), 'utf8');
  const written = [];
  for (const page of prerenderPages()) {
    const file = htmlFileFor(page.path);
    writeFileSync(join(dist, file), renderHtml(template, page));
    written.push(file);
  }
  writeFileSync(join(dist, 'app-shell.html'), renderHtml(template, null));
  writeFileSync(join(dist, 'sitemap.xml'), sitemapXml());
  console.log(`[seo] gerados: ${[...written, 'app-shell.html', 'sitemap.xml'].join(', ')}`);
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) main();
