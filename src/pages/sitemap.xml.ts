import type { APIRoute } from 'astro';
import { getCollection } from 'astro:content';
import { SITE } from '../config/site';
import { competitionsIn, sportsIn } from '../lib/catalog';
import { BOOKMAKERS } from '../config/bookmakers';
import { TERMS } from '../config/glossary';
import { BONUSES } from '../config/bonuses';
import { isFresh } from '../lib/bonus';
import { upcoming, listable, cfg, now } from '../lib/data';
import type { EventView } from '../server/view';

export const prerender = false;

/** Only published, indexable pages: no filters, favourites, search, demo, or competitions without matches. */
function eventLastmod(e: EventView): string | undefined {
  let last = 0;
  for (const b of Object.values(e.books)) {
    for (const o of Object.values(b?.outcomes ?? {})) {
      if (!o) continue;
      last = Math.max(last, o.changedAt || 0, o.firstAt || 0, o.removedAt ?? 0);
    }
  }
  return last > 0 ? new Date(last * 1000).toISOString().replace(/\.\d{3}Z$/, '+00:00') : undefined;
}

export const GET: APIRoute = async () => {
  const up = await upcoming();
  const t = now();
  const events = listable(up, t, cfg());
  const guides = await getCollection('pruvodce');
  const urls: { loc: string; lastmod?: string }[] = [
    // No <lastmod> on listings: their content changes with every import, and a date that always says "now" is noise to crawlers.
    ...['/', '/kurzy/', '/dnes/', '/radar/', '/sporty/', '/bonusy/', '/souteze/'].map((p) => ({ loc: p })),
    ...sportsIn(events).map((s) => ({ loc: s.path })),
    // Only competitions with matches: an empty one is noindex (a page without matches is thin) and so does not belong here.
    ...competitionsIn(events).map((c) => ({ loc: `/souteze/${c.slug}/` })),
    // lastmod of a match = the last real change of the prices shown on it (offer changed / removed), never the import time.
    ...events.map((e) => ({ loc: e.url, lastmod: eventLastmod(e) })),
    ...BONUSES.filter((b) => isFresh(b, Date.now())).map((b) => ({ loc: `/bonusy/${b.book}/` })),
    { loc: '/sazkove-kancelare/' },
    { loc: '/sazkove-kancelare/srovnani/' },
    { loc: '/sazkove-kancelare/legalni/' },
    { loc: '/sazkove-kancelare/tipsport-vs-chance/' },
    ...BOOKMAKERS.filter((b) => b.review === 'published' || b.review === 'info').map((b) => ({ loc: `/sazkove-kancelare/${b.id}/` })),
    { loc: '/pojem/' },
    ...TERMS.map((t) => ({ loc: `/pojem/${t.slug}/` })),
    { loc: '/pruvodce/' },
    ...guides.map((g) => ({ loc: `/pruvodce/${g.id}/`, lastmod: g.data.updated.toISOString().slice(0, 10) })),
    ...['/kalkulacky/', '/metodika/', '/o-nas/', '/financovani/', '/odpovedne-hrani/', '/soukromi/', '/cookies/'].map((p) => ({ loc: p })),
  ];
  const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls
    .map((u) => `  <url><loc>${SITE.url}${u.loc}</loc>${u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : ''}</url>`).join('\n')}\n</urlset>\n`;
  return new Response(xml, { headers: { 'content-type': 'application/xml; charset=utf-8', 'cache-control': 'public, max-age=0, s-maxage=900' } });
};
