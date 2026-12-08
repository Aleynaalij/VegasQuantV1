import { execFileSync } from "node:child_process";
import test from "node:test";

test("saved players: own rows, 50 max; ruled-out and line-move alerts to members, once each", () => {
  execFileSync(process.execPath, ["tests/sql/nba-followed-players.mjs"], {
    stdio: "pipe",
  });
});
