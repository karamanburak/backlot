import { describe, expect, test } from "bun:test";
import { renderCompose } from "../src/compose";
import { judge } from "../src/judge";
import { archiveDoor as level } from "../src/levels/01-archive-door";
import { applyMove, type Access, type Lot } from "../src/model";

const ARCHIVE = "archive:5432";
const BOX_OFFICE = "boxoffice:443";
const door = (lot: Lot, id: string, access: Access) => applyMove(lot, { kind: "door", door: id, access });

describe("level 1: the archive door", () => {
  test("starts insecure but working, and only the target rule fires", () => {
    const v = judge(level, level.lot);
    expect(v.findings.map((f) => f.rule)).toEqual(["EXP001"]);
    expect(v.other).toEqual([]);
    expect(v.breached).toEqual([ARCHIVE]);
    expect(v.breachedInside).toEqual([]);
    expect(v.works).toBe(true);
    expect(v.solved).toBe(false);
  });

  test("crew-only archive door solves it in one move", () => {
    const v = judge(level, door(level.lot, ARCHIVE, "crew"));
    expect(v.findings).toEqual([]);
    expect(v.other).toEqual([]);
    expect(v.solved).toBe(true);
    expect(v.sheet.text).toContain('"127.0.0.1:5432:5432"');
  });

  test("sealing the archive door also solves it: the stage reaches it over the corridor", () => {
    const v = judge(level, door(level.lot, ARCHIVE, "sealed"));
    expect(v.solved).toBe(true);
    expect(v.visitor.route).toEqual(["boxoffice", "stage", "archive"]);
    expect(v.sheet.text).not.toContain("5432:5432");
  });

  test("closing the box office is secure but nobody gets in", () => {
    const v = judge(level, door(door(level.lot, ARCHIVE, "crew"), BOX_OFFICE, "sealed"));
    expect(v.secure).toBe(true);
    expect(v.works).toBe(false);
    expect(v.visitor.blocked).toEqual({ at: BOX_OFFICE, reason: "entry-not-open" });
    expect(v.solved).toBe(false);
  });

  test("a move leaves the original lot untouched", () => {
    door(level.lot, ARCHIVE, "sealed");
    expect(judge(level, level.lot).breached).toEqual([ARCHIVE]);
  });

  test("door lines point at the port entries in the call sheet", () => {
    const sheet = renderCompose(level.lot);
    const lines = sheet.text.split("\n");
    expect(lines[sheet.lines[ARCHIVE]! - 1]).toContain('"5432:5432"');
    expect(lines[sheet.lines[BOX_OFFICE]! - 1]).toContain('"443:443"');
    expect(lines[sheet.lines["stage:archive"]! - 1]).toBe("  archive:");
  });

  test("unknown door is an error, not a silent no-op", () => {
    expect(() => door(level.lot, "nowhere:1", "sealed")).toThrow();
  });
});
