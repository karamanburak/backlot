import { findDoor, onSet, type Level, type Lot } from "./model";

// Does the lot still do its job? exposure cannot answer this: it knows what is dangerous, not what is needed.
// So the game keeps its own small model:
//   - a visitor must get in through the entry door,
//   - every stage on the way must reach the stages it needs, over the inner corridor or round by the street,
//   - the crew must still be able to use the doors their work needs.
// All of it looks at the set as it really stands, not at what the call sheet says.

export type WorksResult = {
  works: boolean;
  /** stages the visitor's request passed through, in order */
  route: string[];
  /** why it stopped, when it did */
  blocked:
    | { reason: "entry-not-open" | "stage-missing"; at: string }
    /** `from` goes round by the street to `at`, and `at` has no door open to the street */
    | { reason: "link-broken"; at: string; from: string }
    | null;
};

export function checkWorks(level: Level, lot: Lot): WorksResult {
  const entry = findDoor(lot, level.entry);
  if (!entry) return { works: false, route: [], blocked: { at: level.entry, reason: "stage-missing" } };
  if (onSet(lot, entry.door) !== "street") return { works: false, route: [], blocked: { at: level.entry, reason: "entry-not-open" } };

  const byId = new Map(lot.stages.map((s) => [s.id, s]));
  const route: string[] = [entry.stage.id];
  const queue = [entry.stage.id];
  while (queue.length) {
    const stage = byId.get(queue.shift()!)!;
    for (const need of stage.needs) {
      if (route.includes(need)) continue;
      const target = byId.get(need);
      if (!target) return { works: false, route, blocked: { at: need, reason: "stage-missing" } };
      const byStreet = stage.links?.find((l) => l.to === need)?.via === "street";
      if (byStreet && !target.doors.some((d) => onSet(lot, d) === "street")) {
        return { works: false, route, blocked: { at: need, from: stage.id, reason: "link-broken" } };
      }
      route.push(need);
      queue.push(need);
    }
  }
  return { works: true, route, blocked: null };
}

/** Doors the crew needs and can no longer use: a crew door works from inside the lot unless it is bricked up. */
export function crewBlocked(level: Level, lot: Lot): string[] {
  return (level.crewNeeds ?? []).filter((id) => {
    const found = findDoor(lot, id);
    return !found || onSet(lot, found.door) === "sealed";
  });
}
