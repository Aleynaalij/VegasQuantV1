import test from "node:test";
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { nflverseLines, type SeasonFile } from "../src/lib/game-sim/replay-sources";

// Synthetic rows only. The NFL Replays list failed on the server while the whole season was unzipped
// into one string (audit, Dec 12); the lines are now read off the stream.
const file = (text: string, chunks = 1): SeasonFile => {
  const bytes = gzipSync(text, { chunkSize: Math.max(64, Math.ceil(text.length / chunks)) });
  return { bytes, hash: "x", retrieved_at: "2030-01-01T00:00:00Z", at: 0, url: "u" };
};

test("nflverse lines: keeps the header and only the lines asked for, across chunk edges", async () => {
  const rows = ["game_id,desc"];
  for (let i = 0; i < 5000; i++) rows.push(`2030_01_AAA_BBB,play ${i}`);
  rows.push("2030_01_AAA_BBB,END GAME");
  rows.push("2030_01_CCC_DDD,kickoff");
  rows.push("2030_01_CCC_DDD,END GAME");
  const out = await nflverseLines(file(rows.join("\n")), (l) => l.includes("END GAME"));
  assert.equal(out, ["game_id,desc", "2030_01_AAA_BBB,END GAME", "2030_01_CCC_DDD,END GAME"].join("\n"));
});

test("nflverse lines: a last line without a newline is still read; a broken file rejects", async () => {
  const out = await nflverseLines(file("h\na,END GAME"), (l) => l.includes("END GAME"));
  assert.equal(out, "h\na,END GAME");
  const bad: SeasonFile = { ...file("h"), bytes: Buffer.from("not gzip") };
  await assert.rejects(nflverseLines(bad, () => true));
});
