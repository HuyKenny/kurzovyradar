#!/usr/bin/env python3
"""
Propose team-name aliases Allwyn → our (Tipsport/Chance) names.

Allwyn writes teams as its data providers do ("Bili Tygri Liberec", "Cazoo Baskonia Vitoria-Gasteiz"); the comparison pairs events
only when both team names are equal after normalisation, so every differing name needs an alias in src/config/allwyn-aliases.ts.
This script lists Allwyn events in curated competitions next to the events already on kurzovyradar.cz (same competition, same
kick-off) and prints the proposed pairs with a similarity score. A human reads the list; nothing is written automatically.

  ALLWYN_API_KEY=... ALLWYN_ODDS_URL=https://apigw-uat.allwyn.cz/openbet/orchestrations python3 scripts/allwyn-aliases.py [days]

Lines marked "??" are ambiguous or weak and must be checked by hand; "UNMAPPED" lists Allwyn competitions without a slug
in src/config/allwyn-map.ts (add them there first).
"""
import datetime, difflib, json, os, re, sys, unicodedata, urllib.request

DAYS = int(sys.argv[1]) if len(sys.argv) > 1 else 7
KEY = os.environ["ALLWYN_API_KEY"]
BASE = os.environ.get("ALLWYN_ODDS_URL", "https://apigw-uat.allwyn.cz/openbet/orchestrations").rstrip("/")
SITE = "https://kurzovyradar.cz/api/events.json"

# Keep in sync with src/config/allwyn-map.ts (parsed from it, so there is one list).
MAP_TS = os.path.join(os.path.dirname(__file__), "..", "src", "config", "allwyn-map.ts")
mapping = dict(re.findall(r"'([^']+ / [^']+ / [^']+)':\s*\{\s*sport:\s*'[a-z-]+',\s*slug:\s*'([a-z0-9-]+)'", open(MAP_TS, encoding="utf-8").read()))

def get(url, headers=None):
    req = urllib.request.Request(url, headers={"Accept-Encoding": "gzip", **(headers or {})})
    with urllib.request.urlopen(req, timeout=60) as r:
        data = r.read()
        if r.headers.get("Content-Encoding") == "gzip":
            import gzip
            data = gzip.decompress(data)
        return json.loads(data)

now = datetime.datetime.now(datetime.timezone.utc)
fmt = lambda d: d.strftime("%Y-%m-%dT%H:%M:%SZ")
q = f"startTimeFrom={fmt(now)}&startTimeTo={fmt(now + datetime.timedelta(days=DAYS))}"
al = get(f"{BASE}/sazkaEventsDrilldownList?{q}", {"ocp-apim-subscription-key": KEY})["data"]["events"] or []
kr = get(SITE)["events"]

STOP = {"hc", "fc", "bc", "kk", "sk", "ac", "as", "fk", "sc", "cf", "bk", "ik", "if", "sv", "tsv", "vfb", "vfl", "rb", "club", "de", "city", "united", "the"}
def key(s):
    s = unicodedata.normalize("NFD", s).encode("ascii", "ignore").decode().lower()
    return [t for t in re.split(r"[^a-z0-9]+", s) if t and t not in STOP]

def pkey(s):
    """Same as participantKey() in src/server/normalize/participants.ts: what the importer really compares."""
    s = re.sub(r"\s+", " ", s.strip())
    s = unicodedata.normalize("NFD", s)
    s = "".join(c for c in s if not unicodedata.combining(c)).lower()
    return re.sub(r"[^\w()]+", " ", s, flags=re.UNICODE).replace("_", " ").strip()

def sim(a, b):
    ka, kb = " ".join(key(a)), " ".join(key(b))
    if not ka or not kb:
        return 0.0
    best = difflib.SequenceMatcher(None, ka, kb).ratio()
    ta, tb = set(key(a)), set(key(b))
    if ta and tb and (ta <= tb or tb <= ta):
        best = max(best, 0.9)
    # a Czech short name is often the first word of the long one ("Liberec" in "Bili Tygri Liberec")
    if any(t in tb for t in ta) or any(t in ta for t in tb):
        best = max(best, 0.7)
    return best

def ts(s):
    return int(datetime.datetime.fromisoformat(s.replace("Z", "+00:00")).timestamp())

def path(e):
    n = sorted(e.get("drilldownNodes") or [], key=lambda x: x["levelNumber"])
    return " / ".join(x["name"] for x in n if x["levelNumber"] >= 2)

unmapped, rows = {}, []
for e in al:
    if e.get("liveNow") or e.get("started"):
        continue
    p = path(e)
    slug = mapping.get(p)
    if not slug:
        unmapped[p] = unmapped.get(p, 0) + 1
        continue
    side = {t["side"]: t["name"] for t in e.get("teams") or []}
    if "HOME" not in side or "AWAY" not in side:
        continue
    t = ts(e["startTime"])
    cands = [k for k in kr if k["comp"] == slug and abs(k["startAt"] - t) <= 300]
    scored = sorted(((sim(side["HOME"], k["home"]) + sim(side["AWAY"], k["away"]), k) for k in cands), key=lambda x: -x[0])
    rows.append((slug, e["startTime"], side["HOME"], side["AWAY"], scored))

print(f"# {len(al)} Allwyn events, {len(rows)} in mapped competitions\n")
pairs = {}
for slug, start, h, a, scored in rows:
    if not scored:
        print(f"--  {slug:22} {start[5:16]}  {h} v {a}   (no event with that kick-off on kurzovyradar)")
        continue
    score, k = scored[0]
    weak = score < 1.2 or (len(scored) > 1 and scored[1][0] > score - 0.3)
    mark = "??" if weak else "OK"
    print(f"{mark}  {slug:22} {start[5:16]}  {h} v {a}  =>  {k['home']} - {k['away']}   ({score:.2f})")
    if not weak:
        for src, dst in ((h, k["home"]), (a, k["away"])):
            if pkey(src) != pkey(dst):
                pairs[src] = dst

print("\n# Proposed aliases (check each by hand, then paste into src/config/allwyn-aliases.ts)")
for src, dst in sorted(pairs.items()):
    print(f"  {json.dumps(src, ensure_ascii=False)}: {json.dumps(dst, ensure_ascii=False)},")
if unmapped:
    print("\n# UNMAPPED Allwyn competitions (add to src/config/allwyn-map.ts if we curate them):")
    for p, n in sorted(unmapped.items()):
        print(f"  {n:3}  {p}")
