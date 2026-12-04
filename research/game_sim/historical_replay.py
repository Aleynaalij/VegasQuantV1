"""Extract a review-only Super Bowl LIX replay from the pinned nflverse release."""
import csv
import gzip
import hashlib
import json
import sys
from pathlib import Path

GAME = "2024_22_KC_PHI"
DIGEST = "323fe04d88243977fafb83749d797cf5aa742cd4056e24b1de9d3215db286b13"


def extract(path):
    if hashlib.sha256(path.read_bytes()).hexdigest() != DIGEST:
        raise ValueError("Unexpected source bytes")
    with gzip.open(path, "rt", encoding="utf-8", newline="") as handle:
        rows = [r for r in csv.DictReader(handle) if r["game_id"] == GAME]
    ids = [int(r["play_id"]) for r in rows]
    if len(rows) != 176 or len(ids) != len(set(ids)) or rows[-1]["desc"] != "END GAME":
        raise ValueError("Unexpected source order, coverage or terminal marker")

    def score(row):
        return {side: int(row[f"total_{side}_score"]) for side in ("home", "away")}

    def optional_int(value):
        return int(value) if value else None

    previous_score = {"home": 0, "away": 0}
    events = []
    for index, row in enumerate(rows):
        period = int(row["qtr"])
        kind = row["play_type"] or ("end_game" if index == len(rows) - 1 else "source_marker")
        # The feed's posteam can denote the receiving team on kickoffs.
        possession = row["posteam_type"] if kind not in ("kickoff", "source_marker") else None
        if possession not in ("home", "away"):
            possession = None
        after_score = score(row)
        events.append({
            "id": row["play_id"], "sequence": index, "kind": kind,
            "before": {"period": period, "clock_s": optional_int(row["quarter_seconds_remaining"]),
                       "possession": possession, "score": previous_score},
            "after": {"period": period, "clock_s": 0 if kind == "end_game" else None,
                      "possession": None, "score": after_score},
            "yards": optional_int(row["yards_gained"]),
        })
        previous_score = after_score
    if previous_score != {"home": 40, "away": 22}:
        raise ValueError("Final disagrees with NFL gamebook")
    return {"game_id": GAME, "status": "internal_source_review", "teams": {"home": "PHI", "away": "KC"},
            "final_score": previous_score, "events": events}


if __name__ == "__main__":
    print(json.dumps(extract(Path(sys.argv[1])), indent=2))
