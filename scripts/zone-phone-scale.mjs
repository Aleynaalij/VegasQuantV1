// Regenerates the generated part of src/components/zone2/zone-phone-scale.css (see its header).
// Run a dev server with VQ_BURGUNDY_PREVIEW=1 VQ_DESIGN_FIXTURES=1, then:
//   PLAYWRIGHT_MODULE=<path to playwright/index.mjs> node scripts/zone-phone-scale.mjs
const { chromium, devices } = await import(
  process.env.PLAYWRIGHT_MODULE || "playwright"
);
import { readFileSync, writeFileSync } from "node:fs";
const S = 369 / 305;
const BASE = process.env.UI_SMOKE_URL || "http://127.0.0.1:3102";
const PW = process.env.PLAYWRIGHT_MODULE;
const b = await chromium.launch();
const ctx = await b.newContext({ ...devices["iPhone 15"] });
await ctx.route(/^https?:\/\/(?!127\.0\.0\.1)/, (r) => r.abort());
const p = await ctx.newPage();
await p.goto(BASE + "/design-preview/zone-live", {
  waitUntil: "domcontentloaded",
  timeout: 180000,
});
await p.waitForTimeout(8000);
const out = await p.evaluate((S) => {
  const TOK =
    /zd-card|zd-tot|zd-trivia|zd-choices|zd-prompt|zq-votes|zq-vs|zd-bar|zd-line-of-day|zd-bet|zq-lotd|zq-badges|zd-verified|zone-composer|zone-post-button|zq-card-head|zd-reveal|zd-verdict|zd-foot|zd-meta|zd-head|zd-eyebrow|zd-daily|zd-initials|zd-note|zd-credit|zd-chip|zd-price|zd-gold-link|zd-burst|zd-error|zd-tot|zq-lotd|zd-pass|zq-gambly|zd-caveat|zd-why|zone-icon-button|zd-cards-trigger|zd-tot-title|zd-tot-name|zd-tot-row|zd-tot-option|zd-tot-pct|zd-tot-face|zd-choices|zq-tip|zd-gambly|zd-research-spotlight|zq-tab-sub|ticket-destinations/;
  // A rule is scaled only where its selector (with its nesting parents) names one of the three
  // cards, the Line of the Day or the composer inside the redesigned Zone (.zone2-experience),
  // never feed posts, tabs, publication cards or the older feed layout.
  const SCOPE = /\.(zd-|zq-|zone-composer|zone-post-button|zone-icon-button)/;
  const scale = (txt) =>
    txt
      .replace(/(-?\d*\.?\d+)px/g, (m, n) => {
        const v = parseFloat(n);
        if (Math.abs(v) <= 1.5) return m;
        return +(v * S).toFixed(2) + "px";
      })
      .replace(
        /(\d*\.?\d+)rem/g,
        (m, n) => +(parseFloat(n) * S).toFixed(3) + "rem",
      );
  const splitTop = (sel) => {
    const parts = [];
    let d = 0,
      cur = "";
    for (const ch of sel) {
      if (ch === "(" || ch === "[") d++;
      if (ch === ")" || ch === "]") d--;
      if (ch === "," && d === 0) {
        parts.push(cur);
        cur = "";
      } else cur += ch;
    }
    parts.push(cur);
    return parts.map((s) => s.trim());
  };
  const bump = (sel) =>
    splitTop(sel)
      .map((s) =>
        s.startsWith("html") ? "html:root" + s.slice(4) : ":root " + s,
      )
      .join(", ");
  const decls = (rule) => {
    let t = rule.style.cssText; // keep iOS 16px input text
    if (/textarea|input/.test(rule.selectorText || ""))
      t = t.replace(/font-size:\s*1[5-9](\.\d+)?px/g, "font-size: KEEP");
    t = scale(t).replace(/font-size: KEEP/g, "font-size: 16px");
    return t;
  };
  const ser = (rule, top, ind, matched = false, chain = "") => {
    if (rule instanceof CSSMediaRule) {
      if (/min-width:\s*1100px/.test(rule.conditionText)) return "";
      const inner = [...rule.cssRules]
        .map((r) => ser(r, top, ind + "  ", matched, chain))
        .filter(Boolean)
        .join("\n");
      return inner
        ? `${ind}@media ${rule.conditionText} {\n${inner}\n${ind}}`
        : "";
    }
    if (rule instanceof CSSSupportsRule) {
      const inner = [...rule.cssRules]
        .map((r) => ser(r, top, ind + "  ", matched, chain))
        .filter(Boolean)
        .join("\n");
      return inner
        ? `${ind}@supports ${rule.conditionText} {\n${inner}\n${ind}}`
        : "";
    }
    if (
      typeof CSSNestedDeclarations !== "undefined" &&
      rule instanceof CSSNestedDeclarations
    ) {
      if (!matched) return "";
      const t = scale(rule.style.cssText);
      return /\d(px|rem)/.test(t) ? `${ind}${t}` : "";
    }
    if (!(rule instanceof CSSStyleRule)) return "";
    if (top && /^(:root|html:root)/.test(rule.selectorText)) return ""; // this file's own rules
    const parts = matched
      ? splitTop(rule.selectorText)
      : splitTop(rule.selectorText).filter(
          (x) =>
            SCOPE.test(chain + " " + x) &&
            /zone2-experience/.test(chain + " " + x),
        );
    const own = matched || (parts.length > 0 && TOK.test(parts.join(",")));
    const selText = parts.length ? parts.join(", ") : rule.selectorText;
    const kids = [...(rule.cssRules || [])]
      .map((r) =>
        ser(
          r,
          false,
          ind + "  ",
          own,
          chain + " " + (parts.length ? selText : rule.selectorText),
        ),
      )
      .filter(Boolean)
      .join("\n");
    const d = own ? decls(rule) : "";
    const hasD = /\d(px|rem)/.test(d);
    if (!hasD && !kids) return "";
    const sel = top ? bump(selText) : selText;
    return `${ind}${sel} { ${hasD ? d : ""}${kids ? "\n" + kids + "\n" + ind : " "}}`;
  };
  const res = [];
  const files = {};
  for (const sh of document.styleSheets) {
    let rules;
    try {
      rules = sh.cssRules;
    } catch {
      continue;
    }
    for (const r of rules) {
      const s = ser(r, true, "  ");
      if (s) {
        res.push(s);
        const src = (
          sh.href ||
          sh.ownerNode?.getAttribute?.("data-n-href") ||
          "inline"
        ).slice(-60);
        files[src] = (files[src] || 0) + 1;
      }
    }
  }
  return { css: res.join("\n"), files };
}, S);
console.log(out.files);
const FILE = "src/components/zone2/zone-phone-scale.css";
const cur = readFileSync(FILE, "utf8");
const a = cur.indexOf("/* @generated-start */"),
  z = cur.indexOf("/* @generated-end */");
if (a < 0 || z < 0) throw new Error("markers missing in " + FILE);
writeFileSync(
  FILE,
  cur.slice(0, a) + "/* @generated-start */\n" + out.css + "\n" + cur.slice(z),
);
console.log("wrote", FILE, out.css.split("\n").length, "lines");
await b.close();
