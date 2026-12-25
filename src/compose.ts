import type { Door, Lot } from "./model";

export type CallSheet = {
  /** a Docker Compose file */
  text: string;
  /**
   * 1-based line of everything a move can change, when it is written in the file:
   * a door by its id, `lock:<stage>`, `link:<stage>><to>`, `key:<stage>`, and `stage:<stage>` for the service.
   */
  lines: Record<string, number>;
};

export const SOCKET = "/var/run/docker.sock:/var/run/docker.sock";

const portEntry = (door: Door) =>
  door.access === "crew" ? `"127.0.0.1:${door.port}:${door.port}"` : `"${door.port}:${door.port}"`;

/** Writes the lot as a compose file and remembers which line each changeable thing landed on. */
export function renderCompose(lot: Lot): CallSheet {
  const out: string[] = ["# Call sheet for the lot. The game writes this file from the scene.", "services:"];
  const lines: Record<string, number> = {};
  const mark = (key: string) => (lines[key] = out.length);

  for (const stage of lot.stages) {
    out.push(`  ${stage.id}:`);
    mark(`stage:${stage.id}`);
    out.push(stage.image ? `    image: ${stage.image}` : `    build: ./${stage.id}`);
    out.push("    cap_drop:", "      - NET_RAW");

    const written = stage.doors.filter((d) => d.access !== "sealed");
    if (written.length) {
      out.push("    ports:");
      for (const door of written) {
        out.push(`      - ${portEntry(door)}`);
        mark(door.id);
      }
    }

    if (stage.masterKey) {
      out.push("    volumes:");
      out.push(`      - ${SOCKET}`);
      mark(`key:${stage.id}`);
    }

    const env: [string, string, string?][] = Object.entries(stage.environment ?? {}).map(([k, v]) => [k, v]);
    for (const link of stage.links ?? []) env.push([link.variable, link.via === "street" ? link.street : link.corridor, `link:${stage.id}>${link.to}`]);
    if (stage.lock) {
      const { variable, key, factory } = stage.lock;
      env.push([variable, key === "factory" ? factory : `\${${variable}:?set ${variable}}`, `lock:${stage.id}`]);
    }
    if (env.length) {
      out.push("    environment:");
      for (const [key, value, markAs] of env) {
        out.push(`      ${key}: ${value}`);
        if (markAs) mark(markAs);
      }
    }
    out.push("");
  }

  return { text: out.join("\n"), lines };
}
