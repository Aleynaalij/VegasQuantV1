"""Offline regression: 32-team rank denominator, missing data, duplicate identity, no lookahead."""
import importlib.util
import unittest
from datetime import datetime, timezone
from pathlib import Path

spec = importlib.util.spec_from_file_location("evidence", Path(__file__).resolve().parents[1] / "scripts/proposals/nfl-today-evidence.py")
e = importlib.util.module_from_spec(spec)
spec.loader.exec_module(e)

class EvidenceTests(unittest.TestCase):
    def setUp(self):
        self.schedule, self.rows = [], []
        teams = sorted(e.TEAMS)
        for w in range(1, 5):
            rotated = teams[:1]+teams[w:]+teams[1:w]
            for i in range(16):
                a,b = rotated[i],rotated[31-i]
                g = {"id":f"{w}-{i}","season":2026,"week":w,"home_abbreviation":a,"away_abbreviation":b,"kickoff":f"2026-09-{w*3:02}T18:00:00Z","kickoff_tbd":False}
                self.schedule.append(g)
                for j,(t,o) in enumerate(((a,b),(b,a))):
                    self.rows.append({"game_id":e.game_key(g),"season":"2026","week":str(w),"season_type":"REG","team":t,"opponent_team":o,"player_id":f"00-{(w*100+i*2+j):07}","position_group":"RB","rushing_yards":str(teams.index(o)*10),"carries":"10"})
        self.cutoff = datetime(2026,10,1,tzinfo=timezone.utc)

    def rank(self, rows=None, week=4):
        g,i = e.build_inventory(self.schedule,self.rows if rows is None else rows,self.cutoff,2026)
        return e.rankings(g,i,week,"RB","rushing_yards")

    def test_rank_all_32_no_lookahead(self):
        r = self.rank()
        self.assertEqual(len(r),32)
        self.assertEqual(r[sorted(e.TEAMS)[0]]["rank"],1)
        self.assertEqual(r[sorted(e.TEAMS)[-1]]["rank"],32)
        self.assertTrue(all(x["games"]==3 for x in r.values()))
        for row in self.rows:
            if row["week"]=="4": row["rushing_yards"]="9999"
        self.assertEqual(r,self.rank())

    def test_missing_duplicate_wrong_team_and_blank_fail_closed(self):
        self.assertEqual(self.rank(self.rows[1:]),{})
        self.assertEqual(self.rank(self.rows+[self.rows[0]]),{})
        wrong = [dict(r) for r in self.rows]
        wrong[0]["opponent_team"]="BAD"
        self.assertEqual(self.rank(wrong),{})
        blank = [dict(r) for r in self.rows]
        blank[0]["rushing_yards"]=""
        self.assertEqual(self.rank(blank),{})

    def test_no_designation_not_active_and_absence_unknown(self):
        report = '<title>Injury Report: Statuses for Giants vs. Lions</title><table><tr>'+"".join(f"<th>{s}</th>" for s in ["Player","Injury","Game Status","Thu","Fri*","Sat"])+'</tr><tr>'+"".join(f"<td>{s}</td>" for s in ["RB Fixture Player","Illness","-","FP","FP","FP"])+'</tr></table>'
        leg = dict(home_abbreviation="DET",away_abbreviation="NYG",season=2026,week=16)
        roster = dict(team="NYG",position="RB",full_name="Fixture Player")
        self.assertEqual(e.availability(report,leg,roster,self.cutoff,self.cutoff)[0],"NO_DESIGNATION")
        self.assertEqual(e.availability(report,leg,{**roster,"full_name":"Missing"},self.cutoff,self.cutoff)[0],"UNKNOWN")
        self.assertEqual(e.availability(report,{**leg,"week":17},roster,self.cutoff,self.cutoff)[0],"UNKNOWN")
        self.assertEqual(e.availability(report,leg,roster,self.cutoff-e.timedelta(hours=49),self.cutoff)[0],"UNKNOWN")
        self.assertEqual(e.availability(report.replace("<td>-</td>","<td>Out</td>"),leg,roster,self.cutoff,self.cutoff)[0],"OUT")

if __name__ == "__main__":
    unittest.main()
