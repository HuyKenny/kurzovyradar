import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FEED_BOOKS } from '../src/config/bookmakers';
import { higherAt, linkOnlyMatches, offeredBy } from '../src/lib/picks';
import { teamName, toSourceAllwyn } from '../src/server/normalize/allwyn';
import { settings } from '../src/server/types';
import type { EventView, OfferView, UpcomingSnapshot } from '../src/server/view';

const cfg = settings({});
const NOW = Math.floor(Date.UTC(2026, 11, 31, 20, 0) / 1000);
const o = (odds: number): OfferView => ({ odds, enabled: true, removedAt: null, changedAt: NOW - 7200, firstOdds: odds, firstAt: NOW - 86400, minOdds: odds, maxOdds: odds });
const book = (p: number[]) => ({ mismatch: false, removed: false, outcomes: { '1': o(p[0]!), x: o(p[1]!), '2': o(p[2]!) } });
let id = 1;
const ev = (tip: number[], allwyn: number[] | null, extra: Partial<EventView> = {}): EventView => ({
  id: id++, url: `/zapas/a-b-${id}/`, sport: 'hokej', comp: 'finska-liiga', compName: 'Finská Liiga', home: 'Lahti', away: 'Jukurit', startAt: NOW + 86400, market: '1x2',
  books: { tipsport: book(tip), chance: book(tip), ...(allwyn ? { allwyn: book(allwyn) } : {}) }, ...extra,
} as EventView);
const st = (at: number) => ({ lastSuccessAt: at, lastAttemptAt: at, failing: false, trackingSince: NOW - 86400 });
const up = (events: EventView[], allwynAt = NOW - 300) => ({ at: NOW, books: { tipsport: st(NOW - 300), chance: st(NOW - 300), allwyn: st(allwynAt) }, events, stats: { events: 1, offers: 0, changes24h: 0, firstRecordAt: NOW } }) as UpcomingSnapshot;

describe('higherAt (with the Allwyn feed switched on)', () => {
  beforeAll(() => { FEED_BOOKS.push('allwyn'); });
  afterAll(() => { FEED_BOOKS.splice(FEED_BOOKS.indexOf('allwyn'), 1); });
  it('returns the outcome with the biggest gap and says who has what', () => {
    const [p] = higherAt('allwyn', up([ev([2000, 4000, 3000], [2050, 4000, 3300])]), NOW, cfg);
    expect(p!.outcome).toBe('2');
    expect(p!.reason.label).toBe('Vyšší kurz u Allwynu');
    expect(p!.reason.text).toContain('nabízí Allwyn 3,30. Nejvíc jinde je 3,00 (u Tipsportu i Chance)');
  });
  it('leaves out equal, lower, tiny, implausible, started and stale prices', () => {
    const none = [ev([2000, 4000, 3000], [2000, 3900, 3000]), ev([2000, 4000, 3000], [2010, 4000, 3000]), ev([2000, 4000, 3000], [3500, 3900, 3000]), ev([2000, 4000, 3000], null),
      ev([2000, 4000, 3000], [2200, 4000, 3000], { startAt: NOW - 60 })];
    expect(higherAt('allwyn', up(none), NOW, cfg)).toEqual([]);
    expect(higherAt('allwyn', up([ev([2000, 4000, 3000], [2200, 4000, 3000])], NOW - 6 * 3600), NOW, cfg)).toEqual([]);
  });
  it('puts well-known competitions first, then the bigger gap, and keeps the limit and filter', () => {
    const a = ev([2000, 4000, 3000], [2200, 4000, 3000]);
    const b = ev([2000, 4000, 3000], [2300, 4000, 3000]);
    const c = ev([2000, 4000, 3000], [2040, 4000, 3000], { comp: 'tipsport-extraliga' });
    expect(higherAt('allwyn', up([a, b, c]), NOW, cfg).map((p) => p.ev.id)).toEqual([c.id, b.id, a.id]);
    expect(higherAt('allwyn', up([a, b, c]), NOW, cfg, 1)).toHaveLength(1);
    expect(higherAt('allwyn', up([a, b, c]), NOW, cfg, 3, (e) => e.sport === 'fotbal')).toEqual([]);
  });
  it('offeredBy lists only matches this bookmaker prices now', () => {
    const a = ev([2000, 4000, 3000], [1900, 3900, 2900]);
    expect(offeredBy('allwyn', up([a, ev([2000, 4000, 3000], null)]), NOW, cfg)).toEqual([a]);
  });
});

describe('Allwyn without a trusted feed', () => {
  it('its stored prices are ignored everywhere we compare', () => {
    expect(FEED_BOOKS).toEqual(['tipsport', 'chance']);
    expect(higherAt('allwyn', up([ev([2000, 4000, 3000], [2200, 4000, 3000])]), NOW, cfg)).toEqual([]);
  });
  it('links to upcoming matches of its competitions, one competition after another', () => {
    const p = [2000, 4000, 3000];
    const l1 = ev(p, null), l2 = ev(p, null, { startAt: NOW + 90000 });
    const nhl = ev(p, null, { comp: 'nhl', startAt: NOW + 99000 });
    const other = ev(p, null, { comp: 'maxa-liga' }), started = ev(p, null, { startAt: NOW - 60 });
    expect(linkOnlyMatches('allwyn', up([l2, l1, other, started, nhl]), NOW, cfg).map((e) => e.id)).toEqual([nhl.id, l1.id, l2.id]);
    expect(linkOnlyMatches('tipsport', up([l1]), NOW, cfg)).toEqual([]);
  });
});

describe('Allwyn: handball and the Liiga names', () => {
  it('pairs the names that used to be skipped', () => {
    expect(['HPK Hameenlinna', 'Karpat Oulu', 'K-Espoo', 'TuTo Hockey'].map(teamName)).toEqual(['Hämeenlinna', 'Kärpät', 'Kiekko Espoo', 'TuTo Turku']);
  });
  it('maps French women\'s handball to the three-way market', () => {
    const side = (subType: string, decimal: number) => ({ subType, name: subType, active: true, status: 'ACTIVE', prices: [{ decimal }] });
    const s = toSourceAllwyn({
      id: '1', sortCode: 'MTCH', status: 'ACTIVE', startTime: '2027-01-02T18:00:00Z', drilldownNodes: ['Sporty', 'Házená', 'Francie', 'Francie 1.liga ženy'].map((name, i) => ({ name, levelNumber: i + 1 })),
      teams: [{ side: 'HOME', name: 'Paris 92 (W)' }, { side: 'AWAY', name: 'Saint Amand Handball Women' }],
      markets: [{ groupCode: 'MATCH_RESULT', name: 'Match Result', active: true, status: 'ACTIVE', outcomes: [side('H', 3.15), side('D', 8.5), side('A', 1.51)] }],
    });
    expect(s).toMatchObject({ sport: 'hazena', competition: 'hazena-francouzska-liga-zeny', competitionName: 'Francouzská liga (ženy)', home: 'Paris 92 (ž)', away: 'St.Amand (ž)', market: '1x2' });
  });
});
