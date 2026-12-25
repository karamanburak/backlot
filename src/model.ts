// The lot is the single source of truth. The scene and the call sheet (compose file) are both drawn from it.

/** Who a door opens for: anyone on the street, crew on the lot only, or nobody (bricked up). */
export type Access = "street" | "crew" | "sealed";

export const ACCESS: Access[] = ["street", "crew", "sealed"];

export type Door = {
  /** `${stage}:${port}` */
  id: string;
  port: string;
  /** what the call sheet says */
  access: Access;
};

/** How one stage reaches another it needs. */
export type Link = {
  to: string;
  /** over the inner corridor, or out by the street and in through the other stage's street door */
  via: "corridor" | "street";
  /** the setting that carries the address, and its value for each way */
  variable: string;
  corridor: string;
  street: string;
};

/** The lock on a building: it opens with the key that came in the box, or with one cut for it. */
export type Lock = {
  key: "factory" | "own";
  variable: string;
  /** the well-known password the lock shipped with */
  factory: string;
};

export type Stage = {
  /** service name in the call sheet */
  id: string;
  /** name on the scene */
  name: string;
  /** image the service runs; null means it is built from source */
  image: string | null;
  doors: Door[];
  /** stages this one must reach to do its job */
  needs: string[];
  /** how it reaches them; a need without a link goes over the inner corridor */
  links?: Link[];
  lock?: Lock;
  /** holds the master key to the whole lot (the Docker socket) */
  masterKey?: boolean;
  environment?: Record<string, string>;
  /** which building art the scene draws for it */
  look: "boxoffice" | "soundstage" | "archive" | "workshop";
  /** where the building stands in the scene (1200 x 640); buildings with doors stand on the street at y = 500 */
  box: { x: number; y: number; w: number; h: number };
};

export type Lot = {
  stages: Stage[];
  /**
   * The gate guard (the host firewall). `orders` is what they were told about a door, by port, and can be
   * changed; `open` lists the ports they always let through, like the visitors' entrance.
   */
  guard?: { orders: Record<string, "allow" | "deny">; open: string[] };
  /**
   * Doors that stand differently on the set than the call sheet says, by door id. Somebody changed the set
   * by hand; the sheet was never updated. Absent means the set matches the sheet.
   */
  set?: Record<string, Access>;
};

export type Move =
  | { kind: "door"; door: string; access: Access }
  | { kind: "lock"; stage: string; key: Lock["key"] }
  | { kind: "link"; stage: string; to: string; via: Link["via"] }
  | { kind: "masterKey"; stage: string; held: boolean }
  | { kind: "guard"; port: string; order: "allow" | "deny" }
  /** rebuild the set from the call sheet */
  | { kind: "rebuild" };

export type Level = {
  id: string;
  number: number;
  title: string;
  brief: string;
  /** what the stranger did, in plain words; shown when a target rule fires */
  breach: string;
  /** shown after the level is solved */
  lesson: string;
  /** what the lesson is on a real server */
  real: string;
  lot: Lot;
  /** the door visitors must be able to walk through */
  entry: string;
  /** doors the crew still needs to use from inside the lot */
  crewNeeds?: string[];
  /** judged on the running server (exposure audit) instead of on the file alone */
  server?: boolean;
  /** scanner rules this level is about; the lot is secure when none of them fires */
  targetRules: string[];
  /** fewest moves that solve the level */
  par: number;
};

export const doorId = (stage: string, port: string) => `${stage}:${port}`;

export function findDoor(lot: Lot, id: string): { stage: Stage; door: Door } | null {
  for (const stage of lot.stages) {
    const door = stage.doors.find((d) => d.id === id);
    if (door) return { stage, door };
  }
  return null;
}

/** How a door really stands on the set, which is what people walking up to it meet. */
export const onSet = (lot: Lot, door: Door): Access => lot.set?.[door.id] ?? door.access;

/** True when the set no longer matches the call sheet. */
export const drifted = (lot: Lot) => Object.keys(lot.set ?? {}).length > 0;

const mapStage = (lot: Lot, id: string, fn: (s: Stage) => Stage): Lot => {
  if (!lot.stages.some((s) => s.id === id)) throw new Error(`No such stage: ${id}`);
  return { ...lot, stages: lot.stages.map((s) => (s.id === id ? fn(s) : s)) };
};

/** Returns a new lot; the old one is left as it was. */
export function applyMove(lot: Lot, move: Move): Lot {
  switch (move.kind) {
    case "door": {
      const found = findDoor(lot, move.door);
      if (!found) throw new Error(`No such door: ${move.door}`);
      // a door move edits the call sheet; where the set was changed by hand it stays as it is until rebuilt
      return mapStage(lot, found.stage.id, (s) => ({ ...s, doors: s.doors.map((d) => (d.id === move.door ? { ...d, access: move.access } : d)) }));
    }
    case "lock":
      return mapStage(lot, move.stage, (s) => {
        if (!s.lock) throw new Error(`${s.id} has no lock`);
        return { ...s, lock: { ...s.lock, key: move.key } };
      });
    case "link":
      return mapStage(lot, move.stage, (s) => {
        if (!s.links?.some((l) => l.to === move.to)) throw new Error(`${s.id} has no link to ${move.to}`);
        return { ...s, links: s.links.map((l) => (l.to === move.to ? { ...l, via: move.via } : l)) };
      });
    case "masterKey":
      return mapStage(lot, move.stage, (s) => {
        if (s.masterKey === undefined) throw new Error(`${s.id} never held the master key`);
        return { ...s, masterKey: move.held };
      });
    case "guard": {
      if (!lot.guard) throw new Error("This lot has no guard");
      return { ...lot, guard: { ...lot.guard, orders: { ...lot.guard.orders, [move.port]: move.order } } };
    }
    case "rebuild": {
      const { set: _set, ...rest } = lot;
      return rest;
    }
  }
}

/** Every move that changes something. The scene's menus and the solver in the tests both come from this list. */
export function legalMoves(lot: Lot): Move[] {
  const moves: Move[] = [];
  for (const s of lot.stages) {
    for (const d of s.doors) for (const access of ACCESS) if (access !== d.access) moves.push({ kind: "door", door: d.id, access });
    if (s.lock) moves.push({ kind: "lock", stage: s.id, key: s.lock.key === "factory" ? "own" : "factory" });
    for (const l of s.links ?? []) moves.push({ kind: "link", stage: s.id, to: l.to, via: l.via === "street" ? "corridor" : "street" });
    if (s.masterKey !== undefined) moves.push({ kind: "masterKey", stage: s.id, held: !s.masterKey });
  }
  for (const [port, order] of Object.entries(lot.guard?.orders ?? {})) moves.push({ kind: "guard", port, order: order === "deny" ? "allow" : "deny" });
  if (drifted(lot)) moves.push({ kind: "rebuild" });
  return moves;
}

/** Everything a move can change, as one string: two lots with the same key play the same. */
export const lotKey = (lot: Lot) =>
  JSON.stringify([
    lot.stages.map((s) => [s.doors.map((d) => d.access), s.lock?.key, s.links?.map((l) => l.via), s.masterKey]),
    lot.guard?.orders,
    lot.set,
  ]);
