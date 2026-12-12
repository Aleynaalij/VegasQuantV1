"""Premier League player identity for soccer cards: ESPN athlete ids and club per player.

Reads ESPN's public club rosters (the same site.api.espn.com feed sports-sync uses for fixtures).
Stores only id, club and whether ESPN has a headshot; ESPN has one for few Premier League
players, so the card falls back to the club crest. Identity only: not a lineup or availability.
"""
from datetime import datetime, timezone
import hashlib
import json
from pathlib import Path
import urllib.request

BASE = "https://site.api.espn.com/apis/site/v2/sports/soccer/eng.1"


def get(url):
    with urllib.request.urlopen(url, timeout=30) as r:
        return r.read()


def main():
    teams = json.loads(get(f"{BASE}/teams"))["sports"][0]["leagues"][0]["teams"]
    clubs, players, digest = {}, {}, hashlib.sha256()
    for t in sorted(teams, key=lambda t: int(t["team"]["id"])):
        tid = t["team"]["id"]
        raw = get(f"{BASE}/teams/{tid}/roster")
        digest.update(raw)
        clubs[tid] = t["team"]["abbreviation"]
        for a in json.loads(raw).get("athletes", []):
            if not str(a.get("id", "")).isdigit() or not a.get("displayName"):
                continue
            # [espn athlete id, ESPN club id, 1 when ESPN serves a headshot]
            players.setdefault(a["displayName"].strip(), []).append(
                [a["id"], tid, 1 if (a.get("headshot") or {}).get("href") else 0]
            )
    out = {
        "source": f"{BASE}/teams/{{id}}/roster",
        "sha256": digest.hexdigest(),
        "retrieved_at": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "attribution": "Player identity, headshots and crests: ESPN. Identity only; not a lineup or availability.",
        "clubs": clubs,
        "players": dict(sorted(players.items())),
    }
    Path("src/lib/soccer-portraits.json").write_text(json.dumps(out, indent=1, ensure_ascii=False) + "\n")
    n = sum(len(v) for v in players.values())
    print("clubs", len(clubs), "players", n, "headshots", sum(p[2] for v in players.values() for p in v))


if __name__ == "__main__":
    main()
