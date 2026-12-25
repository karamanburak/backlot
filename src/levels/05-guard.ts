import { doorId, type Level } from "../model";

// Judged on the running server. The guard is the host firewall (UFW): told to keep everyone away from the
// archive, and unable to, because a door Docker publishes opens before the guard is asked.
export const theGuard: Level = {
  id: "the-guard",
  number: 5,
  title: "The guard never saw it",
  brief:
    "Relax, I hired a guard. They have orders to keep everyone away from the archive. The archivist still needs to get in, so leave them a way.",
  breach:
    "The guard watches the main gate. The archive door opens straight onto the street, so the stranger never passed the guard at all.",
  lesson: "A guard only stops people at the gate they stand at. A door that opens onto the street is not their door.",
  real:
    "On a server: UFW says deny, and the port is open anyway. Docker writes its own firewall rules, and they are checked before UFW's. Close a published port in the compose file, not in the firewall.",
  entry: doorId("boxoffice", "443"),
  crewNeeds: [doorId("archive", "5432")],
  server: true,
  targetRules: ["EXP101", "EXP102"],
  par: 1,
  lot: {
    guard: { orders: { "5432": "deny" }, open: ["443"] },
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
        doors: [{ id: doorId("archive", "5432"), port: "5432", access: "street" }],
        needs: [],
        environment: { POSTGRES_PASSWORD: "${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD}" },
        look: "archive",
        box: { x: 830, y: 290, w: 260, h: 210 },
      },
    ],
  },
};
