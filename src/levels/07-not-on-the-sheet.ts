import { doorId, type Level } from "../model";

// Judged on the running server. The call sheet is right: the archive door is crew-only. The set is wrong:
// somebody opened that door by hand during a night shoot. Reading the file finds nothing.
export const notOnTheSheet: Level = {
  id: "not-on-the-sheet",
  number: 7,
  title: "Not what the sheet says",
  brief:
    "I checked the call sheet myself this morning. Every line is right. So tell me why I keep hearing that people wander into the archive.",
  breach: "The call sheet says crew only. The door on the set stands open, and the stranger walked through the door, not through the sheet.",
  lesson: "A plan nobody rebuilt from is only paper. Check the set itself, and when it differs from the sheet, rebuild it from the sheet.",
  real:
    "On a server: a container started by hand, or a file edited after the last deploy, leaves the running system different from the file everyone reviews. Scanning the file finds nothing. Looking at the server does, and \"docker compose up -d\" puts the two back in step.",
  entry: doorId("boxoffice", "443"),
  crewNeeds: [doorId("archive", "5432")],
  server: true,
  targetRules: ["EXP101", "EXP102", "EXP103"],
  par: 1,
  lot: {
    guard: { orders: { "5432": "deny" }, open: ["443"] },
    set: { [doorId("archive", "5432")]: "street" },
    stages: [
      {
        id: "boxoffice",
        name: "Box office",
        image: "caddy:2",
        doors: [{ id: doorId("boxoffice", "443"), port: "443", access: "street" }],
        needs: ["stage"],
        look: "boxoffice",
        box: { x: 110, y: 290, w: 260, h: 210 },
      },
      {
        id: "stage",
        name: "Stage 1",
        image: null,
        doors: [],
        needs: ["archive"],
        environment: { DATABASE_URL: "${DATABASE_URL:?set DATABASE_URL}" },
        look: "soundstage",
        box: { x: 440, y: 150, w: 320, h: 300 },
      },
      {
        id: "archive",
        name: "Archive",
        image: "postgres:16",
        doors: [{ id: doorId("archive", "5432"), port: "5432", access: "crew" }],
        needs: [],
        environment: { POSTGRES_PASSWORD: "${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD}" },
        look: "archive",
        box: { x: 830, y: 290, w: 260, h: 210 },
      },
    ],
  },
};
