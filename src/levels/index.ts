import type { Level } from "../model";
import { archiveDoor } from "./01-archive-door";
import { tooManyLocks } from "./02-too-many-locks";
import { backDoor } from "./03-back-door";
import { factoryKey } from "./04-factory-key";
import { theGuard } from "./05-guard";
import { longWayRound } from "./06-long-way-round";
import { notOnTheSheet } from "./07-not-on-the-sheet";
import { masterKey } from "./08-master-key";

/** Scenes in playing order. */
export const LEVELS: Level[] = [archiveDoor, tooManyLocks, backDoor, factoryKey, theGuard, longWayRound, notOnTheSheet, masterKey];
