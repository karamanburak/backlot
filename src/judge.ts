import { renderCompose, type CallSheet } from "./compose";
import { auditSources, scanSources, type Finding } from "./exposure";
import { onSet, type Level, type Lot } from "./model";
import { collect, SHEET_PATH } from "./server";
import { checkWorks, crewBlocked, type WorksResult } from "./works";

export type Verdict = {
  /** no finding from the level's target rules */
  secure: boolean;
  /** visitors still get what they came for */
  works: boolean;
  /** the crew can still use the doors their work needs */
  crewOk: boolean;
  solved: boolean;
  /** findings from the level's target rules */
  findings: Finding[];
  /** everything else the scanner reported; shown, never judged */
  other: Finding[];
  /** doors the stranger walks through: street doors of a flagged stage, other than the visitors' entry */
  breached: string[];
  /** flagged stages with no such door: the stranger gets to them from inside the lot */
  breachedInside: string[];
  visitor: WorksResult;
  crewBlocked: string[];
  sheet: CallSheet;
};

const SHEET_NAME = "docker-compose.yml";

function scan(level: Level, lot: Lot, sheet: CallSheet): Finding[] {
  if (!level.server) {
    const result = scanSources("lot", [{ path: SHEET_NAME, content: sheet.text }]);
    // A file the scanner does not recognise yields no findings, which would look like a win.
    if (result.files.compose !== 1) throw new Error("The scanner did not read the call sheet as a compose file.");
    return result.findings;
  }
  // The same guard for the server audit: an audit that could not judge a door, or read less than it was
  // given, must not pass for "nothing found".
  const result = auditSources(collect(lot, sheet.text));
  if (result.unjudged > 0) throw new Error(`The audit left ${result.unjudged} door(s) without a verdict.`);
  if (result.warnings.length) throw new Error(`The audit warned: ${result.warnings.join("; ")}`);
  if (!result.read.composeFiles.includes(SHEET_PATH)) throw new Error("The audit did not read the call sheet.");
  return result.findings;
}

/** Two judges: exposure decides "secure", the game's own model decides "works". */
export function judge(level: Level, lot: Lot): Verdict {
  const sheet = renderCompose(lot);
  const all = scan(level, lot, sheet);
  const findings = all.filter((f) => level.targetRules.includes(f.rule));
  const other = all.filter((f) => !level.targetRules.includes(f.rule));

  const flagged = [...new Set(findings.flatMap((f) => f.service ?? []))];
  const breached: string[] = [];
  const breachedInside: string[] = [];
  for (const id of flagged) {
    const stage = lot.stages.find((s) => s.id === id);
    if (!stage) continue;
    const open = stage.doors.filter((d) => d.id !== level.entry && onSet(lot, d) === "street").map((d) => d.id);
    if (open.length) breached.push(...open);
    else breachedInside.push(id);
  }

  const visitor = checkWorks(level, lot);
  const blocked = crewBlocked(level, lot);
  const secure = findings.length === 0;
  const crewOk = blocked.length === 0;
  return { secure, works: visitor.works, crewOk, solved: secure && visitor.works && crewOk, findings, other, breached, breachedInside, visitor, crewBlocked: blocked, sheet };
}
