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

def manifest_from_sources(weeks, source_schedule, season):
    """Independent weekly scoreboard plus schedule listing. No final inferred from kickoff."""
    official = defaultdict(list)
    for week, page in weeks.items():
        for event in page["events"]:
            if event["season"]["year"] != season or event["season"]["type"] != 2 or event["week"]["number"] != week:
                raise ValueError("Wrong scoreboard season/week")
            comp = unique(event["competitions"])
            if not comp or comp["id"] != event["id"]:
                raise ValueError("Ambiguous competition")
            sides = {c["homeAway"]:team(c["team"]["abbreviation"]) for c in comp["competitors"]}
            if len(comp["competitors"]) != 2 or set(sides) != {"away","home"}:
                raise ValueError("Ambiguous sides")
            k = f"{season}_{week:02}_{sides['away']}_{sides['home']}"
            status = event["status"]["type"]
            official[k].append({"key":k,"week":week,"provider_id":event["id"],"kickoff":event["date"],
                                 "home":sides["home"],"away":sides["away"],
                                 "final":status["name"] == "STATUS_FINAL" and status["completed"] is True})
    expected = defaultdict(list)
    for row in source_schedule:
        if num(row["season"]) == season and row["game_type"] == "REG" and num(row["week"]) in weeks:
            expected[raw_key(row)].append(row)
    # Missing event in either source invalidates that week, even if 32 teams still appear.
    invalid_weeks = set()
    for k in expected.keys() | official.keys():
        a,b = unique(expected[k]),unique(official[k])
        if not a or not b or a["espn"] != b["provider_id"] or team(a["home_team"]) != b["home"] or team(a["away_team"]) != b["away"]:
            invalid_weeks.add(int(k.split("_")[1]))
    ids = Counter(e["provider_id"] for xs in official.values() for e in xs)
    for xs in official.values():
        for e in xs:
            if ids[e["provider_id"]] != 1:
                invalid_weeks.add(e["week"])
    return {"events":[e for xs in official.values() for e in xs], "weeks":sorted(weeks),"invalidWeeks":sorted(invalid_weeks)}

def build_inventory(schedule, rows, cutoff, season, manifest, snaps, rosters):
    """Keep expected games independently of canonical/stat filtering. All positive
    offensive snaps must crosswalk by exact week/team/PFR to GSIS and explicit stat row."""
    scheduled = defaultdict(list)
    for g in schedule:
        if g["season"] == season:
            scheduled[game_key(g)].append(g)
    official = defaultdict(list)
    for e in manifest["events"]:
        official[e["key"]].append(e)
    games, by_game, invalid = {}, defaultdict(list), set()
    invalid_weeks = set(manifest["invalidWeeks"])
    for k in set(official) | {k for k in scheduled if int(k.split("_")[1]) in manifest["weeks"]}:
        event, g = unique(official[k]), unique(scheduled[k])
        w = int(k.split("_")[1])
        if not event or not g or g["kickoff_tbd"] or not event["final"] or g["provider_id"] != event["provider_id"] or dt(g["kickoff"]) != dt(event["kickoff"]) or dt(g["kickoff"]) >= cutoff:
            invalid_weeks.add(w)
            continue
        games[k] = g
    for r in rows:
        k = raw_key(r)
        g = games.get(k)
        if not g or r["season_type"] != "REG" or num(r["season"]) != season or num(r["week"]) != g["week"]:
            continue
        if {team(r["team"]), team(r["opponent_team"])} != {g["home_abbreviation"], g["away_abbreviation"]} or team(r["team"]) == team(r["opponent_team"]):
            invalid.add(k)
            continue
        by_game[k].append(r)
    crosswalk = defaultdict(list)
    for r in rosters:
        if num(r["season"]) == season and r["game_type"] == "REG" and r["pfr_id"]:
            crosswalk[(num(r["week"]),team(r["team"]),r["pfr_id"])].append(r)
    participants = defaultdict(list)
    for p in snaps:
        k = raw_key(p)
        g = games.get(k)
        if not g: continue
        if p["game_type"] != "REG" or num(p["season"]) != season or num(p["week"]) != g["week"] or {team(p["team"]),team(p["opponent"])} != {g["home_abbreviation"],g["away_abbreviation"]} or team(p["team"]) == team(p["opponent"]) or num(p["offense_snaps"]) is None:
            invalid.add(k); continue
        if num(p["offense_snaps"]) <= 0: continue
        x=unique(crosswalk[(g["week"],team(p["team"]),p["pfr_player_id"])])
        # Crosswalk every skill participant; blank/ambiguous identity is not a zero.
        if p["position"] not in ("RB","FB","HB","WR","QB","TE"): continue
        if not x or not re.fullmatch(r"00-\d{7}", x["gsis_id"]):
            invalid.add(k); continue
        group = "RB" if p["position"] in ("RB","FB","HB") else p["position"]
        participants[k].append((team(p["team"]),group,x["gsis_id"],num(p["offense_snaps"])))
    valid = {}
    coverage = {}
    for k, rs in by_game.items():
        if k in invalid or len({r["player_id"] for r in rs}) != len(rs) or not all(re.fullmatch(r"00-\d{7}", r["player_id"]) for r in rs):
            continue
        if {team(r["team"]) for r in rs} != {games[k]["home_abbreviation"], games[k]["away_abbreviation"]}:
            continue
        ps=participants[k]
        if len({p[2] for p in ps}) != len(ps): continue
        valid[k]=rs
        coverage[k]=ps
    return games, valid, coverage, manifest["weeks"], invalid_weeks

def rankings(games, inv, coverage, weeks, invalid_weeks, week, position, field):
    """All 32 teams, all eligible prior-week canonical games; no future/same-week leakage.
    Missing groups, malformed stats or incomplete schedules fail closed rather than become zero."""
    if not set(range(1,week)).issubset(weeks) or any(w<week for w in invalid_weeks): return {}
    expected = Counter()
    values = defaultdict(list)
    for k, g in games.items():
        if g["week"] >= week:
            continue
        for defense in (g["home_abbreviation"], g["away_abbreviation"]):
            expected[defense] += 1
            rs = [r for r in inv.get(k, []) if team(r["opponent_team"]) == defense and r["position_group"] == position]
            vs = [num(r.get(field)) for r in rs]
            required = {p[2] for p in coverage.get(k,[]) if p[0]!=defense and p[1]==position}
            # Every explicit positive-snap player must be represented. No imputing zero.
            if required and required == {r["player_id"] for r in rs} and rs and all(v is not None for v in vs):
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

def lions_availability(report, leg, roster, report_time, cutoff):
    if not report or not report_time or not (timedelta(0)<=cutoff-report_time<=timedelta(hours=48)):
        return "UNKNOWN", None
    if leg["home_abbreviation"]!="DET" or leg["away_abbreviation"]!="NYG" or leg["season"]!=2026 or leg["week"]!=16 or team(roster["team"])!="DET":
        return "UNKNOWN",None
    title=re.search(r"<title>(.*?)</title>",report,re.S)
    if not title or html.unescape(title[1]).strip()!="New York Giants vs. Detroit Lions injury report and game designations: Saturday, Dec. 26":
        return "UNKNOWN",None
    matches=[]
    for table in re.findall(r"<table\b.*?</table>",report,re.S):
        rows=[[html.unescape(re.sub(r"<[^>]+>","",c)).strip() for c in re.findall(r"<t[dh]\b[^>]*>(.*?)</t[dh]>",r,re.S)] for r in re.findall(r"<tr\b[^>]*>.*?</tr>",table,re.S)]
        if not rows or rows[0]!=["Player","Position","Injury","Thursday","Friday*","Saturday*","Game Status"]: continue
        matches.extend(r for r in rows[1:] if len(r)==7 and r[0]==roster["full_name"] and r[1]==roster["position"])
    row=unique(matches)
    status={"Out":"OUT","Doubtful":"DOUBTFUL","Questionable":"QUESTIONABLE"}.get(row[-1],"UNKNOWN") if row else "UNKNOWN"
    return status,stamp(report_time) if status!="UNKNOWN" else None

def produce(legs, schedule, stats, rosters, cutoff, receipts, report="", report_time=None, manifest=None, snaps=None, lions="", lions_time=None):
    inventories = {}
    ranks = {}
    result = []
    for leg in legs:
        market = re.fullmatch(r"Full game · ([1-9][0-9]{0,2})\+ (rushing yards|receiving yards|passing yards|receptions)", leg["market"])
        g = unique([g for g in schedule if g["id"] == leg["game_id"] and not g["kickoff_tbd"] and dt(g["kickoff"]) > cutoff and g["provider_id"] == leg["provider_id"] and g["kickoff"] == leg["kickoff"] and all(g[k] == leg[k] for k in ("season","week","home_abbreviation","away_abbreviation"))])
        roster = unique([r for r in rosters if r["gsis_id"] == leg["player_id"] and num(r["season"]) == leg["season"] and num(r["week"]) == leg["week"] and r["game_type"] == "REG"])
        current_event = unique([e for e in manifest["events"] if g and e["key"]==game_key(g) and e["provider_id"]==g["provider_id"] and dt(e["kickoff"])==dt(g["kickoff"]) and not e["final"]])
        if not market or not g or not current_event or not roster or roster["status"] != "ACT" or roster["full_name"] != leg["name"] or roster["position"] != leg["position"] or team(roster["team"]) not in (g["away_abbreviation"],g["home_abbreviation"]):
            result.append({"legKey":leg["leg_key"],"gameId":leg["game_id"],"status":"UNVERIFIED","gap":"Exact current-week roster/subject or canonical game unavailable"})
            continue
        current_team = team(roster["team"])
        opponent = g["away_abbreviation"] if current_team == g["home_abbreviation"] else g["home_abbreviation"]
        field, opportunity = MARKETS[market[2]]
        season, week, position = g["season"], g["week"], roster["position"]
        if season not in inventories:
            inventories[season] = build_inventory(schedule, stats, cutoff, season, manifest, snaps, rosters)
        games, inv, participation, weeks, invalid_weeks = inventories[season]
        def get_rank(w):
            key = (season,w,position,field)
            if key not in ranks:
                ranks[key] = rankings(games, inv, participation, weeks, invalid_weeks, w, position, field)
            return ranks[key]
        current = get_rank(week).get(opponent)
        appearances = []
        for k, rs in inv.items():
            past = games[k]
            if past["week"] >= week:
                continue
            r = unique([r for r in rs if r["player_id"] == leg["player_id"] and r["position_group"] == position])
            if not r or not any(p[2]==leg["player_id"] and p[0]==team(r["team"]) and p[1]==position for p in participation.get(k,[])):
                continue
            value, volume = num(r.get(field)), num(r.get(opportunity))
            # Count only explicitly observed opportunities. Zero volume does not establish a played-zero.
            if value is None or volume is None or volume <= 0:
                continue
            past_rank = get_rank(past["week"]).get(team(r["opponent_team"]))
            appearances.append({"gameId":past["id"],"sourceGameId":r["game_id"],"playerId":leg["player_id"],"final":True,"date":stamp(dt(past["kickoff"])),"week":past["week"],"team":team(r["team"]),"opponent":team(r["opponent_team"]),"value":value,"opportunities":volume,"rank":past_rank["rank"] if past_rank else None})
        appearances.sort(key=lambda x:x["date"], reverse=True)
        comparables = [a for a in appearances if current and a["rank"] and tier(a["rank"]) == tier(current["rank"])]
        recent = appearances[:5]
        status, observed = availability(report, leg, roster, report_time, cutoff) if current_team=="NYG" else lions_availability(lions,leg,roster,lions_time,cutoff)
        packet_receipts=dict(receipts)
        if current_team=="DET":
            packet_receipts["availability"]=receipts.get("lionsAvailability")
        result.append({"legKey":leg["leg_key"],"gameId":g["id"],"providerId":g["provider_id"],"playerId":leg["player_id"],"player":leg["name"],"market":leg["market"],"season":season,"week":week,"team":current_team,"opponent":opponent,"position":position,"kickoff":stamp(dt(g["kickoff"])),"retrievedAt":stamp(cutoff),"expiresAt":stamp(min(dt(g["kickoff"]),cutoff+timedelta(hours=8))),"receipts":packet_receipts,"rosterStatus":"ACT","availability":status,"availabilityObservedAt":observed,"matchup":current,"gap":None if current else "Independent fixture or position participant/stat completeness not established","comparables":comparables,"recent":recent,"roof":g.get("roof"),"status":"UNVERIFIED"})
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

def verify_source_manifest(files, cutoff, manifest_path, receipts):
    archived=json.loads(manifest_path.read_text())
    if dt(archived["assembledAt"]) != cutoff:
        raise ValueError("Manifest assembly time mismatch")
    refs=defaultdict(list)
    for r in archived["sources"]: refs[r["file"]].append(r)
    if set(refs)!={p.name for p in files.values()} or any(len(v)!=1 for v in refs.values()):
        raise ValueError("Missing, duplicate or unknown manifest input")
    for key,p in files.items():
        record=refs[p.name][0]
        if record["sha256"]!=receipts[key] or record["bytes"]!=p.stat().st_size or dt(record["captureLocalFileMtimeUtc"])>cutoff:
            raise ValueError("Source receipt bytes/time mismatch")
    return digest(manifest_path)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--schedule", required=True, type=Path)
    parser.add_argument("--legs", required=True, type=Path)
    parser.add_argument("--stats", required=True, type=Path)
    parser.add_argument("--rosters", required=True, type=Path)
    parser.add_argument("--giants-report", type=Path)
    parser.add_argument("--lions-report", type=Path)
    parser.add_argument("--source-schedule", required=True,type=Path)
    parser.add_argument("--snap-counts", required=True,type=Path)
    parser.add_argument("--scoreboard-dir", required=True,type=Path)
    parser.add_argument("--retrieved-at", required=True, help="UTC time of local snapshot collection; not source publication time")
    parser.add_argument("--source-manifest", type=Path, help="exact archived byte manifest; required for typed row export")
    parser.add_argument("--table-rows", action="store_true", help="emit proposed private insert records, never execute SQL")
    a = parser.parse_args()
    cutoff = dt(a.retrieved_at)
    if cutoff.utcoffset() != timedelta(0):
        raise ValueError("retrieved-at must be UTC")
    files = {"schedule":a.schedule,"legs":a.legs,"stats":a.stats,"roster":a.rosters}
    if a.giants_report:
        files["availability"] = a.giants_report
    if a.lions_report: files["lionsAvailability"]=a.lions_report
    files.update(sourceSchedule=a.source_schedule,snapCounts=a.snap_counts)
    weeks = {int(p.stem.removeprefix("espn-week")):p for p in a.scoreboard_dir.glob("espn-week*.json")}
    files.update({f"scoreboardWeek{w}":p for w,p in weeks.items()})
    receipts = {k:digest(v) for k,v in files.items()}
    if a.table_rows and not a.source_manifest:
        raise ValueError("Typed row export requires a byte manifest for independent review")
    if a.source_manifest:
        receipts["sourceManifest"]=verify_source_manifest(files,cutoff,a.source_manifest,receipts)
    manifest = manifest_from_sources({w:json.loads(p.read_text()) for w,p in weeks.items()},list(csv.DictReader(a.source_schedule.open())),2026)
    snaps = list(csv.DictReader(a.snap_counts.open()))
    report = a.giants_report.read_text() if a.giants_report else ""
    articles = []
    for raw in re.findall(r'<script[^>]*type="application/ld\+json"[^>]*>(.*?)</script>', report, re.S):
        data = json.loads(raw)
        if isinstance(data, dict) and data.get("@type") == "NewsArticle" and data.get("url") == "https://www.giants.com/news/injury-report-statuses-for-giants-vs-lions" and data.get("headline") == "Injury Report: Statuses for Giants vs. Lions" and "Week 16 matchup" in data.get("articleBody", ""):
            articles.append(data)
    article = unique(articles)
    observed = dt(article["dateModified"]) if article and dt(article["datePublished"]) <= dt(article["dateModified"]) <= cutoff else None
    lions=a.lions_report.read_text() if a.lions_report else ""
    lions_articles=[]
    for raw in re.findall(r'<script[^>]*type="application/ld\+json"[^>]*>(.*?)</script>',lions,re.S):
        data=json.loads(raw)
        if isinstance(data,dict) and data.get("@type")=="NewsArticle" and data.get("url")=="https://www.detroitlions.com/news/lions-vs-giants-injury-report-dec-26-stbrown-miller-cochran" and data.get("headline")=="Lions vs. Giants injury report: Dec. 26":
            lions_articles.append(data)
    la=unique(lions_articles)
    lions_time=dt(la["dateModified"]) if la and dt(la["datePublished"])<=dt(la["dateModified"])<=cutoff else None
    with a.stats.open() as s, a.rosters.open() as r:
        packets = produce(json.loads(a.legs.read_text()),json.loads(a.schedule.read_text()),list(csv.DictReader(s)),list(csv.DictReader(r)),cutoff,receipts,report,observed,manifest,snaps,lions,lions_time)
    print(json.dumps(list(table_rows(packets)) if a.table_rows else packets, indent=2))

if __name__ == "__main__":
    main()
