"""Offline producer, reads local snapshots only. No network, DB, publish, or UI actions."""
import argparse
import csv
import hashlib
import html
import json
import re
from collections import Counter, defaultdict
from datetime import datetime, timezone, timedelta
from pathlib import Path

MARKETS = {"rushing yards": ("rushing_yards", "carries"),
           "receiving yards": ("receiving_yards", "targets"),
           "passing yards": ("passing_yards", "attempts"),
           "receptions": ("receptions", "targets")}
ALIASES = {"LA": "LAR", "WAS": "WSH"}
TEAMS = set("ARI ATL BAL BUF CAR CHI CIN CLE DAL DEN DET GB HOU IND JAX KC LAC LAR LV MIA MIN NE NO NYG NYJ PHI PIT SEA SF TB TEN WSH".split())

def team(t):
    return ALIASES.get(t, t)

def dt(s):
    return datetime.fromisoformat(s.replace("Z", "+00:00"))

def stamp(d):
    return d.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")

def digest(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()

def num(s):
    # A blank or missing stat is never zero. These source columns are integer counts/yards.
    return int(s) if isinstance(s, str) and re.fullmatch(r"-?\d+", s) else None

def game_key(g):
    return f"{g['season']}_{g['week']:02}_{g['away_abbreviation']}_{g['home_abbreviation']}"

def raw_key(r):
    bits = r["game_id"].split("_")
    return "_".join(bits[:2] + [team(x) for x in bits[2:]]) if len(bits) == 4 else ""

def tier(rank):
    return (rank - 1) // 8

def unique(xs):
    return xs[0] if len(xs) == 1 else None

def build_inventory(schedule, rows, cutoff, season):
    """Exact regular-season canonical game and reciprocal team; duplicate athlete invalidates game."""
    scheduled = defaultdict(list)
    for g in schedule:
        if g["season"] == season and not g["kickoff_tbd"]:
            scheduled[game_key(g)].append(g)
    games = {k: v[0] for k, v in scheduled.items() if len(v) == 1}
    by_game = defaultdict(list)
    invalid = set()
    for r in rows:
        k = raw_key(r)
        g = games.get(k)
        if not g or r["season_type"] != "REG" or num(r["season"]) != season or num(r["week"]) != g["week"] or dt(g["kickoff"]) >= cutoff:
            continue
        teams = {g["home_abbreviation"], g["away_abbreviation"]}
        if {team(r["team"]), team(r["opponent_team"])} != teams or team(r["team"]) == team(r["opponent_team"]):
            invalid.add(k)
            continue
        by_game[k].append(r)
    # For a game to count, require each side, unique athlete identity, and exact matching rows.
    valid = {}
    for k, rs in by_game.items():
        if k in invalid or len({r["player_id"] for r in rs}) != len(rs) or not all(re.fullmatch(r"00-\d{7}", r["player_id"]) for r in rs):
            continue
        if {team(r["team"]) for r in rs} != {games[k]["home_abbreviation"], games[k]["away_abbreviation"]}:
            continue
        valid[k] = rs
    return games, valid

def rankings(games, inv, week, position, field):
    """All 32 teams, all eligible prior-week canonical games; no future/same-week leakage.
    Missing groups, malformed stats or incomplete schedules fail closed rather than become zero."""
    expected = Counter()
    values = defaultdict(list)
    for k, g in games.items():
        if g["week"] >= week:
            continue
        for defense in (g["home_abbreviation"], g["away_abbreviation"]):
            expected[defense] += 1
            rs = [r for r in inv.get(k, []) if team(r["opponent_team"]) == defense and r["position_group"] == position]
            vs = [num(r.get(field)) for r in rs]
            if rs and all(v is not None for v in vs):
                values[defense].append(sum(vs))
    if set(expected) != TEAMS or any(expected[t] < 3 or len(values[t]) != expected[t] for t in TEAMS):
        return {}
    means = {t: sum(values[t])/len(values[t]) for t in TEAMS}
    # Shared rank for exact ties; no alphabetical bias.
    return {t: {"rank": 1+sum(v < means[t] for v in means.values()), "of": 32,
                "games": len(values[t]), "allowed": round(means[t], 3)} for t in TEAMS}

def availability(report, leg, roster, report_time, cutoff):
    """Official Giants report, exact event title/date and exact roster-bound name/position.
    Only explicit entries count; '-' means no game designation, NOT active. No inference from absence."""
    if not report or not report_time or not (timedelta(0) <= cutoff-report_time <= timedelta(hours=48)):
        return "UNKNOWN", None
    if leg["home_abbreviation"] != "DET" or leg["away_abbreviation"] != "NYG" or leg["season"] != 2026 or leg["week"] != 16 or roster["team"] != "NYG":
        return "UNKNOWN", None
    title = re.search(r"<title>(.*?)</title>", report, re.S)
    if not title or html.unescape(title[1]).strip() != "Injury Report: Statuses for Giants vs. Lions":
        return "UNKNOWN", None
    matches = []
    for table in re.findall(r"<table\b.*?</table>", report, re.S):
        cells = lambda row: [html.unescape(re.sub(r"<[^>]+>", "", x)).strip() for x in re.findall(r"<t[dh]\b[^>]*>(.*?)</t[dh]>", row, re.S)]
        rows = [cells(row) for row in re.findall(r"<tr\b[^>]*>.*?</tr>", table, re.S)]
        if not rows or rows[0] != ["Player", "Injury", "Game Status", "Thu", "Fri*", "Sat"]:
            continue
        matches.extend(row for row in rows[1:] if len(row) == 6 and row[0] == roster["position"]+" "+roster["full_name"])
    row = unique(matches)
    if not row:
        return "UNKNOWN", None
    statuses = {"Out":"OUT", "Doubtful":"DOUBTFUL", "Questionable":"QUESTIONABLE"}
    status = statuses.get(row[2], "NO_DESIGNATION" if row[2] == "-" and row[-1] == "FP" else "UNKNOWN")
    return status, stamp(report_time) if status != "UNKNOWN" else None

def produce(legs, schedule, stats, rosters, cutoff, receipts, report="", report_time=None):
    inventories = {}
    ranks = {}
    result = []
    for leg in legs:
        market = re.fullmatch(r"Full game · ([1-9][0-9]{0,2})\+ (rushing yards|receiving yards|passing yards|receptions)", leg["market"])
        g = unique([g for g in schedule if g["id"] == leg["game_id"] and not g["kickoff_tbd"] and dt(g["kickoff"]) > cutoff and g["provider_id"] == leg["provider_id"] and g["kickoff"] == leg["kickoff"] and all(g[k] == leg[k] for k in ("season","week","home_abbreviation","away_abbreviation"))])
        roster = unique([r for r in rosters if r["gsis_id"] == leg["player_id"] and num(r["season"]) == leg["season"] and num(r["week"]) == leg["week"] and r["game_type"] == "REG"])
        if not market or not g or not roster or roster["status"] != "ACT" or roster["full_name"] != leg["name"] or roster["position"] != leg["position"] or team(roster["team"]) not in (g["away_abbreviation"],g["home_abbreviation"]):
            result.append({"legKey":leg["leg_key"],"gameId":leg["game_id"],"status":"UNVERIFIED","gap":"Exact current-week roster/subject or canonical game unavailable"})
            continue
        current_team = team(roster["team"])
        opponent = g["away_abbreviation"] if current_team == g["home_abbreviation"] else g["home_abbreviation"]
        field, opportunity = MARKETS[market[2]]
        season, week, position = g["season"], g["week"], roster["position"]
        if season not in inventories:
            inventories[season] = build_inventory(schedule, stats, cutoff, season)
        games, inv = inventories[season]
        def get_rank(w):
            key = (season,w,position,field)
            if key not in ranks:
                ranks[key] = rankings(games, inv, w, position, field)
            return ranks[key]
        current = get_rank(week).get(opponent)
        appearances = []
        for k, rs in inv.items():
            past = games[k]
            if past["week"] >= week:
                continue
            r = unique([r for r in rs if r["player_id"] == leg["player_id"] and r["position_group"] == position])
            if not r:
                continue
            value, volume = num(r.get(field)), num(r.get(opportunity))
            # Count only explicitly observed opportunities. Zero volume does not establish a played-zero.
            if value is None or volume is None or volume <= 0:
                continue
            past_rank = get_rank(past["week"]).get(team(r["opponent_team"]))
            appearances.append({"gameId":past["id"],"sourceGameId":r["game_id"],"date":stamp(dt(past["kickoff"])),"week":past["week"],"team":team(r["team"]),"opponent":team(r["opponent_team"]),"value":value,"opportunities":volume,"rank":past_rank["rank"] if past_rank else None})
        appearances.sort(key=lambda x:x["date"], reverse=True)
        comparables = [a for a in appearances if current and a["rank"] and tier(a["rank"]) == tier(current["rank"])]
        recent = appearances[:5]
        status, observed = availability(report, leg, roster, report_time, cutoff)
        result.append({"legKey":leg["leg_key"],"gameId":g["id"],"providerId":g["provider_id"],"playerId":leg["player_id"],"player":leg["name"],"market":leg["market"],"season":season,"week":week,"team":current_team,"opponent":opponent,"position":position,"kickoff":stamp(dt(g["kickoff"])),"retrievedAt":stamp(cutoff),"expiresAt":stamp(min(dt(g["kickoff"]),cutoff+timedelta(hours=8))),"receipts":receipts,"rosterStatus":"ACT","availability":status,"availabilityObservedAt":observed,"matchup":current,"comparables":comparables,"recent":recent,"roof":g.get("roof"),"status":"UNVERIFIED"})
    return result


def table_rows(packets):
    """Only complete historical packets become proposed private table records.
    Raw packet is retained privately; no SQL execution or credential handling."""
    for p in packets:
        if not p.get("matchup") or not p["recent"]:
            continue
        r = p["receipts"]
        m = p["matchup"]
        row = {"leg_key":p["legKey"],"game_id":p["gameId"],"player_id":p["playerId"],"player":p["player"],"market":p["market"],"season":p["season"],"week":p["week"],"team":p["team"],"opponent":p["opponent"],"kickoff":p["kickoff"],"recorded_at":p["retrievedAt"],"expires_at":p["expiresAt"],"rank":m["rank"],"rank_games":m["games"],"allowed":m["allowed"],"availability":p["availability"],"availability_observed_at":p["availabilityObservedAt"],"stats_sha":r["stats"],"roster_sha":r["roster"],"schedule_sha":r["schedule"],"legs_sha":r["legs"],"availability_sha":r.get("availability"),"packet":p}
        for kind in ("recent","comparable"):
            xs = p["recent" if kind == "recent" else "comparables"]
            for key, field in (("game_ids","gameId"),("dates","date"),("values","value"),("opportunities","opportunities")):
                row[kind+"_"+key] = [x[field] for x in xs]
        yield row

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--schedule", required=True, type=Path)
    parser.add_argument("--legs", required=True, type=Path)
    parser.add_argument("--stats", required=True, type=Path)
    parser.add_argument("--rosters", required=True, type=Path)
    parser.add_argument("--giants-report", type=Path)
    parser.add_argument("--retrieved-at", required=True, help="UTC time of local snapshot collection; not source publication time")
    parser.add_argument("--table-rows", action="store_true", help="emit proposed private insert records, never execute SQL")
    a = parser.parse_args()
    cutoff = dt(a.retrieved_at)
    if cutoff.utcoffset() != timedelta(0):
        raise ValueError("retrieved-at must be UTC")
    files = {"schedule":a.schedule,"legs":a.legs,"stats":a.stats,"roster":a.rosters}
    if a.giants_report:
        files["availability"] = a.giants_report
    receipts = {k:digest(v) for k,v in files.items()}
    report = a.giants_report.read_text() if a.giants_report else ""
    articles = []
    for raw in re.findall(r'<script[^>]*type="application/ld\+json"[^>]*>(.*?)</script>', report, re.S):
        data = json.loads(raw)
        if isinstance(data, dict) and data.get("@type") == "NewsArticle" and data.get("url") == "https://www.giants.com/news/injury-report-statuses-for-giants-vs-lions" and data.get("headline") == "Injury Report: Statuses for Giants vs. Lions" and "Week 16 matchup" in data.get("articleBody", ""):
            articles.append(data)
    article = unique(articles)
    observed = dt(article["dateModified"]) if article and dt(article["datePublished"]) <= dt(article["dateModified"]) <= cutoff else None
    with a.stats.open() as s, a.rosters.open() as r:
        packets = produce(json.loads(a.legs.read_text()),json.loads(a.schedule.read_text()),list(csv.DictReader(s)),list(csv.DictReader(r)),cutoff,receipts,report,observed)
    print(json.dumps(list(table_rows(packets)) if a.table_rows else packets, indent=2))

if __name__ == "__main__":
    main()
