/**
 * Authorization for the competition report only. A completed sports_home envelope
 * with access=false is the membership denial. Uncertain reads never grant access
 * and must not look like a subscription change.
 */
type ReadResult = { data: unknown; error: unknown };
type Read = () => PromiseLike<ReadResult>;
type AccessStatus = 200 | 401 | 403 | 503;

const record = (value: unknown): Record<string, unknown> | null =>
  value !== null && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;

function rejectedToken(error: unknown) {
  const e = record(error);
  if (!e) return false;
  return (
    e.status === 401 ||
    e.status === 403 ||
    ((e.status === 400 || e.status === 404) &&
      ["bad_jwt", "session_not_found", "session_expired", "user_not_found"].includes(
        String(e.code),
      ))
  );
}

export async function competitionResearchAccess(
  token: string | undefined,
  readUser: Read,
  readMembership: Read,
): Promise<AccessStatus> {
  if (!token) return 401;
  try {
    const auth = await readUser();
    if (auth.error) return rejectedToken(auth.error) ? 401 : 503;
    const user = record(record(auth.data)?.user);
    if (!user || typeof user.id !== "string" || !user.id) return 503;
    if (!user.email_confirmed_at) return 401;
    if (typeof user.email_confirmed_at !== "string") return 503;

    const { data, error } = await readMembership();
    const result = record(data);
    if (
      error ||
      !result ||
      result.version !== 1 ||
      result.sport !== "soccer" ||
      typeof result.access !== "boolean" ||
      typeof result.generated_at !== "string" ||
      !Number.isFinite(Date.parse(result.generated_at)) ||
      !["games", "markets", "selections", "facts", "results"].every((key) =>
        Array.isArray(result[key]),
      )
    )
      return 503;
    return result.access ? 200 : 403;
  } catch {
    return 503;
  }
}
