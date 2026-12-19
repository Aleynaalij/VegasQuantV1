// Admin review queue for competition forecasts (Mike, Dec 19): what each league's walk-forward test
// cleared for members, and what is held for review instead of being published.
import { Panel } from "./ui";
import { competitions } from "@/lib/soccer-competitions";
import {
  GATE,
  MARKETS,
  MARKET_NAMES,
  VALIDATION,
  marketPasses,
} from "@/lib/competition-validation";

const expires = (checked: string) =>
  new Date(Date.parse(checked) + GATE.maxAgeDays * 86400000)
    .toISOString()
    .slice(0, 10);

export default function CompetitionValidation({ now }: { now: number }) {
  const stale =
    (now - Date.parse(VALIDATION.checked)) / 86400000 > GATE.maxAgeDays;
  const held = competitions
    .slice(1)
    .flatMap(([id, name]) =>
      MARKETS.filter(
        (k) => stale || !marketPasses(VALIDATION.leagues[id], k),
      ).map((k) => `${name} · ${MARKET_NAMES[k]}`),
    );
  return (
    <Panel title="Soccer forecasts · validation and review queue">
      <div className="notebook">
        <p>
          Each league&apos;s forecast was scored on its own matches from{" "}
          {VALIDATION.from} to {VALIDATION.to}, against that league&apos;s base
          rate (log loss). A market is published only with at least {GATE.n}{" "}
          test matches and a clear win (z ≥ {GATE.z}). Tested{" "}
          {VALIDATION.checked}; everything returns to review after{" "}
          {expires(VALIDATION.checked)} unless the test is rerun (
          <code>scripts/research/competition-backtest.ts</code>).
        </p>
        {stale ? (
          <p role="status">
            <strong>Validation expired.</strong> Every competition forecast is
            held until the test is rerun.
          </p>
        ) : null}
        <p>
          <strong>Held for review ({held.length}):</strong> cups and European
          competitions (no validated home-advantage model for neutral or
          two-legged formats) and every market below marked under review.
        </p>
        <table>
          <thead>
            <tr>
              <th scope="col">League</th>
              <th scope="col">Matches</th>
              {MARKETS.map((k) => (
                <th scope="col" key={k}>
                  {MARKET_NAMES[k]}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {competitions.slice(1).map(([id, name]) => {
              const v = VALIDATION.leagues[id];
              return (
                <tr key={id}>
                  <th scope="row">{name}</th>
                  <td>{v ? v.n : "—"}</td>
                  {MARKETS.map((k) => {
                    const s = v?.markets[k];
                    const ok = !stale && marketPasses(v, k);
                    return (
                      <td key={k}>
                        <b>{ok ? "Published" : "Under review"}</b>
                        {s ? (
                          <small>
                            {" "}
                            · model {s.model.toFixed(3)} vs base{" "}
                            {s.base.toFixed(3)} · z {s.z.toFixed(1)}
                          </small>
                        ) : (
                          <small> · not tested</small>
                        )}
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </Panel>
  );
}
