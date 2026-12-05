// Builds src/lib/game-sim/replay-fixture.json (NFL-REPLAY-01): fictional teams, made-up plays.
// Not a real game and not a simulation: a scripted fixture to build and test the replay screen.
// Usage: node scripts/game-sim/build-replay-fixture.mjs src/lib/game-sim/replay-fixture.json
import { writeFileSync } from "node:fs";
const out = process.argv[2];
// Stretches each quarter's scripted plays to fill 15:00.
const SCALE = [1.76, 0.97, 1.49, 0.97];
const T = { home: { id: "fxf", abbr: "FXF", name: "Fixture Foxes" }, away: { id: "fxo", abbr: "FXO", name: "Fixture Owls" } };
const ROLE = { K: "kicker", P: "kicker", RB: "rusher", QB: "passer", WR: "target", TE: "target", KR: "returner" };
const P = (side, pos, role = ROLE[pos]) => ({ role, player_id: `fixture-${T[side].id}-${pos.toLowerCase()}`, name: `Fixture ${pos} ${side === "home" ? "Fox" : "Owl"}`, team: side });
const other = (s) => (s === "home" ? "away" : "home");
const ev = [];
let period = 1, clock = 900, score = { home: 0, away: 0 }, pos = "home", x = 35, down = null, dist = null;
const dir = () => (pos === "home" ? 1 : -1);
const yl = () => (pos === "home" ? 100 - x : x);
function push(o) {
  const before = { ...score };
  const after = o.score ?? before;
  const cb = clock, ca = Math.max(0, clock - Math.round((o.sec ?? 0) * (o.type === "kneel" ? 1 : SCALE[period - 1])));
  ev.push({
    sequence: ev.length, period, clock_before_s: cb, clock_after_s: ca, possession: o.pos ?? pos,
    down: o.down ?? null, distance: o.dist ?? null, yardline_100: o.yl ?? null,
    ball_start_x: o.sx ?? null, ball_end_x: o.ex ?? null, play_type: o.type, yards: o.yards ?? 0,
    first_down: !!o.fd, touchdown: !!o.td, turnover: !!o.to, safety: false, made: o.made ?? null,
    penalty_on: o.pen ?? null, participants: o.who ?? [], score_before: before, score_after: { ...after },
  });
  score = { ...after }; clock = ca;
}
function kickoff(kicker, landX) {
  const prev = ev[ev.length - 1];
  if (prev && prev.play_type !== "end_period") kicker = prev.possession;
  const scored = prev && prev.possession === kicker && (prev.play_type === "extra_point" || (prev.play_type === "field_goal" && prev.made));
  if (prev && !scored && !(prev.play_type === "end_period" && prev.period === 2)) throw new Error(`kickoff by ${kicker} at event ${ev.length} without a score`);
  // kicker kicks from its own 35; receiver starts at its own 25 (touchback) unless landX given.
  const kx = kicker === "home" ? 35 : 65;
  const rx = landX ?? (kicker === "home" ? 75 : 25);
  push({ type: "kickoff", pos: kicker, sx: kx, ex: rx, sec: 5, who: [P(kicker, "K"), P(other(kicker), "WR", "returner")] });
  pos = other(kicker); x = rx; down = 1; dist = 10;
}
function play(type, yards, sec) {
  const s = { down, dist, yl: yl(), sx: x };
  const off = pos;
  let g = yards, td = false;
  if (s.yl - g <= 0) { g = s.yl; td = true; }
  const fd = !td && g >= dist;
  const ex = x + dir() * g;
  const who = type === "run" ? [P(off, "RB")] : type === "sack" ? [P(off, "QB")] : [P(off, "QB"), P(off, type === "pass_complete" ? (g > 15 ? "WR" : "TE") : "WR")];
  const sc = td ? { ...score, [off]: score[off] + 6 } : score;
  push({ type, yards: type === "pass_incomplete" ? 0 : g, sec, ...s, ex: type === "pass_incomplete" ? x : ex, fd, td, who, score: sc });
  if (type !== "pass_incomplete") x = ex;
  if (td) return "td";
  if (fd) { down = 1; dist = Math.min(10, yl()); } else { dist -= type === "pass_incomplete" ? 0 : g; down += 1; }
  return null;
}
function xp() {
  push({ type: "extra_point", made: true, sec: 0, pos, sx: pos === "home" ? 85 : 15, ex: pos === "home" ? 100 : 0, who: [P(pos, "K")], score: { ...score, [pos]: score[pos] + 1 } });
}
function fg(made, sec = 5) {
  const s = { down, dist, yl: yl(), sx: x };
  push({ type: "field_goal", made, sec, ...s, ex: pos === "home" ? 100 : 0, who: [P(pos, "K")], score: made ? { ...score, [pos]: score[pos] + 3 } : score });
}
function punt(net, sec = 8) {
  const s = { down, dist, yl: yl(), sx: x };
  const ex = x + dir() * net;
  push({ type: "punt", sec, ...s, ex, who: [P(pos, "P"), P(other(pos), "WR", "returner")] });
  pos = other(pos); x = ex; down = 1; dist = 10;
}
function interception(sec = 6) {
  const s = { down, dist, yl: yl(), sx: x };
  const ex = x + dir() * 12;
  push({ type: "interception", sec, ...s, ex, to: true, who: [P(pos, "QB"), P(pos, "WR")] });
  pos = other(pos); x = ex; down = 1; dist = 10;
}
function endPeriod() { if (clock > 0) { ev[ev.length - 1].clock_after_s = 0; clock = 0; } push({ type: "end_period", sec: 0, pos }); clock = 900; period += 1; }
function tdDrive(list) { if (drive(list) !== "td") { play("pass_complete", yl(), 6); xp(); } }
function drive(list) { for (const [t, y, s] of list) { if (play(t, y, s) === "td") { xp(); return "td"; } } return null; }

// Q1
kickoff("away");                                   // FXF receive at own 25
drive([["run", 4, 38], ["pass_complete", 9, 34], ["run", 3, 36], ["pass_incomplete", 0, 6], ["pass_complete", 12, 33]]);
drive([["run", 2, 35], ["sack", -7, 38]]);
play("pass_incomplete", 0, 6); punt(44);            // 4th down punt
drive([["run", 5, 37], ["pass_complete", 14, 32], ["run", 6, 36], ["run", 5, 35], ["pass_complete", 22, 30], ["run", 3, 34]]);
drive([["pass_complete", 9, 30], ["run", 4, 36]]);
endPeriod();
// Q2
tdDrive([["run", 2, 30], ["pass_complete", 11, 28]]);
kickoff("away");
drive([["pass_complete", 16, 31], ["run", 7, 36], ["run", 4, 35], ["pass_complete", 21, 29], ["pass_incomplete", 0, 5], ["run", 6, 34], ["pass_complete", 9, 28]]);
fg(true);
kickoff("home");
drive([["run", 3, 34], ["pass_complete", 8, 31], ["pass_complete", 15, 27], ["run", 1, 33]]);
interception();
tdDrive([["run", 6, 30], ["pass_complete", 18, 25], ["pass_complete", 13, 22]]);
kickoff("away");
drive([["pass_complete", 12, 20], ["pass_complete", 17, 16], ["pass_incomplete", 0, 4]]);
fg(true, 4);
kickoff("home");
push({ type: "kneel", sec: clock, pos, down: 1, dist: 10, yl: yl(), sx: x, ex: x - dir() * 1, yards: -1, who: [P(pos, "QB")] });
endPeriod();
// Q3
kickoff("home");
tdDrive([["run", 5, 38], ["run", 4, 36], ["pass_complete", 10, 32], ["pass_incomplete", 0, 6], ["pass_complete", 24, 30], ["run", 8, 35], ["run", 3, 34], ["pass_complete", 21, 28]]);
kickoff("away");
drive([["run", 1, 36], ["pass_incomplete", 0, 5], ["pass_complete", 6, 30]]);
punt(46);
drive([["run", 9, 36], ["run", 2, 35], ["pass_complete", 13, 31], ["sack", -6, 38], ["pass_complete", 11, 30], ["pass_complete", 7, 29]]);
fg(true);
kickoff("home");
drive([["run", 4, 34], ["pass_complete", 7, 30]]);
endPeriod();
// Q4
tdDrive([["run", 3, 33], ["pass_complete", 19, 28], ["run", 5, 35], ["pass_complete", 28, 27], ["run", 2, 34], ["pass_complete", 9, 25]]);
kickoff("home");
drive([["pass_complete", 8, 30], ["run", 1, 34], ["pass_incomplete", 0, 6]]);
punt(41);
tdDrive([["run", 6, 38], ["run", 5, 37], ["pass_complete", 12, 32], ["run", 4, 39], ["run", 3, 38], ["pass_incomplete", 0, 6], ["pass_complete", 9, 33], ["run", 2, 39], ["run", 8, 40]]);
kickoff("away");
drive([["pass_complete", 14, 15], ["pass_incomplete", 0, 5], ["pass_complete", 11, 14], ["pass_complete", 9, 12], ["pass_incomplete", 0, 5]]);
drive([["pass_complete", 6, 12], ["pass_incomplete", 0, 5]]);
interception(6);
while (clock > 126) play("run", 5, 40);
while (clock > 0) push({ type: "kneel", sec: Math.min(clock, 42), pos, down, dist, yl: yl(), sx: x, ex: x - dir(), yards: -1, who: [P(pos, "QB")] }), (x -= dir(), down = Math.min(4, down + 1), dist += 1);
push({ type: "end_period", sec: 0, pos });

const file = {
  schema_version: "vq-nfl-replay/0.1",
  kind: "fixture",
  game: { game_id: "fixture-fxo-at-fxf", kickoff: "2026-01-01T18:00:00Z", teams: T, final: score },
  source: null,
  events: ev,
};
writeFileSync(out, JSON.stringify(file, null, 1) + "\n");
console.log(ev.length, "plays", JSON.stringify(score), "clock per period:", [1,2,3,4].map(p => ev.filter(e => e.period === p).reduce((a, e) => a + e.clock_before_s - e.clock_after_s, 0)));
