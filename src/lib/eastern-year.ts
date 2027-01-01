/**
 * The calendar year in Eastern time, the site's clock. The footer is rendered on the server (UTC)
 * and again in the browser (the visitor's zone): getFullYear() gave 2027 on the server and 2026 in
 * an Eastern browser on the evening of Dec 31, and React discarded the page as a hydration failure.
 */
export function easternYear(now: number = Date.now()): number {
  return Number(new Date(now).toLocaleDateString("en-US", { timeZone: "America/New_York", year: "numeric" }));
}
