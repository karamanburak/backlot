import { doorId, type Level } from "../model";

// The last scene puts three earlier mistakes on one lot: an open door, a factory key, and a caretaker who
// holds the master key to every building (the Docker socket).
export const masterKey: Level = {
  id: "master-key",
  number: 8,
  title: "The master key",
  brief:
    "Last night before the premiere. The caretaker got the master key so the lights could be reset without calling anyone, and the caretaker's office opens onto the street. Walk the whole lot.",
  breach:
    "The stranger only needed one building. With the master key that hangs in the caretaker's office, every other door on the lot opened too.",
  lesson: "One building with the master key makes every other lock decoration. Hand out the keys a job needs, and no more.",
  real:
    "On a server: mounting /var/run/docker.sock into a container gives it root on the whole host. Whoever gets into that one container owns all the others. Remove the mount, or put a filtering proxy in between that allows only the calls the tool needs.",
  entry: doorId("boxoffice", "443"),
  crewNeeds: [doorId("caretaker", "9000")],
  targetRules: ["EXP001", "EXP004", "EXP005"],
  par: 3,
  lot: {
    stages: [
      {
        id: "boxoffice",
        name: "Box office",
        image: "caddy:2",
        doors: [{ id: doorId("boxoffice", "443"), port: "443", access: "street" }],
        needs: ["archive"],
        look: "boxoffice",
        box: { x: 90, y: 290, w: 260, h: 210 },
      },
      {
        id: "caretaker",
        name: "Caretaker",
        image: "portainer/portainer-ce:2.21.0",
        doors: [{ id: doorId("caretaker", "9000"), port: "9000", access: "street" }],
        needs: [],
        masterKey: true,
        look: "workshop",
        box: { x: 410, y: 310, w: 280, h: 190 },
      },
      {
        id: "archive",
        name: "Archive",
        image: "postgres:16",
        doors: [{ id: doorId("archive", "5432"), port: "5432", access: "crew" }],
        needs: [],
        lock: { key: "factory", variable: "POSTGRES_PASSWORD", factory: "postgres" },
        look: "archive",
        box: { x: 850, y: 290, w: 260, h: 210 },
      },
    ],
  },
};
