// Rewrites src/lib/ncaab-division-one.ts from ESPN's men's Division I team list (groups=50).
import { readFileSync, writeFileSync } from "node:fs";
const url = "https://site.api.espn.com/apis/site/v2/sports/basketball/mens-college-basketball/teams?groups=50&limit=500";
const res = await fetch(url);
if (!res.ok) throw Error(`ESPN ${res.status}`);
const teams = (await res.json()).sports?.[0]?.leagues?.[0]?.teams ?? [];
const ids = [...new Set(teams.map((t) => Number(t.team?.id)).filter(Number.isInteger))].sort((a, b) => a - b);
if (ids.length < 340 || ids.length > 380) throw Error(`Unexpected Division I count ${ids.length}`);
const file = new URL("../src/lib/ncaab-division-one.ts", import.meta.url);
const src = readFileSync(file, "utf8")
  .replace(/the \d+ men's Division I/, `the ${ids.length} men's Division I`)
  .replace(/groups=50, [^)]*\)/, `groups=50, ${new Date().toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })})`)
  .replace(/"[\d,]+"\.split/, `"${ids.join(",")}".split`);
writeFileSync(file, src);
console.log(`${ids.length} Division I teams`);
