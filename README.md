# Backlot

[![pages](https://github.com/karamanburak/backlot/actions/workflows/pages.yml/badge.svg)](https://github.com/karamanburak/backlot/actions/workflows/pages.yml)
[![license: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**A puzzle about open doors on a film studio lot. Visitors must get in, strangers must not.**

**[Play it in the browser](https://karamanburak.github.io/backlot/)**: eight scenes, a few minutes each, no install
and no account. It also works on a phone.

![Scene 5: the guard is told to keep everyone away from the archive, and a stranger walks in anyway](docs/scene5.gif)

## What it is

Every scene is a real Docker Compose file, drawn as a studio lot at night. A stage is a service, a door is a
published port, a lock is a password and the guard at the main gate is the firewall. You change who each door
is for, call "roll camera", and watch who gets in.

The scene and the call sheet (the clipboard on the director's chair) are two drawings of the same state. The
call sheet shows the compose file your moves have written, and what a scanner says about it.

That scanner is [exposure](https://github.com/karamanburak/exposure), the same code that runs in a pull request
or against a server. It runs in the page and its findings are the security verdict: a scene is only secure when
exposure has nothing left to report. Whether the lot still works for visitors and crew is decided by the game's
own small model (`src/works.ts`), because a scanner knows what is dangerous, not what is needed.

## How to play

- Click a door, a lock or the guard and pick what should happen there.
- Press **Roll camera** to play the take. Visitors, the crew and a stranger all try their luck.
- The goals in the corner are ticked or crossed after each take. All ticked is a wrap.
- Three stars for wrapping a scene within its par, the fewest moves it can be done in. Extra moves cost stars.
- Stuck, or curious what a move really did? Pick up the call sheet.

## The scenes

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

The rule ids are exposure's; its [README](https://github.com/karamanburak/exposure#rules) says what each one finds.

Scenes 5 and 7 are judged on the running server, not on the file alone. For those the game writes what an
admin would collect there (`ss`, `docker inspect`, `ufw status`, `iptables-save`) from the scene
(`src/server.ts`) and hands it to exposure's audit, exactly as real command output would be.

Scene 5 is the one the game was built around. The longer version, with the firewall rules behind it, is in
[I told UFW to deny port 5432. The port stayed open.](https://blog.karamanburak.com/posts/ufw-deny-port-stayed-open)

## Run it yourself

Requires [Bun](https://bun.sh). exposure is installed from its GitHub tag, so `bun install` is all the setup
there is.

```sh
git clone https://github.com/karamanburak/backlot.git
cd backlot
bun install
bun run dev        # http://localhost:4310
bun test
bun run typecheck
bun run build      # static site in dist/, no server needed
```

`http://localhost:4310/?scene=5` opens a scene directly while developing.

Every push to `main` runs the typecheck and the tests, builds the static site and publishes it to GitHub Pages
(`.github/workflows/pages.yml`).

## How it is built

- `src/model.ts`: the lot, its doors, locks, links and moves (the single source of truth)
- `src/compose.ts`: writes the lot as a compose file
- `src/server.ts`: writes the lot as the command output of a running server
- `src/judge.ts`: exposure decides "secure", `src/works.ts` decides "works"
- `src/exposure.ts`: the only file that imports from exposure
- `src/levels/`: one file per scene
- `web/`: the scene and the call sheet
- `test/`: every scene must start unsolved, be solvable, and have its par equal to the fewest moves

No framework and no game engine: the scene is one SVG drawn by `web/app.ts`, the sounds are synthesised in the
browser, and the only runtime dependency is exposure.

## License

[MIT](LICENSE)
