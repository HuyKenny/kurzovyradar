import { ALLWYN_COMPETITIONS, ALLWYN_MARKETS } from '../../config/allwyn-map';
import { ALLWYN_ALIASES } from '../../config/allwyn-aliases';
import { COMPETITIONS } from '../../config/competitions';
import type { AllwynEvent } from '../providers/allwyn';
import type { Outcome, SourceMatch } from '../types';
import { displayName, participantKey } from './participants';

const ALIAS = new Map(Object.entries(ALLWYN_ALIASES).map(([k, v]) => [participantKey(k), v]));
const COMP_NAME = new Map(COMPETITIONS.map((c) => [c.slug, c.name]));

/** Allwyn's team name as we write it (Tipsport's spelling when we know the difference, otherwise the name as sent). */
export const teamName = (s: string) => ALIAS.get(participantKey(s)) ?? displayName(s);

/** "Sport / Region / Competition" from the event's drilldown nodes (level 1 is the root "Sports"/"Sporty"). */
export function allwynPath(raw: AllwynEvent): string {
  const nodes = ((raw?.drilldownNodes ?? []) as { levelNumber?: number; name?: string }[])
    .filter((n) => (n.levelNumber ?? 0) >= 2 && n.name)
    .sort((a, b) => (a.levelNumber ?? 0) - (b.levelNumber ?? 0));
  return nodes.map((n) => n.name).join(' / ');
}

const SIDE: Record<string, Outcome> = { H: '1', D: 'x', A: '2' };

/**
 * Allwyn event → SourceMatch, or null when it is not a plain prematch head-to-head in a competition we map with a result market
 * we can compare. Nothing is guessed: an unmapped competition, a missing side, a second market of the same kind or a missing
 * outcome means the event is skipped (a skipped event shows no Allwyn price; a wrong one would show a wrong comparison).
 */
export function toSourceAllwyn(raw: AllwynEvent): SourceMatch | null {
  if (!raw?.id || raw.sortCode !== 'MTCH' || raw.status !== 'ACTIVE' || raw.active === false) return null;
  if (raw.started || raw.liveNow) return null; // prematch only, like the Tipsport import
  const path = allwynPath(raw);
  const comp = ALLWYN_COMPETITIONS[path];
  if (!comp) return null;
  const spec = ALLWYN_MARKETS[comp.sport];
  if (!spec) return null;
  const sides = new Map(((raw.teams ?? []) as { side?: string; name?: string }[]).map((t) => [t.side, String(t.name ?? '').trim()]));
  const rawHome = sides.get('HOME');
  const rawAway = sides.get('AWAY');
  if (!rawHome || !rawAway) return null;
  const home = teamName(rawHome);
  const away = teamName(rawAway);
  if (!home || !away || home === away) return null;
  const startMs = Date.parse(String(raw.startTime ?? ''));
  if (!Number.isFinite(startMs) || startMs <= 0) return null;

  const markets = ((raw.markets ?? []) as AllwynEvent[]).filter((m) => m.groupCode === spec.groupCode);
  if (markets.length !== 1) return null; // none, or two of the same kind: we cannot tell which is the main one
  const mk = markets[0]!;
  const wanted = spec.market === '1x2' ? ['H', 'D', 'A'] : ['H', 'A'];
  const outs = (mk.outcomes ?? []) as AllwynEvent[];
  const outcomes: SourceMatch['outcomes'] = [];
  for (const side of wanted) {
    const found = outs.filter((o) => o.subType === side);
    if (found.length !== 1) return null; // both/all sides or nothing: one price alone cannot be compared
    const o = found[0]!;
    const odd = Number(o.prices?.[0]?.decimal);
    if (!Number.isFinite(odd) || odd <= 1) return null;
    const enabled = mk.active !== false && mk.status === 'ACTIVE' && o.active !== false && o.status === 'ACTIVE';
    outcomes.push({ outcome: SIDE[side]!, odds: Math.round(odd * 1000), enabled });
  }
  if (outs.length !== wanted.length) return null; // an extra outcome (e.g. "No Score") means this is not the market we think it is
  return {
    book: 'allwyn',
    srcId: String(raw.id),
    sport: comp.sport,
    competition: comp.slug,
    competitionName: COMP_NAME.get(comp.slug) ?? comp.name ?? comp.slug,
    srcCompetition: path,
    srcSportId: '',
    srcCompId: raw.competitionDrilldownTagId != null ? String(raw.competitionDrilldownTagId) : '',
    home,
    away,
    startAt: Math.floor(startMs / 1000),
    path: '', // Allwyn gives no deeplink to a match; /go/ falls back to the general partner link
    market: spec.market,
    marketName: String(mk.name ?? ''),
    outcomes,
  };
}
