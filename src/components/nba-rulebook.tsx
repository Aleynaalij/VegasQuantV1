"use client";
import { useEffect, useRef } from "react";
import { bibleRules, ruleGroups } from "@/lib/nba-rules";

/**
 * The NBA rulebook, folded into the NBA desk's Trends tab (Mike, Dec 25: one page per sport;
 * it was its own page at /nba/rules). Closed by default so the trends lead.
 */
export default function NbaRulebook() {
  const box = useRef<HTMLDetailsElement>(null);
  // A rule chip (?tab=trends#VQ-NBA-04) or an old /nba/rules link opens the book at that rule.
  useEffect(() => {
    const reveal = () => {
      const id = decodeURIComponent(location.hash.slice(1));
      const el = id ? document.getElementById(id) : null;
      if (!el || !box.current?.contains(el)) return;
      box.current.open = true;
      window.setTimeout(() => el.scrollIntoView({ block: "start" }), 80);
    };
    reveal();
    window.addEventListener("hashchange", reveal);
    return () => window.removeEventListener("hashchange", reveal);
  }, []);
  return (
    <details className="nba-rulebook" id="nba-rulebook" ref={box}>
      <summary>
        <b>The NBA rulebook</b>
        <span>
          Forty rules behind every NBA play and pass. Each play cites the rule IDs behind it.
        </span>
      </summary>
      <nav className="rule-jump" aria-label="Rule groups">
        {ruleGroups.map((g) => (
          <a key={g.id} href={`#group-${g.id}`}>
            <b>{g.id}</b> {g.title}
          </a>
        ))}
      </nav>
      {ruleGroups.map((g) => (
        <section
          key={g.id}
          id={`group-${g.id}`}
          className="panel rule-group"
          aria-labelledby={`group-${g.id}-title`}
        >
          <div className="panel-head">
            <h3 id={`group-${g.id}-title`}>
              {g.id}. {g.title}
            </h3>
          </div>
          <ol className="rule-list">
            {bibleRules
              .filter((rule) => rule.group === g.id)
              .map((rule) => (
                <li key={rule.id} id={rule.id}>
                  <span className="rule-id">{rule.id}</span>
                  <div>
                    <strong>{rule.title}</strong>
                    <p>{rule.text}</p>
                  </div>
                </li>
              ))}
          </ol>
        </section>
      ))}
      <p className="rule-source">
        Source: The NBA Betting Bible — 2026-27 Edition, Part II. Rules are summarized. Nothing
        here is legal, tax or financial advice.
      </p>
    </details>
  );
}
