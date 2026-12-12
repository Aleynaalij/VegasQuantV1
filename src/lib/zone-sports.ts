import { isSport, liveSports, SPORTS, type Sport } from "./sports";

const NEW_SPORTS = ["soccer", "ufc", "boxing"] as const;
const NEW_LABELS = { soccer: "Soccer", ufc: "UFC", boxing: "Boxing" } as const;
type NewZoneSport = (typeof NEW_SPORTS)[number];
export type ZoneSport = Sport | NewZoneSport;

// The private combined environment has its own reviewed social contract; leave it unchanged.
export function zoneSportKeys(isolated = false): readonly ZoneSport[] {
  return isolated ? liveSports() : [...liveSports(), ...NEW_SPORTS];
}

export function isZoneSport(value: unknown, isolated = false): value is ZoneSport {
  return typeof value === "string" && zoneSportKeys(isolated).some((key) => key === value);
}

export function zoneSportLabel(sport: ZoneSport): string {
  return isSport(sport) ? SPORTS[sport].label : NEW_LABELS[sport];
}
