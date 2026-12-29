import { test } from "node:test";
import assert from "node:assert/strict";
import { triviaRow, triviaSport } from "../src/lib/zone-trivia-import";

const enc = (s: string) => encodeURIComponent(s);

test("keeps only NBA, NFL and MLB questions", () => {
  assert.equal(triviaSport("Which NBA team plays in a fictional arena?"), "nba");
  assert.equal(triviaSport("How many touchdowns did the sample QB throw?"), "nfl");
  assert.equal(triviaSport("Which team won the sample World Series?"), "mlb");
  assert.equal(triviaSport("Which baseball and basketball player…?"), "multi");
  assert.equal(triviaSport("Which country won the sample cricket cup?"), null);
});

test("maps a multiple-choice result to a pending-ready row with credit", () => {
  const r = triviaRow({
    type: "multiple",
    question: enc("Which sample NBA guard led the fictional league in assists?"),
    correct_answer: enc("Avery Fixture"),
    incorrect_answers: ["Blake Sample", "Casey Stub", "Drew Mock"].map(enc),
  });
  assert.ok(r);
  assert.equal(r.sport, "nba");
  assert.equal(r.choices.length, 4);
  assert.equal(r.choices[r.correct_index], "Avery Fixture");
  assert.equal(r.license, "CC BY-SA 4.0");
  assert.equal(r.source_url, "https://opentdb.com/");
  assert.match(r.external_key, /^opentdb:[0-9a-f]{16}$/);
  // Stable: the same question maps the same way every import.
  assert.deepEqual(triviaRow({ type: "multiple", question: enc("Which sample NBA guard led the fictional league in assists?"), correct_answer: enc("Avery Fixture"), incorrect_answers: ["Blake Sample", "Casey Stub", "Drew Mock"].map(enc) }), r);
});

test("true/false keeps the True, False order", () => {
  const r = triviaRow({ type: "boolean", question: enc("The sample Super Bowl was played indoors."), correct_answer: "False", incorrect_answers: ["True"] });
  assert.deepEqual(r && [r.choices, r.correct_index, r.sport], [["True", "False"], 1, "nfl"]);
});

test("skips off-topic, malformed or duplicate-choice results", () => {
  assert.equal(triviaRow({ type: "multiple", question: enc("Which sample cricket side won?"), correct_answer: "A", incorrect_answers: ["B", "C", "D"] }), null);
  assert.equal(triviaRow({ type: "multiple", question: enc("Which NBA sample?"), correct_answer: "A", incorrect_answers: ["a", "C", "D"] }), null);
  assert.equal(triviaRow({ type: "multiple", question: enc("Which NBA sample team?"), correct_answer: "", incorrect_answers: ["B"] }), null);
  assert.equal(triviaRow({ type: "multiple", question: "%E0%A4%A", correct_answer: "A", incorrect_answers: ["B"] }), null);
  assert.equal(triviaRow({}), null);
});
