export const SITE_ORIGIN = (
  import.meta.env?.SITE ?? 'https://angadsinghkataria.github.io'
).replace(/\/+$/, '');

export function getBasePath(): string {
  const raw = import.meta.env?.BASE_URL ?? '/PigTurePerfect/';
  if (raw === '/' || raw === '') return '/';
  return `/${raw.replace(/^\/+|\/+$/g, '')}/`;
}

export function withBase(path: string): string {
  const base = getBasePath();
  if (!path || path === '/') return base;
  const clean = path.replace(/^\/+/, '');
  return `${base}${clean}`;
}

export function absoluteUrl(path: string): string {
  return `${SITE_ORIGIN}${withBase(path)}`;
}
