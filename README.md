# Backlot

A puzzle about open doors on a film studio lot. Visitors must get in, strangers must not.

Every level is a real Docker Compose file. The scene and the "call sheet" view are two drawings of the same
state, and the security verdict comes from the [exposure](https://github.com/karamanburak/exposure) scanner
reading that file. Whether the lot still works for visitors and crew is decided by the game's own small model
(`src/works.ts`), because a scanner knows what is dangerous, not what is needed.

Status: all 8 scenes are playable.

| Scene | What goes wrong on the lot | On a real server | Judged by |
| --- | --- | --- | --- |
| 1 The archive door | a door nobody looked at | database port published to everyone | EXP001 |
| 2 Too many locks | every door bricked up | closing every port closes the site too | EXP001 |
| 3 The back door | a door propped open for work | debugger port left published | EXP001 |
| 4 The factory key | a lock that opens with the key it shipped with | default database password | EXP004 |
| 5 The guard never saw it | a guard at the wrong gate | Docker publishes past UFW | EXP101, EXP102 |
| 6 The long way round | a stage that walks out to the street | app reaches its database through the host address | EXP001 |
| 7 Not what the sheet says | the set was changed by hand | running containers differ from the compose file | EXP103, EXP101, EXP102 |
| 8 The master key | one building holds every key | Docker socket mounted into a container | EXP001, EXP004, EXP005 |

Scenes 5 and 7 are judged on the running server, not on the file alone. For those the game writes what an
admin would collect there (`ss`, `docker inspect`, `ufw status`, `iptables-save`) from the scene
(`src/server.ts`) and hands it to exposure's audit, exactly as real command output would be.

## Run

exposure is installed from its GitHub tag, so `bun install` is all the setup there is.

```sh
bun install
bun run dev        # http://localhost:4310
bun test
bun run typecheck
bun run build      # static site in dist/, no server needed
```

## Layout

- `src/model.ts`: the lot, its doors, locks, links and moves (the single source of truth)
- `src/compose.ts`: writes the lot as a compose file
- `src/server.ts`: writes the lot as the command output of a running server
- `src/judge.ts`: exposure decides "secure", `src/works.ts` decides "works"
- `src/exposure.ts`: the only file that imports from exposure
- `src/levels/`: one file per scene
- `web/`: the scene and the call sheet
- `test/`: every scene must start unsolved, be solvable, and have its par equal to the fewest moves

`http://localhost:4310/?scene=5` opens a scene directly while developing.
