/**
 * Allwyn (Sazka) odds: OpenBet "orchestrations" API behind Allwyn's API gateway (Azure API Management).
 * Auth is one subscription key in the `ocp-apim-subscription-key` header (no login, no session).
 * One bulk call per run: `sazkaEventsDrilldownList` with a start-time window returns every event with its markets and prices.
 *
 * The API answers HTTP 200 even when the query itself failed ({"data":{"events":null},"errors":[…]}); that is an error here,
 * never an empty offer, otherwise a bad parameter would withdraw every Allwyn price on the next import.
 */
const UA = 'Mozilla/5.0 (compatible; KurzovyRadar/1.0; +https://kurzovyradar.cz)';

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type AllwynEvent = Record<string, any>;

/** `2026-12-16T11:00:00Z`: the API wants UTC with the Z. */
const isoZ = (ms: number) => `${new Date(ms).toISOString().slice(0, 19)}Z`;

export async function fetchAllwyn(baseUrl: string, key: string, days: number, now = Date.now()): Promise<AllwynEvent[]> {
  if (!baseUrl || !key) throw new Error('allwyn: missing credentials');
  const from = now - 3 * 3600_000;
  const url = `${baseUrl.replace(/\/+$/, '')}/sazkaEventsDrilldownList?startTimeFrom=${isoZ(from)}&startTimeTo=${isoZ(from + days * 86_400_000)}`;
  const res = await fetch(url, { headers: { 'ocp-apim-subscription-key': key, Accept: 'application/json', 'User-Agent': UA } });
  if (!res.ok) throw new Error(`allwyn events ${res.status}`);
  const j = (await res.json()) as { data?: { events?: AllwynEvent[] | null }; errors?: { message?: string }[] | null };
  if (j.errors?.length) throw new Error(`allwyn events: ${String(j.errors[0]?.message ?? 'error').slice(0, 160)}`);
  if (!Array.isArray(j.data?.events)) throw new Error('allwyn events: unexpected body');
  return j.data.events;
}
