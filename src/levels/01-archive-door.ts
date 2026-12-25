import { doorId, type Level } from "../model";

export const archiveDoor: Level = {
  id: "archive-door",
  number: 1,
  title: "The archive door",
  brief:
    "Opening night. Visitors must reach the box office. Everyone on the crew says the archive is \"only for us\", so nobody has looked at its door.",
  breach: "A stranger walked in from the street and went through every reel in the archive. Nothing stopped them: the door was simply open.",
  lesson:
    "\"Only we use it\" is not a lock. A door is open to everyone until you say who it is for.",
  real:
    "On a server: a database port published as \"5432:5432\" is open to the whole internet. Bound to 127.0.0.1, or not published at all, it stays with the machine itself.",
  entry: doorId("boxoffice", "443"),
  targetRules: ["EXP001"],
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
        doors: [{ id: doorId("archive", "5432"), port: "5432", access: "street" }],
        needs: [],
        environment: { POSTGRES_PASSWORD: "${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD}" },
        look: "archive",
        box: { x: 830, y: 290, w: 260, h: 210 },
      },
    ],
  },
};
