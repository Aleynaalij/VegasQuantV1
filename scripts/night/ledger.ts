import { DatabaseSync } from "node:sqlite";
import {
  digest,
  investigate,
  verify,
  type Rule,
  type Frame,
  type Packet,
} from "./observe";
import { corpus } from "./cases";

type Cases = ReturnType<typeof corpus>;
export function score(rule: Rule, cases: Cases) {
  let misses = 0,
    falseAlarms = 0,
    total = 0,
    hits = 0;
  for (const c of cases) {
    const detection = c.samples.find((f) => {
      const p = investigate(f, rule);
      return p.status === "missing" && verify(f, p, rule) === "verified";
    });
    if (c.missed && !detection) misses++;
    if (!c.missed && detection) falseAlarms++;
    if (c.missed && detection) {
      hits++;
      total +=
        (Date.parse(detection.now) -
          Date.parse(detection.slate + "T15:35:00Z")) /
        60000;
    }
  }
  return { misses, falseAlarms, minutes: hits ? total / hits : null };
}
export function compare(from: Rule, to: Rule, cases: Cases) {
  const before = score(from, cases),
    after = score(to, cases);
  const enough =
    cases.filter((c) => c.missed).length >= 2 &&
    cases.filter((c) => !c.missed).length >= 2;
  const reason =
    !enough || after.minutes === null || before.minutes === null
      ? "Insufficient evidence"
      : after.misses > before.misses ||
          after.falseAlarms > before.falseAlarms ||
          after.minutes > before.minutes
        ? "Regression"
        : after.minutes === before.minutes &&
            after.misses === before.misses &&
            after.falseAlarms === before.falseAlarms
          ? "No improvement"
          : "Improve";
  return { before, after, reason, cohort: digest(cases) };
}
type Finding = { packet: Packet; review: ReturnType<typeof verify> };
type Proposal = {
  from: Rule;
  to: Rule;
  revision: number;
  evidence: string;
  incident: string;
  history: ReturnType<typeof compare>;
  holdout: ReturnType<typeof compare>;
};
type State = {
  rule: Rule;
  revision: number;
  findings: Finding[];
  proposal?: Proposal;
  approval?: { hash: string; until: number };
  phase: string;
  blocked: Rule[];
  runs: number;
  brief: string;
  fresh: boolean;
};
const initial = (): State => ({
  rule: "confirm",
  revision: 0,
  findings: [],
  phase: "Observe",
  blocked: [],
  runs: 0,
  brief: "",
  fresh: false,
});
const ttl = 15 * 60000;
export class Ledger {
  db: DatabaseSync;
  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec(`PRAGMA busy_timeout=5000;
 CREATE TABLE IF NOT EXISTS current(id INTEGER PRIMARY KEY CHECK(id=1), body TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS events(version INTEGER PRIMARY KEY, at INTEGER, action TEXT, detail TEXT);
 CREATE TABLE IF NOT EXISTS incidents(id TEXT PRIMARY KEY, body TEXT);
 CREATE TABLE IF NOT EXISTS outbox(id TEXT PRIMARY KEY, brief TEXT);`);
  }
  close() {
    this.db.close();
  }
  private record(at: number, action: string, detail: unknown) {
    this.db
      .prepare("INSERT INTO events(at,action,detail) VALUES(?,?,?)")
      .run(at, action, JSON.stringify(detail));
  }
  private transaction(now: number, work: (s: State) => void) {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const row = this.db.prepare("SELECT body FROM current").get() as
        | { body: string }
        | undefined;
      const s: State = row ? JSON.parse(String(row.body)) : initial();
      if (s.approval && s.phase === "Approved" && now >= s.approval.until) {
        this.record(now, "expired", s.approval);
        delete s.approval;
        s.phase = "Expired";
      }
      work(s);
      this.db
        .prepare("INSERT OR REPLACE INTO current VALUES(1,?)")
        .run(JSON.stringify(s));
      const history = this.db
        .prepare("SELECT * FROM events ORDER BY version DESC LIMIT 40")
        .all() as {
        version: number;
        at: number;
        action: string;
        detail: string;
      }[];
      this.db.exec("COMMIT");
      return { ...s, hash: s.proposal ? digest(s.proposal) : "", history };
    } catch (e) {
      this.db.exec("ROLLBACK");
      throw e;
    }
  }
  view(now = Date.now()) {
    return this.transaction(now, () => {});
  }
  run(load: (rule: Rule) => Frame[], now = Date.now()) {
    return this.transaction(now, (s) => {
      let frames: Frame[];
      try {
        frames = load(s.rule);
        if (
          !frames.length ||
          new Set(frames.map((f) => f.slate)).size !== frames.length
        )
          throw Error();
      } catch {
        if (s.fresh || !s.brief)
          this.record(now, "refresh failed", { previous: s.brief });
        s.fresh = false;
        s.brief = "Refresh failed. Prior findings are stale. No action.";
        if (s.phase !== "Applied") {
          delete s.approval;
          delete s.proposal;
          s.phase = "Observe";
        }
        return;
      }
      s.fresh = true;
      const findings = frames.map((f): Finding => {
        const original = structuredClone(f);
        const packet = investigate(structuredClone(f), s.rule);
        const review = verify(original, packet, s.rule);
        return { packet, review };
      });
      for (const finding of findings) {
        const { packet: p } = finding;
        if (
          ["held", "on time", "pending"].includes(p.status) &&
          finding.review === "verified"
        ) {
          this.db.prepare("DELETE FROM incidents WHERE id=?").run(p.id);
          continue;
        }
        const body = JSON.stringify(finding);
        const prior = this.db
          .prepare("SELECT body FROM incidents WHERE id=?")
          .get(p.id) as { body: string } | undefined;
        if (prior?.body !== body) {
          this.db
            .prepare("INSERT OR REPLACE INTO incidents VALUES(?,?)")
            .run(p.id, body);
          if (
            !prior ||
            JSON.parse(prior.body).packet.status !== p.status ||
            JSON.parse(prior.body).review !== finding.review
          )
            this.record(now, "finding", finding);
        }
      }
      s.findings = findings;
      s.brief = findings
        .map(
          ({ packet: p, review }) =>
            p.id.slice(-5) +
            " " +
            (review === "verified" ? p.status : "unknown"),
        )
        .join(" · ");
      // One local delivery per distinct set of dispositions, independent of poll timestamps.
      const key = digest(
        findings
          .map(({ packet: p, review }) => [p.id, p.status, review])
          .sort(),
      );
      if (
        this.db
          .prepare("INSERT OR IGNORE INTO outbox VALUES(?,?)")
          .run(key, s.brief).changes
      )
        this.record(now, "digest", s.brief);
      if (s.phase === "Applied") {
        s.runs++;
        this.record(now, "outcome", {
          rule: s.rule,
          run: s.runs,
          brief: s.brief,
          hash: digest(s.proposal),
        });
        return;
      }
      const anchor = findings.find(
        ({ packet: p, review }) =>
          review === "verified" &&
          p.status === "missing" &&
          p.receipt?.journal?.status === "FAILED",
      )?.packet;
      if (s.proposal && anchor?.sourceHash !== s.proposal.evidence) {
        this.record(now, "superseded", s.proposal);
        delete s.proposal;
        delete s.approval;
        s.phase = "Observe";
      }
      if (!anchor || s.proposal || s.rule !== "confirm") return;
      for (const to of ["all-fast", "failure-fast"] as const) {
        if (s.blocked.includes(to)) continue;
        const proposal: Proposal = {
          from: s.rule,
          to,
          revision: ++s.revision,
          evidence: anchor.sourceHash,
          incident: anchor.id,
          history: compare(s.rule, to, corpus("09")),
          holdout: compare(s.rule, to, corpus("10")),
        };
        if (
          [proposal.history, proposal.holdout].some(
            (x) => x.reason !== "Improve",
          )
        ) {
          this.record(now, "no change", proposal);
          s.blocked.push(to);
          continue;
        }
        s.proposal = proposal;
        s.phase = "Review";
        this.record(now, "proposed", proposal);
        break;
      }
    });
  }
  decide(action: string, hash: string, now = Date.now()) {
    let ok = false;
    const result = this.transaction(now, (s) => {
      const p = s.proposal;
      if (!p || digest(p) !== hash) return;
      if (action === "rollback" && s.phase === "Applied") {
        s.rule = p.from;
        s.phase = "Rolled back";
        s.blocked.push(p.to);
        delete s.approval;
      } else if (!s.fresh || s.rule !== p.from) return;
      else if (action === "approve" && s.phase === "Review") {
        s.approval = { hash, until: now + ttl };
        s.phase = "Approved";
      } else if (
        action === "apply" &&
        s.phase === "Approved" &&
        s.approval?.hash === hash &&
        now < s.approval.until
      ) {
        s.rule = p.to;
        s.phase = "Applied";
        s.runs = 0;
      } else if (
        action === "reject" &&
        ["Review", "Approved"].includes(s.phase)
      ) {
        s.blocked.push(p.to);
        s.phase = "Rejected";
        delete s.approval;
      } else if (action === "expire" && s.phase === "Approved") {
        s.phase = "Expired";
        delete s.approval;
      } else if (action === "resubmit" && s.phase === "Expired") {
        p.revision = ++s.revision;
        s.phase = "Review";
      } else return;
      ok = true;
      this.record(now, action, {
        actor: "synthetic owner",
        hash,
        revision: p.revision,
        rule: s.rule,
        approval: s.approval,
        newHash: digest(p),
      });
    });
    if (!ok) throw Error("Stale or unauthorized transition");
    return result;
  }
}
