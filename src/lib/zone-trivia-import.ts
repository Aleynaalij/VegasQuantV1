/**
 * Open Trivia DB → Zone trivia review queue (Mike, Dec 28). Questions come from the Sports
 * category (CC BY-SA 4.0, credited to opentdb.com), keep only those about the NBA, NFL or MLB,
 * and land as pending for an admin to approve on /admin/trivia. Nothing here publishes.
 */
export type OpenTdbResult = {
  type?: string;
  question?: string;
  correct_answer?: string;
  incorrect_answers?: string[];
};
export type TriviaImportRow = {
  sport: "nba" | "nfl" | "mlb" | "multi";
  prompt: string;
  choices: string[];
  correct_index: number;
  explanation: null;
  source_label: string;
  source_url: string;
  license: string;
  origin: "opentdb";
  external_key: string;
};

const SPORTS: [TriviaImportRow["sport"], RegExp][] = [
  ["nba", /\b(NBA|basketball)\b/i],
  ["nfl", /\b(NFL|Super Bowl|quarterback|touchdowns?|American football)\b/i],
  ["mlb", /\b(MLB|baseball|World Series|home runs?)\b/i],
];

/** The sport a question is about, or null when it is not about the NBA, NFL or MLB. */
export function triviaSport(text: string): TriviaImportRow["sport"] | null {
  const hits = SPORTS.filter(([, re]) => re.test(text)).map(([s]) => s);
  return hits.length === 0 ? null : hits.length === 1 ? hits[0] : "multi";
}

function decode(s: unknown) {
  if (typeof s !== "string") return "";
  try {
    return decodeURIComponent(s).replace(/\s+/g, " ").trim();
  } catch {
    return "";
  }
}

/** Small stable hash, so a question's choice order and key never change between imports. */
export function stableHash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(16).padStart(8, "0");
}

/** Maps one url3986-encoded Open Trivia DB result to a pending queue row, or null to skip it. */
export function triviaRow(r: OpenTdbResult): TriviaImportRow | null {
  const prompt = decode(r.question);
  const correct = decode(r.correct_answer);
  const wrong = Array.isArray(r.incorrect_answers) ? r.incorrect_answers.map(decode) : [];
  if (prompt.length < 8 || prompt.length > 240 || !correct || wrong.some((w) => !w)) return null;
  const sport = triviaSport(prompt);
  if (!sport) return null;
  let choices: string[];
  if (r.type === "boolean") {
    if (!/^(True|False)$/.test(correct)) return null;
    choices = ["True", "False"];
  } else {
    if (wrong.length < 1 || wrong.length > 3) return null;
    const all = [correct, ...wrong];
    if (new Set(all.map((c) => c.toLowerCase())).size !== all.length) return null;
    // Stable shuffle so the answer is not always first.
    choices = all
      .map((c) => ({ c, k: stableHash(prompt + "|" + c) }))
      .sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : 0))
      .map((x) => x.c);
  }
  if (choices.some((c) => c.length > 120)) return null;
  return {
    sport,
    prompt,
    choices,
    correct_index: choices.indexOf(correct),
    explanation: null,
    source_label: "Open Trivia DB",
    source_url: "https://opentdb.com/",
    license: "CC BY-SA 4.0",
    origin: "opentdb",
    external_key: "opentdb:" + stableHash(prompt.toLowerCase()) + stableHash(correct.toLowerCase()),
  };
}
