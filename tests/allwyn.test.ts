import { describe, expect, it, vi, afterEach } from 'vitest';
import { toSourceAllwyn, teamName, allwynPath } from '../src/server/normalize/allwyn';
import { fetchAllwyn } from '../src/server/providers/allwyn';
import { canPair } from '../src/server/normalize/pair';
import { participantKey } from '../src/server/normalize/participants';

// Synthetic events in the shape of Allwyn's sazkaEventsDrilldownList (invented teams/prices, real field names).
const node = (levelNumber: number, name: string) => ({ levelNumber, name, id: String(levelNumber) });
const price = (decimal: number) => [{ decimal, numerator: 1, denominator: 1 }];
const out = (name: string, subType: string, decimal: number, extra: object = {}) => ({ name, subType, type: 'MR', active: true, status: 'ACTIVE', prices: price(decimal), ...extra });
const market = (groupCode: string, outcomes: object[], extra: object = {}) => ({ id: '1', name: groupCode, groupCode, active: true, status: 'ACTIVE', outcomes, ...extra });
function event(over: Record<string, unknown> = {}) {
  return {
    id: '15662', name: 'Bayern Munich vs Werder Bremen', active: true, status: 'ACTIVE', started: false, liveNow: false, sortCode: 'MTCH',
    startTime: '2026-12-18T19:30:00Z', competitionDrilldownTagId: '115',
    drilldownNodes: [node(1, 'Sporty'), node(2, 'Fotbal'), node(3, 'Německo'), node(4, 'Německo 1.liga')],
    teams: [{ name: 'Bayern Munich', side: 'HOME' }, { name: 'Werder Bremen', side: 'AWAY' }],
    markets: [market('MATCH_RESULT', [out('Werder Bremen', 'A', 7.75), out('Bayern Munich', 'H', 1.29), out('Draw', 'D', 6.5)]), market('BOTH_TEAMS_TO_SCORE', [])],
    ...over,
  };
}

describe('toSourceAllwyn', () => {
  it('maps a football match: competition by name path, aliases, outcomes by side not by array order', () => {
    const s = toSourceAllwyn(event())!;
    expect(s).toMatchObject({ book: 'allwyn', srcId: '15662', sport: 'fotbal', competition: 'bundesliga', home: 'Bayern München', away: 'Bremen', market: '1x2', path: '' });
    expect(s.startAt).toBe(Date.parse('2026-12-18T19:30:00Z') / 1000);
    expect(Object.fromEntries(s.outcomes.map((o) => [o.outcome, o.odds]))).toEqual({ '1': 1290, x: 6500, '2': 7750 });
    expect(s.outcomes.every((o) => o.enabled)).toBe(true);
  });

  it('uses the regular-time market for hockey and the money line for basketball', () => {
    const hockey = event({
      id: '30202', drilldownNodes: [node(1, 'Sporty'), node(2, 'Hokej'), node(3, 'Česko'), node(4, 'Česko 1.liga')],
      teams: [{ name: 'Bili Tygri Liberec', side: 'HOME' }, { name: 'HC Motor Ceske Budejovice', side: 'AWAY' }],
      markets: [market('MONEY_LINE', [out('x', 'H', 1.5), out('y', 'A', 2.5)]), market('MATCH_RESULT_NO_OVERTIME', [out('a', 'H', 1.83), out('Draw', 'D', 4.25), out('b', 'A', 3.5)])],
    });
    const h = toSourceAllwyn(hockey)!;
    expect(h).toMatchObject({ sport: 'hokej', competition: 'tipsport-extraliga', market: '1x2', home: 'Liberec', away: 'České Budějovice' });
    expect(h.outcomes.map((o) => o.odds)).toEqual([1830, 4250, 3500]);
    const basket = toSourceAllwyn(event({
      drilldownNodes: [node(1, 'Sporty'), node(2, 'Basketbal'), node(3, 'Evropa'), node(4, 'Euroliga')],
      markets: [market('MONEY_LINE', [out('a', 'A', 2.1), out('b', 'H', 1.7)])],
    }))!;
    expect(basket).toMatchObject({ sport: 'basketbal', competition: 'basketbal-euroliga', market: '12' });
    expect(basket.outcomes.map((o) => [o.outcome, o.odds])).toEqual([['1', 1700], ['2', 2100]]);
  });

  it('skips what it cannot compare', () => {
    expect(toSourceAllwyn(event({ liveNow: true, started: true }))).toBeNull(); // not prematch
    expect(toSourceAllwyn(event({ status: 'SUSPENDED' }))).toBeNull();
    expect(toSourceAllwyn(event({ sortCode: 'TNMT' }))).toBeNull();
    expect(toSourceAllwyn(event({ drilldownNodes: [node(1, 'Sporty'), node(2, 'Fotbal'), node(3, 'Svět'), node(4, 'Neznámá liga')] }))).toBeNull(); // unmapped competition
    expect(toSourceAllwyn(event({ drilldownNodes: [node(1, 'Sporty'), node(2, 'eSport'), node(3, 'eFootball'), node(4, 'Bundesliga')] }))).toBeNull();
    expect(toSourceAllwyn(event({ teams: [{ name: 'A', side: 'HOME' }] }))).toBeNull();
    expect(toSourceAllwyn(event({ startTime: 'nope' }))).toBeNull();
    expect(toSourceAllwyn(event({ markets: [] }))).toBeNull();
    // one outcome hidden (the real UAT feed has "Draw" and one team only): never a partial 1x2
    expect(toSourceAllwyn(event({ markets: [market('MATCH_RESULT', [out('Bayern Munich', 'H', 1.29), out('Draw', 'D', 6.5)])] }))).toBeNull();
    // two markets of the main kind, a price of 1.00 or less, an extra outcome
    const m = market('MATCH_RESULT', [out('b', 'A', 7.75), out('a', 'H', 1.29), out('Draw', 'D', 6.5)]);
    expect(toSourceAllwyn(event({ markets: [m, m] }))).toBeNull();
    expect(toSourceAllwyn(event({ markets: [market('MATCH_RESULT', [out('b', 'A', 7.75), out('a', 'H', 1.0), out('Draw', 'D', 6.5)])] }))).toBeNull();
    expect(toSourceAllwyn(event({ markets: [market('MATCH_RESULT', [out('b', 'A', 7.75), out('a', 'H', 1.3), out('Draw', 'D', 6.5), out('No Score', 'N', 99)])] }))).toBeNull();
  });

  it('marks a suspended outcome as not enabled instead of dropping the match', () => {
    const s = toSourceAllwyn(event({ markets: [market('MATCH_RESULT', [out('b', 'A', 7.75, { status: 'SUSPENDED' }), out('a', 'H', 1.29), out('Draw', 'D', 6.5)])] }))!;
    expect(s.outcomes.map((o) => o.enabled)).toEqual([true, true, false]);
    const closed = toSourceAllwyn(event({ markets: [market('MATCH_RESULT', [out('b', 'A', 7.75), out('a', 'H', 1.29), out('Draw', 'D', 6.5)], { status: 'SUSPENDED' })] }))!;
    expect(closed.outcomes.every((o) => !o.enabled)).toBe(true);
  });

  it('builds the competition path from level 2 down, ignoring the root and any order', () => {
    expect(allwynPath({ drilldownNodes: [node(4, 'C'), node(1, 'Sporty'), node(3, 'B'), node(2, 'A')] })).toBe('A / B / C');
    expect(allwynPath({})).toBe('');
  });
});

describe('team aliases', () => {
  it('apply regardless of case and accents; unknown names stay as sent', () => {
    expect(teamName('Bili Tygri Liberec')).toBe('Liberec');
    expect(teamName('BILI TYGRI LIBEREC')).toBe('Liberec');
    expect(teamName('Ketterae')).toBe('Ketterä');
    expect(teamName('Some New FC')).toBe('Some New FC');
  });

  it('make an Allwyn match pair with the Tipsport one (same competition, kick-off and names after aliasing)', () => {
    const a = toSourceAllwyn(event())!;
    const tipsport = { sport: 'fotbal' as const, competition: 'bundesliga', home: 'Bayern München', away: 'Bremen', startAt: a.startAt, market: '1x2' as const };
    expect(canPair(a, tipsport, 0).ok).toBe(true);
    expect(canPair({ ...a, home: 'Bayern Munich' }, tipsport, 0)).toEqual({ ok: false, reason: 'participants' });
    expect(participantKey('Ketterä')).not.toBe(participantKey('Ketterae')); // why the alias exists
  });
});

describe('fetchAllwyn', () => {
  afterEach(() => vi.unstubAllGlobals());
  const body = (o: unknown, status = 200) => vi.fn(async () => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json' } }));

  it('sends the subscription key and a UTC window, and returns the events', async () => {
    const f = body({ data: { events: [{ id: '1' }] }, errors: null });
    vi.stubGlobal('fetch', f);
    const evs = await fetchAllwyn('https://gw.example/openbet/orchestrations/', 'KEY', 7, Date.parse('2026-12-16T12:00:00Z'));
    expect(evs).toEqual([{ id: '1' }]);
    const [url, init] = f.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://gw.example/openbet/orchestrations/sazkaEventsDrilldownList?startTimeFrom=2026-12-16T09:00:00Z&startTimeTo=2026-12-23T09:00:00Z');
    expect((init.headers as Record<string, string>)['ocp-apim-subscription-key']).toBe('KEY');
  });

  it('treats a 200 with errors, a null list, a bad status and missing credentials as failures (never as an empty offer)', async () => {
    vi.stubGlobal('fetch', body({ data: { events: null }, errors: [{ message: 'Validation for at least one mandatory field failed' }] }));
    await expect(fetchAllwyn('https://gw', 'K', 7)).rejects.toThrow(/mandatory field/);
    vi.stubGlobal('fetch', body({ data: { events: null }, errors: null }));
    await expect(fetchAllwyn('https://gw', 'K', 7)).rejects.toThrow(/unexpected body/);
    vi.stubGlobal('fetch', body({ message: 'denied' }, 401));
    await expect(fetchAllwyn('https://gw', 'K', 7)).rejects.toThrow(/401/);
    await expect(fetchAllwyn('', 'K', 7)).rejects.toThrow(/missing credentials/);
    await expect(fetchAllwyn('https://gw', '', 7)).rejects.toThrow(/missing credentials/);
    vi.stubGlobal('fetch', body({ data: { events: [] }, errors: null }));
    expect(await fetchAllwyn('https://gw', 'K', 7)).toEqual([]); // a genuinely empty window is fine
  });
});

// ---- the import: Allwyn joins existing events and never creates one ----
import { testDb } from './d1';
import { storeBook } from '../src/server/store/import';
import { derive } from '../src/server/store/derive';
import { settings, type ProviderResult, type SourceMatch } from '../src/server/types';
import { normalize } from '../src/server/run';

const cfg = settings({});
const T0 = 1_800_000_000;
const KICK = T0 + 2 * 86400;
const src = (book: 'tipsport' | 'chance' | 'allwyn', over: Partial<SourceMatch> = {}, odds: [number, number, number] = [2100, 3400, 3500]): SourceMatch => ({
  book, srcId: book === 'allwyn' ? '777' : '100', sport: 'fotbal', competition: 'bundesliga', srcCompetition: 'x', home: 'Bayern München', away: 'Bremen',
  startAt: KICK, path: '', market: '1x2', marketName: 'Výsledek zápasu',
  outcomes: [{ outcome: '1', odds: odds[0], enabled: true }, { outcome: 'x', odds: odds[1], enabled: true }, { outcome: '2', odds: odds[2], enabled: true }], ...over,
});
const result = (book: 'tipsport' | 'allwyn', at: number, matches: SourceMatch[]): ProviderResult => ({ book, fetchedAt: at, matches, rawCount: matches.length });
const n = (db: ReturnType<typeof testDb>, sql: string) => Number((db.raw.prepare(sql).get() as { n: number }).n);

describe('Allwyn in the import', () => {
  it('pairs onto the Tipsport event by competition, kick-off and aliased names (different ids)', async () => {
    const db = testDb();
    await storeBook(db, result('tipsport', T0, [src('tipsport')]), cfg, T0);
    const r = await storeBook(db, result('allwyn', T0 + 5, [src('allwyn', {}, [2000, 3500, 3600])]), cfg, T0 + 5);
    expect(r).toMatchObject({ status: 'ok', seen: 1, unpaired: 0 });
    expect(n(db, 'SELECT COUNT(*) n FROM events')).toBe(1);
    expect(n(db, "SELECT COUNT(*) n FROM event_sources WHERE book = 'allwyn' AND mismatch = 0")).toBe(1);
    expect(n(db, "SELECT COUNT(*) n FROM offers WHERE book = 'allwyn'")).toBe(3);
  });

  it('never creates an event: a match nobody else offers is counted as unpaired and stores nothing', async () => {
    const db = testDb();
    await storeBook(db, result('tipsport', T0, [src('tipsport')]), cfg, T0);
    const r = await storeBook(db, result('allwyn', T0 + 5, [src('allwyn', { home: 'Bayern Munich' }), src('allwyn', { srcId: '778', home: 'Dortmund', away: 'Leipzig' })]), cfg, T0 + 5);
    expect(r).toMatchObject({ status: 'ok', unpaired: 2 });
    expect(n(db, 'SELECT COUNT(*) n FROM events')).toBe(1);
    expect(n(db, "SELECT COUNT(*) n FROM event_sources WHERE book = 'allwyn'")).toBe(0);
    expect(n(db, "SELECT COUNT(*) n FROM offers WHERE book = 'allwyn'")).toBe(0);
  });

  it('an Allwyn-only run on an empty database creates nothing', async () => {
    const db = testDb();
    const r = await storeBook(db, result('allwyn', T0, [src('allwyn')]), cfg, T0);
    expect(r.unpaired).toBe(1);
    expect(n(db, 'SELECT COUNT(*) n FROM events')).toBe(0);
  });

  it('shows up in the snapshot next to Tipsport and tracks its own price changes', async () => {
    const db = testDb();
    await storeBook(db, result('tipsport', T0, [src('tipsport')]), cfg, T0);
    await storeBook(db, result('allwyn', T0 + 5, [src('allwyn', {}, [2000, 3500, 3600])]), cfg, T0 + 5);
    await storeBook(db, result('allwyn', T0 + 905, [src('allwyn', {}, [2050, 3500, 3600])]), cfg, T0 + 905);
    expect(n(db, "SELECT COUNT(*) n FROM odds_history WHERE book = 'allwyn'")).toBe(4); // 3 first prices + 1 change
    const d = await derive(db, cfg, T0 + 910);
    expect(d.events).toBe(1);
  });

  it('normalize() routes Allwyn rows through the Allwyn converter and drops the ones it cannot read', () => {
    const r = normalize('allwyn', [event(), { id: '1' }, null], T0);
    expect(r.rawCount).toBe(3);
    expect(r.matches.map((m) => m.srcId)).toEqual(['15662']);
  });
});
