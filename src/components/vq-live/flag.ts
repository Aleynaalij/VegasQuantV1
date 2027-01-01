/** Vegas Quant Live pages stay off unless explicitly enabled (#669: no implied production rollout). */
export function vqLiveDirectoryEnabled(env: Readonly<Record<string, string | undefined>>): boolean {
  return env.VQ_COMBINED_STAGE_BUILD !== "1" && env.VQ_LIVE_DIRECTORY_ENABLED === "1";
}
