import { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import config from './seoConfig.json';

export const SITE_URL = config.siteUrl;

export interface SeoData {
  title: string;
  description: string;
  /** Caminho canônico (sem query string). */
  path: string;
  indexable?: boolean;
  image?: string;
}

type PageConfig = (typeof config.pages)[number] & { prefix?: boolean };

/** Remove barra final (exceto na raiz) para o canônico ser sempre o mesmo. */
export function normalizePath(pathname: string): string {
  const clean = pathname.split(/[?#]/)[0] || '/';
  return clean.length > 1 ? clean.replace(/\/+$/, '') || '/' : '/';
}

export function canonicalUrl(path: string): string {
  const normalized = normalizePath(path);
  return normalized === '/' ? `${SITE_URL}/` : `${SITE_URL}${normalized}`;
}

function absoluteUrl(url: string): string {
  return /^https?:\/\//i.test(url) ? url : `${SITE_URL}${url.startsWith('/') ? '' : '/'}${url}`;
}

export function resolveRouteSeo(pathname: string): SeoData {
  const path = normalizePath(pathname);
  const pages = config.pages as PageConfig[];
  const page =
    pages.find(p => p.path === path) ??
    pages.find(p => p.prefix && path.startsWith(`${p.path}/`));
  if (page) {
    return { title: page.title, description: page.description, path, indexable: page.indexable };
  }
  // Rotas dinâmicas públicas (ex.: /loja/:slug) — a própria página refina título e descrição.
  return { ...config.fallback, path };
}

function setMeta(attr: 'name' | 'property', key: string, content: string) {
  let el = document.head.querySelector<HTMLMetaElement>(`meta[${attr}="${key}"]`);
  if (!el) {
    el = document.createElement('meta');
    el.setAttribute(attr, key);
    document.head.appendChild(el);
  }
  el.setAttribute('content', content);
}

function setCanonical(href: string) {
  let el = document.head.querySelector<HTMLLinkElement>('link[rel="canonical"]');
  if (!el) {
    el = document.createElement('link');
    el.rel = 'canonical';
    document.head.appendChild(el);
  }
  el.href = href;
}

/** Atualiza título, descrição, canônico, robots, Open Graph e Twitter no <head>. */
export function applySeo(data: SeoData) {
  const url = canonicalUrl(data.path);
  const image = absoluteUrl(data.image ?? config.defaultImage);
  const robots = data.indexable === false ? 'noindex, nofollow' : 'index, follow';

  document.title = data.title;
  setMeta('name', 'description', data.description);
  setMeta('name', 'robots', robots);
  setCanonical(url);
  setMeta('property', 'og:title', data.title);
  setMeta('property', 'og:description', data.description);
  setMeta('property', 'og:url', url);
  setMeta('property', 'og:image', image);
  setMeta('name', 'twitter:title', data.title);
  setMeta('name', 'twitter:description', data.description);
  setMeta('name', 'twitter:image', image);
}

/**
 * Aplica o SEO da rota atual. Deve ser renderizado ANTES de <Routes> para que
 * páginas com dados dinâmicos (ex.: loja) possam refinar o resultado depois.
 */
export function SeoManager() {
  const { pathname } = useLocation();
  useEffect(() => {
    applySeo(resolveRouteSeo(pathname));
  }, [pathname]);
  return null;
}
