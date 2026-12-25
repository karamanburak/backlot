import { describe, expect, test } from "bun:test";
import { judge } from "../src/judge";
import { LEVELS } from "../src/levels";
import { applyMove, legalMoves, lotKey, type Level, type Lot, type Move } from "../src/model";

/** Fewest moves that solve a level, trying every legal move breadth first. */
function solve(level: Level): Move[] | null {
  const seen = new Set([lotKey(level.lot)]);
  let frontier: { lot: Lot; path: Move[] }[] = [{ lot: level.lot, path: [] }];
  while (frontier.length) {
    const done = frontier.find(({ lot }) => judge(level, lot).solved);
    if (done) return done.path;
    const next: typeof frontier = [];
    for (const { lot, path } of frontier) {
      for (const move of legalMoves(lot)) {
        const moved = applyMove(lot, move);
        if (seen.has(lotKey(moved))) continue;
        seen.add(lotKey(moved));
        next.push({ lot: moved, path: [...path, move] });
      }
    }
    frontier = next;
  }
  return null;
}

/** Every lot the player can reach in a level, by any number of moves. */
function reachable(level: Level): Lot[] {
  const seen = new Map([[lotKey(level.lot), level.lot]]);
  const queue = [level.lot];
  while (queue.length) {
    const lot = queue.shift()!;
    for (const move of legalMoves(lot)) {
      const moved = applyMove(lot, move);
      if (seen.has(lotKey(moved))) continue;
      seen.set(lotKey(moved), moved);
      queue.push(moved);
    }
  }
  return [...seen.values()];
}

const play = (level: Level, ...moves: Move[]) => judge(level, moves.reduce(applyMove, level.lot));
const rules = (level: Level, ...moves: Move[]) => play(level, ...moves).findings.map((f) => f.rule).sort();
const scene = (n: number) => LEVELS[n - 1]!;

describe("every level", () => {
  test("levels are numbered in playing order", () => {
    expect(LEVELS.map((l) => l.number)).toEqual(LEVELS.map((_, i) => i + 1));
  });

  for (const level of LEVELS) {
    describe(`${level.number}: ${level.title}`, () => {
      test("does not start solved", () => {
        expect(judge(level, level.lot).solved).toBe(false);
      });

      test("can be solved, and par is the fewest moves", () => {
        expect(solve(level)?.length).toBe(level.par);
      });

      test("the scanner reports nothing outside the level's target rules", () => {
        expect(judge(level, level.lot).other).toEqual([]);
      });

      test("whatever the player does, the judge gives a verdict, and no win hides another finding", () => {
        const lots = reachable(level);
        expect(lots.length).toBeGreaterThan(1);
        for (const lot of lots) {
          const v = judge(level, lot);
          if (v.solved) expect(v.other.map((f) => f.rule)).toEqual([]);
        }
      });

      test("the entry door and the crew's doors exist", () => {
        const doors = level.lot.stages.flatMap((s) => s.doors.map((d) => d.id));
        for (const id of [level.entry, ...(level.crewNeeds ?? [])]) expect(doors).toContain(id);
      });

      test("every finding names a stage, so the stranger has somewhere to go", () => {
        const v = judge(level, level.lot);
        const stages = level.lot.stages.map((s) => s.id);
        for (const f of v.findings) expect(stages).toContain(f.service!);
        if (!v.secure) expect(v.breached.length + v.breachedInside.length).toBeGreaterThan(0);
      });
    });
  }
});

describe("2: too many locks", () => {
  const level = scene(2);

  test("starts safe but closed to visitors", () => {
    const v = judge(level, level.lot);
    expect([v.secure, v.works]).toEqual([true, false]);
  });

  test("opening everything again lets the stranger in", () => {
    const v = play(level, { kind: "door", door: "boxoffice:443", access: "street" }, { kind: "door", door: "archive:5432", access: "street" });
    expect(v.works).toBe(true);
    expect(v.breached).toEqual(["archive:5432"]);
  });
});

describe("3: the back door", () => {
  const level = scene(3);

  test("the scanner flags the workshop's debugger port", () => {
    const v = judge(level, level.lot);
    expect(v.breached).toEqual(["workshop:9229"]);
    expect(v.findings[0]!.title).toContain("inspector");
  });

  test("bricking the back door up is safe but takes the carpenter's door away", () => {
    const v = play(level, { kind: "door", door: "workshop:9229", access: "sealed" }, { kind: "door", door: "boxoffice:443", access: "street" });
    expect([v.secure, v.works, v.crewOk, v.solved]).toEqual([true, true, false, false]);
    expect(v.crewBlocked).toEqual(["workshop:9229"]);
  });

  test("crew only keeps it for the carpenter", () => {
    expect(play(level, { kind: "door", door: "workshop:9229", access: "crew" }, { kind: "door", door: "boxoffice:443", access: "street" }).solved).toBe(true);
  });
});

describe("4: the factory key", () => {
  const level = scene(4);

  test("the default password is found behind a crew-only door, and the stranger comes from inside", () => {
    const v = judge(level, level.lot);
    expect(v.findings.map((f) => f.rule)).toEqual(["EXP004"]);
    expect(v.breached).toEqual([]);
    expect(v.breachedInside).toEqual(["archive"]);
    expect(v.sheet.text.split("\n")[v.findings[0]!.line - 1]).toContain("POSTGRES_PASSWORD: postgres");
    expect(v.sheet.lines["lock:archive"]).toBe(v.findings[0]!.line);
  });

  test("no door setting fixes it", () => {
    expect(rules(level, { kind: "door", door: "archive:5432", access: "sealed" })).toEqual(["EXP004"]);
  });

  test("a key of its own does", () => {
    const v = play(level, { kind: "lock", stage: "archive", key: "own" });
    expect(v.solved).toBe(true);
    expect(v.sheet.text).toContain("POSTGRES_PASSWORD: ${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD}");
  });
});

describe("5: the guard never saw it", () => {
  const level = scene(5);

  test("the guard denies the port and Docker opens it anyway", () => {
    const v = judge(level, level.lot);
    expect(v.findings.map((f) => f.rule)).toEqual(["EXP101"]);
    expect(v.findings[0]!.title).toContain("although UFW denies it");
    expect(v.breached).toEqual(["archive:5432"]);
    // the audit points at the line in the call sheet
    expect(v.findings[0]!.line).toBe(v.sheet.lines["archive:5432"]!);
  });

  test("changing the guard's orders does not close the door", () => {
    expect(rules(level, { kind: "guard", port: "5432", order: "allow" })).toEqual(["EXP102"]);
  });

  test("crew only closes it and keeps the archivist's way in; bricks do not", () => {
    expect(play(level, { kind: "door", door: "archive:5432", access: "crew" }).solved).toBe(true);
    const bricked = play(level, { kind: "door", door: "archive:5432", access: "sealed" });
    expect([bricked.secure, bricked.crewOk]).toEqual([true, false]);
  });

  test("the box office is open on purpose and is never a finding", () => {
    expect(judge(level, level.lot).findings.every((f) => f.service !== "boxoffice")).toBe(true);
  });
});

describe("6: the long way round", () => {
  const level = scene(6);

  test("closing the archive door first breaks the show", () => {
    const v = play(level, { kind: "door", door: "archive:5432", access: "crew" });
    expect([v.secure, v.works]).toEqual([true, false]);
    expect(v.visitor.blocked).toEqual({ reason: "link-broken", at: "archive", from: "stage" });
  });

  test("the inner corridor first, then the door", () => {
    const corridor: Move = { kind: "link", stage: "stage", to: "archive", via: "corridor" };
    expect(play(level, corridor).works).toBe(true);
    const v = play(level, corridor, { kind: "door", door: "archive:5432", access: "sealed" });
    expect(v.solved).toBe(true);
    expect(v.sheet.text).toContain("DATABASE_URL: postgres://reels@archive:5432/reels");
  });

  test("the call sheet shows which way the stage goes", () => {
    const v = judge(level, level.lot);
    expect(v.sheet.text.split("\n")[v.sheet.lines["link:stage>archive"]! - 1]).toContain("172.17.0.1:5432");
  });
});

describe("7: not what the sheet says", () => {
  const level = scene(7);

  test("the call sheet is clean and the set is not", () => {
    const v = judge(level, level.lot);
    expect(v.sheet.text).toContain('"127.0.0.1:5432:5432"');
    expect(v.findings.map((f) => f.rule)).toContain("EXP103");
    expect(v.breached).toEqual(["archive:5432"]);
  });

  test("editing the sheet changes nothing on the set", () => {
    expect(play(level, { kind: "door", door: "archive:5432", access: "sealed" }).secure).toBe(false);
  });

  test("rebuilding the set from the sheet does", () => {
    expect(play(level, { kind: "rebuild" }).solved).toBe(true);
  });
});

describe("8: the master key", () => {
  const level = scene(8);

  test("three different mistakes on one lot", () => {
    expect(rules(level)).toEqual(["EXP001", "EXP004", "EXP005"]);
  });

  test("closing the caretaker's door leaves the master key and the factory key", () => {
    const v = play(level, { kind: "door", door: "caretaker:9000", access: "crew" });
    expect(v.findings.map((f) => f.rule).sort()).toEqual(["EXP004", "EXP005"]);
    expect(v.breached).toEqual([]);
    expect(v.breachedInside.sort()).toEqual(["archive", "caretaker"]);
  });

  test("the master key is the docker socket line", () => {
    const v = judge(level, level.lot);
    expect(v.sheet.text.split("\n")[v.sheet.lines["key:caretaker"]! - 1]).toContain("/var/run/docker.sock");
    expect(play(level, { kind: "masterKey", stage: "caretaker", held: false }).sheet.text).not.toContain("docker.sock");
  });
});
