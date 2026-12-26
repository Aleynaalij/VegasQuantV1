import { test } from "node:test";
import assert from "node:assert/strict";
import { parseCard, methodOf, withProfile } from "../src/lib/ufc-card";

// Synthetic ESPN-shaped fixtures, not captured provider receipts.
const board = (method: string, winners: boolean[] = [false, false], state = "post") => ({
  events: [{ id: "100", name: "UFC test", date: "2026-12-12T20:00:00Z",
    competitions: [{ id: "101", date: "2026-12-12T20:00:00Z",
      competitors: ["One", "Two"].map((displayName, i) => ({ id: String(i+1), winner: winners[i], athlete: { displayName } })),
      status: { type: { state }, result: { name: method }, period: 1, displayClock: "1:10" },
      details: [] }] }],
});
test("explicit no contest and draw survive without inventing a winner", () => {
  for (const [input, label] of [["No Contest", "No contest"], ["Decision - Split Draw", "Draw"]]) {
    const bout = parseCard(board(input))!.bouts[0];
    assert.equal(bout.winner, null);
    assert.equal(bout.result, label);
    assert.equal(methodOf(input), "other");
  }
});
test("unknown, nonterminal and contradictory results do not become definitive outcomes", () => {
  assert.equal(parseCard(board("Withdrawn"))!.bouts[0].result, null);
  assert.equal(parseCard(board("No Contest", [false,false], "in"))!.bouts[0].result, null);
  const conflict = parseCard(board("No Contest", [true,false]))!.bouts[0];
  assert.equal(conflict.result, null);
  assert.equal(conflict.winner, null);
  assert.equal(parseCard(board("Decision", [true,true]))!.bouts[0].winner, null);
});
test("profile distinguishes a provider draw code paired with explicit no-contest method", () => {
  const fighter = parseCard(board("No Contest"))!.bouts[0].fighters[0];
  const profile = withProfile(fighter, { athlete: { id: "1" }, events: ["a","b","c"],
    eventsMap: {
      a: {gameDate:"2026-12-12",gameResult:"D",status:{result:{name:"No Contest"}}},
      b: {gameDate:"2026-11-01",gameResult:"D",status:{result:{name:"Decision - Majority Draw"}}},
      c: {gameDate:"2026-10-01",gameResult:"W",status:{result:{name:"No Contest"}}},
    }});
  assert.deepEqual(profile.history.map(({result,method})=>[result,method]), [["NC","other"],["D","other"]]);
});
test("results catalog displays explicit neutral outcome, not a fictitious defeat", async () => {
  const { ufcResults } = await import("../src/lib/combat-coverage");
  const now = Date.parse("2026-12-13T20:00:00Z");
  for (const label of ["No Contest","Decision - Split Draw"]) {
    const item = ufcResults(board(label), now)[0];
    assert.equal(item?.title, "One vs. Two");
    assert.match(item?.detail ?? "", /No contest|Draw/);
  }
  assert.deepEqual(ufcResults(board("No Contest", [true,false]), now), []);
  assert.deepEqual(ufcResults(board("Withdrawn"), now), []);
  assert.deepEqual(ufcResults(board("No Contest"), now - 2*86400000), []);
});

const ufc335Board = () => {
  const raw = board("");
  const event = raw.events[0], bout = event.competitions[0];
  event.id = "600061401"; bout.id = "401937587";
  bout.competitors[0].id = "4354421"; bout.competitors[0].athlete.displayName = "Chase Hooper";
  // Reduced synthetic fixture matching independently reviewed ESPN receipt identity/status.
  bout.competitors[1].id = "3163772"; bout.competitors[1].athlete.displayName = "Chris Padilla";
  Object.assign(bout.status.type, {name: "STATUS_FINAL", completed: true});
  bout.status.period = 2; bout.status.displayClock = "1:28";
  return raw;
};
test("official UFC 335 no-contest corroboration is bound to exact event, bout, named fighters and date", () => {
  const raw = ufc335Board();
  const parsed = parseCard(raw)!.bouts[0];
  assert.equal(parsed.result, "No contest"); assert.equal(parsed.winner, null);
  assert.match(parsed.resultSource ?? "", /ufc.com/);
  for (const mutate of [(x: typeof raw) => {x.events[0].id = "99";}, (x: typeof raw) => {x.events[0].competitions[0].id = "99";}, (x: typeof raw) => {x.events[0].competitions[0].competitors[1].athlete.displayName = "Other";}, (x: typeof raw) => {x.events[0].competitions[0].competitors[1].id = "999";}, (x: typeof raw) => {x.events[0].competitions[0].competitors[0].id = "999";}, (x: typeof raw) => {x.events[0].competitions[0].status.result.name = "Decision";}, (x: typeof raw) => {x.events[0].competitions[0].competitors[0].winner = true;}]) {
    const copy = structuredClone(raw); mutate(copy); assert.equal(parseCard(copy)!.bouts[0].result, null);
  }
  const explicit = board(""); Object.assign(explicit.events[0].competitions[0].status.type, {name:"STATUS_NO_CONTEST"});
  assert.equal(parseCard(explicit)!.bouts[0].result, "No contest");
});

test("UFC 335 catalog links official corroboration for the exact pairing", async () => {
  const { ufcResults } = await import("../src/lib/combat-coverage");
  assert.match(ufcResults(ufc335Board(), Date.parse("2026-12-13T20:00Z"))[0].url, /ufc.com/);
});
