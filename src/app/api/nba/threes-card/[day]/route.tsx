import { readFile } from "node:fs/promises";
import path from "node:path";
import { ImageResponse } from "next/og";
import { createClient } from "@supabase/supabase-js";
import { publishableKey, supabaseUrl } from "@/lib/supabase";
import {
  cardDate,
  isCardDay,
  one,
  pct,
  type ThreesCard,
  type ThreesLine,
} from "@/lib/nba-threes-card";

// The daily "3-point volume" card attached to the Zone post: public box-score research, no picks.
export const runtime = "nodejs";

const GOLD = "#f1cd7b";
const PALE = "#f8e4b3";
const MINT = "#61c9ab";
const INK = "#150f18";
const MUTED = "#c3b8ba";
const font = (file: string) =>
  readFile(path.join(process.cwd(), "src/assets/fonts", file));

// Inline marks keep the PNG independent of emoji CDNs and platform fonts.
function LeaderMark({ attempts }: { attempts: boolean }) {
  return attempts ? (
    <svg width="28" height="30" viewBox="0 0 28 30">
      <path
        fill="#ff824e"
        d="M14 1C17 8 7 10 10 16C6 14 6 11 6 10C-3 22 6 29 14 29C23 29 30 19 21 10C22 14 20 15 19 16C21 10 19 6 14 1Z"
      />
      <path
        fill="#ffe19a"
        d="M14 14C14 19 8 20 9 24C10 30 19 30 20 24C21 20 18 18 18 18L17 21Z"
      />
    </svg>
  ) : (
    <svg
      width="30"
      height="30"
      viewBox="0 0 30 30"
      fill="none"
      stroke="#acd3cc"
      strokeWidth="1.6"
    >
      <path d="M3 6L8 26H22L27 6M4 7L21 26M14 7L25 19M26 7L9 26M16 7L5 19M6 18L14 26M24 18L16 26" />
      <ellipse
        cx="15"
        cy="5"
        rx="13"
        ry="2.5"
        fill="#182c29"
        stroke={MINT}
        strokeWidth="2.5"
      />
    </svg>
  );
}

function Column({ lines, by }: { lines: ThreesLine[]; by: "tpa" | "tpm" }) {
  const attempts = by === "tpa";
  const accent = attempts ? GOLD : MINT;
  const start = attempts ? "#a47838" : "#235f51";
  const top = Math.max(...lines.map((l) => l[by]), 0);
  return (
    <div style={{ display: "flex", flexDirection: "column", width: 440 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          color: accent,
          fontWeight: 700,
          fontSize: 26,
          letterSpacing: 1,
          marginBottom: 14,
        }}
      >
        <LeaderMark attempts={attempts} />
        <span style={{ marginLeft: 8 }}>
          {attempts ? "MOST ATTEMPTED / GAME" : "MOST MADE / GAME"}
        </span>
      </div>
      {lines.map((l, i) => (
        <div
          key={l.team + l.player}
          style={{
            display: "flex",
            flexDirection: "column",
            height: 99,
            justifyContent: "center",
          }}
        >
          <div style={{ display: "flex", alignItems: "center" }}>
            <div
              style={{ display: "flex", width: 38, fontSize: 26, color: MUTED }}
            >
              {i + 1}
            </div>
            <div
              style={{ display: "flex", flexDirection: "column", width: 316 }}
            >
              <div
                style={{
                  fontWeight: 700,
                  fontSize: l.player.length > 21 ? 24 : 27,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {l.player}
              </div>
              <div style={{ display: "flex", fontSize: 20, color: MUTED }}>
                {l.team} ·{" "}
                {attempts ? `${one(l.tpm)} made` : `${one(l.tpa)} att`} ·{" "}
                {pct(l)}
              </div>
            </div>
            <div
              style={{
                display: "flex",
                justifyContent: "flex-end",
                width: 86,
                fontFamily: "Barlow Condensed",
                fontWeight: 800,
                fontSize: 48,
                lineHeight: 1,
                color: accent,
              }}
            >
              {one(l[by])}
            </div>
          </div>
          <div
            style={{
              display: "flex",
              marginTop: 10,
              marginLeft: 38,
              height: 11,
              borderRadius: 6,
              backgroundColor: "#ffffff1a",
            }}
          >
            {top > 0 && l[by] > 0 && (
              <div
                style={{
                  width: `${(100 * l[by]) / top}%`,
                  height: 11,
                  borderRadius: 6,
                  backgroundImage: `linear-gradient(90deg, ${start}, ${accent})`,
                }}
              />
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function Frame() {
  return (
    <svg
      style={{ position: "absolute", top: 0, left: 0 }}
      width="1080"
      height="1350"
      viewBox="0 0 1080 1350"
      fill="none"
      stroke="#a68c61"
      strokeWidth="2"
    >
      <rect x="22" y="10" width="1036" height="1330" rx="26" opacity=".56" />
      <path
        opacity=".7"
        d="M38 72V40Q38 26 52 26H84 M996 26H1028Q1042 26 1042 40V72 M38 1278V1310Q38 1324 52 1324H84 M996 1324H1028Q1042 1324 1042 1310V1278"
      />
    </svg>
  );
}

export async function GET(
  _req: Request,
  { params }: { params: Promise<{ day: string }> },
) {
  const { day } = await params;
  if (!isCardDay(day)) return new Response("Unknown card", { status: 404 });
  const db = createClient(supabaseUrl, publishableKey, {
    auth: { persistSession: false },
  });
  // Upstream failures are temporary, not proof that this published card does not exist.
  let r;
  try {
    r = await db.rpc("nba_threes_card", { p_day: day });
  } catch {
    return new Response("Card temporarily unavailable", {
      status: 503,
      headers: { "Cache-Control": "no-store", "Retry-After": "2" },
    });
  }
  if (r.error)
    return new Response("Card temporarily unavailable", {
      status: 503,
      headers: { "Cache-Control": "no-store", "Retry-After": "2" },
    });
  const card = r.data as ThreesCard | null;
  if (!card?.games?.length || !card.attempted?.length)
    return new Response("No card for this day", {
      status: 404,
      headers: { "Cache-Control": "no-store" },
    });
  const [barlow, dm500, dm700] = await Promise.all([
    font("barlow-condensed-800-latin.ttf"),
    font("dm-sans-500.ttf"),
    font("dm-sans-700.ttf"),
  ]);
  const n = card.games.length;
  const slate = card.games.map((game) => `${game.away} @ ${game.home}`);
  // Balance busy slates across two lines without splitting a matchup.
  const split = Math.ceil(n / 2);
  const rows = n <= 6 ? [slate] : [slate.slice(0, split), slate.slice(split)];
  return new ImageResponse(
    (
      <div
        style={{
          display: "flex",
          width: "100%",
          height: "100%",
          backgroundColor: INK,
          backgroundImage:
            "radial-gradient(ellipse at 86% 16%, #21463f88, #21463f00 42%), radial-gradient(ellipse at 40% 2%, #74482666, #74482600 55%), linear-gradient(155deg, #1b121b, #180f18 60%, #211a1d)",
          color: "#fffaf1",
          fontFamily: "DM Sans",
          fontWeight: 500,
          flexDirection: "column",
          padding: "54px 68px 48px",
        }}
      >
        <Frame />
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
          }}
        >
          <div style={{ display: "flex", alignItems: "center" }}>
            <svg width={64} height={48} viewBox="0 0 480 360">
              <path
                fill="#F3DC9A"
                d="M260 35C182 32 130 98 130 174C130 257 182 312 258 312C337 312 388 253 388 173C388 96 337 37 260 35ZM258 46C311 46 348 100 348 174C348 247 314 301 259 301C205 301 169 248 169 174C169 101 204 46 258 46Z"
              />
              <path
                fill="#B48A36"
                d="M208 237C255 223 286 251 321 282C350 307 391 339 444 310C414 349 365 342 326 325C282 305 257 258 208 237Z"
              />
              <path
                fill="#F3DC9A"
                d="M23 8H118V12C96 14 97 29 105 48L172 223L243 44C251 23 246 15 225 12V8H305V12C281 15 270 29 260 51L159 304L57 50C47 25 43 15 23 12Z"
              />
              <path
                fill="#B48A36"
                d="M107 19C95 24 102 42 108 58L173 220L158 257L90 69C82 45 82 25 107 19Z"
              />
            </svg>
            <div
              style={{
                display: "flex",
                marginLeft: 14,
                fontFamily: "DM Sans",
                fontWeight: 700,
                fontSize: 25,
                letterSpacing: 6,
                color: PALE,
              }}
            >
              VEGAS QUANT
            </div>
          </div>
          <div
            style={{
              display: "flex",
              fontFamily: "DM Sans",
              fontWeight: 700,
              fontSize: 19,
              letterSpacing: 1.6,
              color: GOLD,
              border: `1.5px solid ${GOLD}88`,
              borderRadius: 999,
              padding: "10px 20px",
              backgroundColor: "#ecc16818",
              alignItems: "center",
            }}
          >
            <svg
              width="24"
              height="24"
              viewBox="0 0 24 24"
              style={{ marginRight: 9 }}
            >
              <circle cx="12" cy="12" r="11" fill="#e98d4d" />
              <path
                d="M4 4L20 20M4 20L20 4M1 11Q11 11 11 1M13 23Q13 13 23 13"
                fill="none"
                stroke="#753c2a"
                strokeWidth="1.6"
              />
            </svg>
            NBA RESEARCH
          </div>
        </div>

        <div
          style={{
            display: "flex",
            alignItems: "flex-end",
            marginTop: 25,
            fontFamily: "Barlow Condensed",
            lineHeight: 0.9,
            fontWeight: 800,
            textShadow: "0 2px 20px #e9b65b33",
          }}
        >
          <div
            style={{
              display: "flex",
              fontSize: 132,
              backgroundImage: `linear-gradient(180deg, ${PALE}, #e7b556)`,
              backgroundClip: "text",
              color: "transparent",
            }}
          >
            3-POINT
          </div>
          <div
            style={{
              display: "flex",
              fontSize: 132,
              color: "#fff5d9",
              marginLeft: 22,
            }}
          >
            VOLUME
          </div>
        </div>
        <div
          style={{
            display: "flex",
            marginTop: 16,
            fontFamily: "DM Sans",
            fontWeight: 700,
            fontSize: 26,
            letterSpacing: 3,
            color: "#fffaf1",
          }}
        >
          {cardDate(card.day)} · {n} GAME{n === 1 ? "" : "S"}
        </div>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            marginTop: 8,
            fontSize: n > 12 ? 16 : 19,
            color: MUTED,
          }}
        >
          {rows.map((row, i) => (
            <div key={i} style={{ display: "flex" }}>
              {row.join("  ·  ")}
            </div>
          ))}
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            marginTop: rows.length > 1 ? 24 : 36,
          }}
        >
          <Column lines={card.attempted} by="tpa" />
          <div
            style={{ width: 2, backgroundColor: "#ffffff24", marginBottom: 14 }}
          />
          <Column lines={card.made} by="tpm" />
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "flex-end",
            marginTop: "auto",
            borderTop: "1px solid #e8ca7d44",
            paddingTop: 18,
            fontFamily: "DM Sans",
            fontWeight: 500,
            fontSize: 18,
            color: MUTED,
          }}
        >
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex" }}>
              Season per-game averages · players on today’s teams · min. 3 games
            </div>
            <div style={{ display: "flex", marginTop: 4 }}>
              Box scores: ESPN · Research only, not picks
            </div>
          </div>
          <div
            style={{
              display: "flex",
              fontWeight: 700,
              fontSize: 18,
              letterSpacing: 2,
              color: GOLD,
            }}
          >
            VEGASQUANT.APP
          </div>
        </div>
      </div>
    ),
    {
      width: 1080,
      height: 1350,
      fonts: [
        {
          name: "Barlow Condensed",
          data: barlow,
          weight: 800,
          style: "normal",
        },
        { name: "DM Sans", data: dm500, weight: 500, style: "normal" },
        { name: "DM Sans", data: dm700, weight: 700, style: "normal" },
      ],
      headers: {
        "Cache-Control": "public, max-age=600, s-maxage=86400",
      },
    },
  );
}
