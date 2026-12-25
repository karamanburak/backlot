import { doorId, type Level } from "../model";

// The workshop's back door is a debugger port (9229). The scanner recognises it by the port number.
export const backDoor: Level = {
  id: "back-door",
  number: 3,
  title: "The back door",
  brief:
    "A carpenter propped the workshop's back door open to carry something in, and went home. They need that door again tomorrow. Meanwhile someone locked the box office by mistake.",
  breach:
    "A stranger slipped in through the workshop's back door. From in there, they could do anything the crew can do.",
  lesson:
    "A door opened \"just for a minute\" stays open until someone closes it. Before opening night, walk the lot and check what work left behind.",
  real:
    "On a server: a debugger port (9229) left published lets anyone run code in the app. Developers who still need it bind it to 127.0.0.1 and reach it through an SSH tunnel.",
  entry: doorId("boxoffice", "443"),
  crewNeeds: [doorId("workshop", "9229")],
  targetRules: ["EXP001"],
  par: 2,
  lot: {
    stages: [
      {
        id: "boxoffice",
        name: "Box office",
        image: "caddy:2",
        doors: [{ id: doorId("boxoffice", "443"), port: "443", access: "crew" }],
        needs: ["workshop"],
        look: "boxoffice",
        box: { x: 90, y: 290, w: 260, h: 210 },
      },
      {
        id: "workshop",
        name: "Workshop",
        image: null,
        doors: [{ id: doorId("workshop", "9229"), port: "9229", access: "street" }],
        needs: ["archive"],
        environment: { DATABASE_URL: "${DATABASE_URL:?set DATABASE_URL}" },
        look: "workshop",
        box: { x: 440, y: 310, w: 280, h: 190 },
      },
      {
        id: "archive",
        name: "Archive",
        image: "postgres:16",
        doors: [{ id: doorId("archive", "5432"), port: "5432", access: "crew" }],
        needs: [],
        environment: { POSTGRES_PASSWORD: "${POSTGRES_PASSWORD:?set POSTGRES_PASSWORD}" },
        look: "archive",
        box: { x: 850, y: 290, w: 260, h: 210 },
      },
    ],
  },
};
