import type { APIRoute } from 'astro';
import { absoluteUrl } from '@/lib/paths';

export const GET: APIRoute = () => {
  const txt = `User-agent: *
Allow: /

Sitemap: ${absoluteUrl('sitemap.xml')}
`;
  return new Response(txt, {
    headers: { 'Content-Type': 'text/plain; charset=utf-8' },
  });
};
