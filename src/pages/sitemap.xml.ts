import type { APIRoute } from 'astro';
import { TOOLS } from '@/data/tools';
import { absoluteUrl } from '@/lib/paths';

export const GET: APIRoute = () => {
  const urls = [
    { loc: absoluteUrl(''), priority: '1.0' },
    ...TOOLS.map((t) => ({
      loc: absoluteUrl(`${t.slug}/`),
      priority: t.slug === 'studio' ? '0.95' : '0.85',
    })),
  ];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls
  .map(
    (u) => `  <url>
    <loc>${u.loc}</loc>
    <changefreq>weekly</changefreq>
    <priority>${u.priority}</priority>
  </url>`
  )
  .join('\n')}
</urlset>`;

  return new Response(xml, {
    headers: { 'Content-Type': 'application/xml; charset=utf-8' },
  });
};
