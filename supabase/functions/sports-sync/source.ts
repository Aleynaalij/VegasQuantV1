import { sha256 } from "./normalize.ts";

export async function read(url: string, request = fetch) {
  const res = await request(url, {
    signal: AbortSignal.timeout(15000),
    headers: {
      "User-Agent": "VegasQuant/1.0 (sports research; vegasquant.app)",
      Accept: "application/json",
    },
  });
  if (!res.ok) {
    const path = new URL(url).pathname;
    const endpoint = path.endsWith("/summary") ? "Summary" :
      path.endsWith("/scoreboard") ? "Scoreboard" : "Source";
    throw Error(`${endpoint} HTTP ${res.status}`);
  }
  const body = await res.text();
  const retrievedAt = new Date().toISOString();
  if (body.length > 10000000) throw Error("Source too large");
  const clean = new URL(url);
  clean.searchParams.delete("apiKey");
  return {
    data: JSON.parse(body),
    source: {
      url: clean.toString(),
      sha256: await sha256(body),
      retrieved_at: retrievedAt,
      body,
    },
    remaining: res.headers.has("x-requests-remaining")
      ? Number(res.headers.get("x-requests-remaining"))
      : null,
  };
}
