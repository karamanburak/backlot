import { doorId, type Level } from "../model";

export const tooManyLocks: Level = {
  id: "too-many-locks",
  number: 2,
  title: "Too many locks",
  brief:
    "After last night, the night guard bricked up every door on the lot. Nobody can get in now. That includes the people we built it for.",
  breach: "A stranger walked in from the street and went through every reel in the archive. Opening everything again was not the answer.",
  lesson: "Locking everything is not security. The lot exists for its visitors: open exactly the door they need, and no other.",
  real:
    "On a server: closing every port also closes the website. A good setup publishes exactly one door, the web entry on 443, and nothing else.",
  entry: doorId("boxoffice", "443"),
  targetRules: ["EXP001"],
  par: 1,
  lot: {
    stages: [
      {
        id: "boxoffice",
        name: "Box office",
        image: "caddy:2",
        doors: [{ id: doorId("boxoffice", "443"), port: "443", access: "sealed" }],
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
        doors: [{ id: doorId("archive", "5432"), port: "5432", access: "sealed" }],
        needs: [],
        environment: { POSTGRES_PASSWORD: "${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD}" },
        look: "archive",
        box: { x: 830, y: 290, w: 260, h: 210 },
      },
    ],
  },
};
