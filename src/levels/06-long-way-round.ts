import { doorId, type Level } from "../model";

// Stage 1 reaches the archive through the host's address, so it needs the archive's port published to
// everyone. Closing that door first breaks the show; moving the stage to the inner corridor first does not.
export const longWayRound: Level = {
  id: "long-way-round",
  number: 6,
  title: "The long way round",
  brief:
    "The archive door is open to the street again, and this time there is a reason: Stage 1 fetches its reels by walking out to the street and in through that door.",
  breach: "A stranger walked in from the street and went through every reel in the archive. The door Stage 1 uses is the door everyone can use.",
  lesson: "Before you close a door, find out who walks through it. Then give them a better way, and close it.",
  real:
    "On a server: an app that calls its database through the host's address (172.17.0.1:5432) stops working when the port is bound to 127.0.0.1, so the port ends up published to everyone. Containers in one Compose project can call each other by name, with no published port at all.",
  entry: doorId("boxoffice", "443"),
  targetRules: ["EXP001"],
  par: 2,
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
        links: [
          {
            to: "archive",
            via: "street",
            variable: "DATABASE_URL",
            street: "postgres://reels@172.17.0.1:5432/reels",
            corridor: "postgres://reels@archive:5432/reels",
          },
        ],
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
