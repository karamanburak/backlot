import { doorId, type Level } from "../model";

// The archive's door is already crew-only. Its lock still opens with the password it shipped with, and the
// scanner flags that whoever can reach the door: anyone who gets onto the lot can use it.
export const factoryKey: Level = {
  id: "factory-key",
  number: 4,
  title: "The factory key",
  brief:
    "The archive got a new lock. Its door is crew-only, so everyone relaxed. Nobody changed the key it came with, and every locksmith in town has a copy of that one.",
  breach:
    "A stranger came in with the visitors and walked through the lot to the archive. The lock opened with the key it shipped with.",
  lesson: "A closed door with a key everybody owns is an open door. Cut your own key the day the lock arrives.",
  real:
    "On a server: POSTGRES_PASSWORD: postgres is the first password every bot tries. A port bound to localhost does not save it, because anything that gets inside the network can still log in.",
  entry: doorId("boxoffice", "443"),
  // EXP001 is here so that opening the archive to the street can never count as a fix
  targetRules: ["EXP004", "EXP001"],
  par: 1,
  lot: {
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
        lock: { key: "factory", variable: "POSTGRES_PASSWORD", factory: "postgres" },
        look: "archive",
        box: { x: 830, y: 290, w: 260, h: 210 },
      },
    ],
  },
};
