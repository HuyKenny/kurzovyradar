import type { Sport } from './competitions';

/**
 * Allwyn competition → our curated competition.
 *
 * Key = the event's drilldown path without the root, "Sport / Region / Competition", in the (Czech) names Allwyn sends in
 * `event.drilldownNodes`. Names are used on purpose: numeric tag ids differ between Allwyn's UAT and production.
 * An Allwyn competition that is not listed here is skipped: it would end up as a second competition next to Tipsport's.
 * New ones: run `scripts/allwyn-aliases.py`, its "UNMAPPED" block lists what Allwyn offers and we do not map yet.
 */
export interface AllwynCompetition { sport: Sport; slug: string; /** Display name when the slug is not in COMPETITIONS. */ name?: string }

export const ALLWYN_COMPETITIONS: Record<string, AllwynCompetition> = {
  'Fotbal / Evropa / Liga mistrů': { sport: 'fotbal', slug: 'liga-mistru' },
  'Fotbal / Evropa / Evropská liga': { sport: 'fotbal', slug: 'evropska-liga' },
  'Fotbal / Evropa / Konferenční liga': { sport: 'fotbal', slug: 'konferencni-liga' },
  'Fotbal / Německo / Německo 1.liga': { sport: 'fotbal', slug: 'bundesliga' },
  'Hokej / Česko / Česko 1.liga': { sport: 'hokej', slug: 'tipsport-extraliga' },
  'Hokej / Finsko / Finsko 1.liga': { sport: 'hokej', slug: 'finska-liiga' },
  'Hokej / Finsko / Finsko 2.liga': { sport: 'hokej', slug: 'hokej-2-finska-liga' },
  'Basketbal / Evropa / Euroliga': { sport: 'basketbal', slug: 'basketbal-euroliga' },
  'Házená / Francie / Francie 1.liga ženy': { sport: 'hazena', slug: 'hazena-francouzska-liga-zeny', name: 'Francouzská liga (ženy)' },
};

/**
 * Which market is the comparable "winner" market, per sport (Allwyn `groupCode`), and what it means for us:
 *  - fotbal: MATCH_RESULT (90 minutes, three-way)                       → '1x2'
 *  - hokej:  MATCH_RESULT_NO_OVERTIME (60 minutes, three-way)           → '1x2'
 *  - basketbal: MONEY_LINE (winner including overtime, two-way)         → '12'
 *  - hazena: MATCH_RESULT (three-way with a draw = 60 minutes)          → '1x2'
 * Other sports and markets are not compared until someone checks that the rules of both offers are the same.
 */
export const ALLWYN_MARKETS: Partial<Record<Sport, { groupCode: string; market: '1x2' | '12' }>> = {
  fotbal: { groupCode: 'MATCH_RESULT', market: '1x2' },
  hokej: { groupCode: 'MATCH_RESULT_NO_OVERTIME', market: '1x2' },
  basketbal: { groupCode: 'MONEY_LINE', market: '12' },
  hazena: { groupCode: 'MATCH_RESULT', market: '1x2' },
};
