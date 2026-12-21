# AGENTS.md

Guide for coding agents working in this repository. The README and the pages in `docs/` say what devbox does for the person who runs it. This file says how the repo is put together and what not to break.

## What this is

devbox is an open-source platform for running coding agents on machines you own: one install on each machine, and one control plane, the hub, for all of them. People host it themselves. T3 Code is one of the apps in `--apps`, as `t3`, and a new machine gets it only when `--apps` names it. It is a Turborepo workspace on Bun with one lockfile.

The docs' [Words](docs/README.md#words) section names the nine things devbox is made of: hub, machine, daemon, provider, agent, app, tool, skill and run. Text a person reads, on the page, in the command line, in the README and in the docs, uses those words. `spoke` and `devboxd` are the names of the two daemon programs, so they appear only where someone has to type or read that exact name.

## Repo map

```
packages/cli/            The `devbox` command, on Bun and Effect
  src/cli.ts             Entry. Every command is registered here
  src/machine/           `up`, `serve`, `update`, `link`: what sets up one machine
  src/hub/               `hub`: the API behind the page, the Cloudflare client, tunnels
  src/hub/worker.ts      The hub as a Cloudflare Worker and its one Durable Object
  src/backup/            `backup`: agent memory to a restic repository
  src/migrate/           `migrate`: moves T3 Code's threads and Claude's files between paths
  shell/                 zsh and Starship files that `up` links into a home directory
  instructions/          The author's AGENTS.md, which Claude homes set up by an older devbox still link to. Nothing new links here
  test/                  bun:test for all three packages, one file per feature, with a fake machine in test/support
packages/daemon/         `spoke`: what each machine answers the hub with, and the signed actions it takes
  src/main.ts            `devboxd`, the daemon that will replace the spoke, compiled to dist/devboxd
  src/host/              What devboxd reads of the machine: disks, swap, processes, services, ports, updates
packages/machine/        What both of those are built on: the `Host` service, a machine's settings and apps,
                         and what a spoke and a hub say to each other
apps/hub/                The hub page, a Next.js app that exports static files
  app/ components/ lib/  The page, its parts, and the code with no React in it
  test/                  bun:test for lib/
apps/site/               The project's site, a Next.js app that exports static files to apps/site/out.
                         Every list and command it shows comes from the README or docs/, and its tests fail when they part
docs/                    One page per subject, and an index with the words devbox uses. The README is only the way in,
                         so a flag, path or request is described here
scripts/                 Start scripts for hosted boxes (Upstash Box, instabox)
.changeset/              What each pull request changed for a devboxd user, until `bun run version` turns it into a release
install.sh               What a machine runs to install or update devbox
daemon.sh                What a machine runs, as root, to install devboxd as a system service
wrangler.jsonc           The Worker that Workers Builds deploys from this repo
```

## Commands

```sh
bun install          # every package
bun run dev          # the hub on port 3780, its page on port 3790 and the site on port 3800
bun run check        # lint and format, for the whole repo
bun run fix          # format, and fix what a tool can
bun run typecheck
bun run test
bun run build        # packages/cli/dist/devbox, packages/daemon/dist/devboxd, apps/hub/out and apps/site/out
bun run dev:worker   # the hub as a Worker, in local workerd on port 8787
bun run smoke:worker # drives that Worker end to end, after bun run build
bun run smoke:daemon # installs devboxd as root against that Worker; skips without passwordless sudo
```

Changesets holds devboxd's version. A pull request that changes `packages/daemon` or `packages/machine` adds a changeset with `bun changeset`, which asks what changed and writes it to `.changeset/`. Name `@devbox/daemon` in it, since that is the package a release versions. When nothing in it reaches a devboxd user, `bun changeset add --empty` says so. CI's `Changeset` job fails a pull request that has neither.

To release, run `bun run version` on a branch and open the result as a pull request. It moves the version in `packages/daemon/package.json` and writes the notes to `packages/daemon/CHANGELOG.md`. Merging it runs the `Release devboxd` workflow, which publishes that version as `devboxd-v<version>` with those notes. It publishes a version once, so nobody pushes a tag by hand. `gh workflow run release.yml -f dry_run=true` builds and checks whatever version package.json holds, and publishes nothing.

`typecheck`, `test` and `build` run through `turbo`. Add `-- --filter devbox`, `-- --filter hub` or `-- --filter site` for one package. `check` and `fix` run Ultracite once for the repo. All four of `check`, `typecheck`, `test` and `build` must pass before a change is done.

## Rules

- **The repo is public.** No real hostname, tailnet name, IP address, environment id, URL or token goes into any file. Write `edge-7`, `tail1234.ts.net`, `example.com`. The page's lint forbids IP literals, so write `tailscale-ip-21` there.
- **Never print or log a secret.** Tokens, keys and pairing links stay out of logs, snapshots, error messages and tests. Tests use made-up values.
- **Do not run `devbox up` to try a change.** It installs software and writes systemd units on the machine it runs on. Tests drive it against the fake machine in `packages/cli/test/support`.
- **Do not run `daemon.sh` or `devboxd enroll` on your own machine to try a change.** They install a service that runs as root. Tests drive `enroll` against the fake machine, and CI's `Daemon / ubuntu-latest` job runs `bun run smoke:daemon --require`, which installs it with real `sudo` and systemd on a throwaway runner and uninstalls it.
- **No machine loses T3 Code by accident.** A machine that has T3 Code keeps it until a person leaves `t3` out: one from before T3 Code was one of the apps (its package under `<data>`, no `t3` in `installed-apps.json`), and one that got it as the default before there was none (`t3` in `installed-apps.json`, no `apps.json`). `decideApps` in `packages/machine/src/apps.ts` holds that rule, and both `up` and the spoke's and devboxd's `chosen` use it through `chosenApps`. Only a `devbox up` whose `--apps` leaves out `t3` removes T3 Code, and that ends every agent session on the machine. The start scripts in `scripts/` name `t3` while a box has saved no apps, since their boxes are there to run T3 Code.
- **Leave T3's files to T3.** On a systemd user box without `--public-url`, T3 runs as its own `t3code.service`. T3 rewrites that unit on update and owns `<base dir>/service.env`, so devbox changes only its drop-in, `t3code.service.d/devbox.conf`. The fake `t3 service install` in `test/support/host.ts` models what the real one does; keep it in step.
- **Do not deploy the Worker by hand.** Workers Builds deploys it from GitHub. Run `npx wrangler deploy --dry-run` to check a bundle.
- **Never call a real service from a test.** Cloudflare, Tailscale, T3 Code and skills.sh are each replaced by a fake.
- **One lint config covers both apps.** `oxlint.config.ts` at the root is Ultracite, which is strict. `bun run fix` formats and fixes what a tool can. The CLI is exempt from the rules that misread Effect code, and each exemption gives its reason in that file. Do not turn off another rule to let a finding through.
- **Packages import one way.** `packages/machine` imports neither of the others, `packages/daemon` imports only `packages/machine`, and `packages/cli` imports both. Each lists the files others may import under `exports` in its `package.json`. The spoke's unit and the hub's restart when the git tree of `packages` changes, so code they run belongs under it.
- **Before building or changing the page, read `DESIGN.md`.** It holds the design rules a person corrected the page into, each with its reason.
- **The CLI follows Effect's style**: services, `Schema` at every boundary, the `Host` service for everything that touches the machine.
- **Tests assert what a user or caller can observe**, not how the code gets there.
- **`/mcp` only reads.** `HUB_READ_TOKEN` opens it and nothing under `/api/`, and no GitHub session opens it. The tools in `packages/cli/src/hub/mcp-tools.ts` reach a machine through `Reading.journal` alone. Give them no general relay, and no tool that changes something.
- **A trusted hub can install devbox on another machine, and name any skill on GitHub.** A hub a machine trusts can make that machine ssh to a host the hub names and run devbox's installer there, and name any GitHub skill for that machine, or the one it installs, to add, and nothing else. A skill is instructions that an agent with full access follows. The patterns in `packages/machine/src/fields.ts` keep shell words and ssh options out of the install, and `SKILL_REF` keeps shell words out of `npx skills`. The hub and the spoke check every one, and the page's `lib/recipe.ts` the ones its command uses. Loosen none without a test in `spoke-install.test.ts`, and keep the join code off every command line, run record and log.
- **devboxd runs nothing as the workspace user on a hub's say.** It checks a hub's signature itself, and reaches that user's side only over `workspace.sock`, where the agent, which already runs as that user, does the work. Only `devboxd enroll`, which a person runs as root, starts a command as that user.
- **A change to devboxd carries a changeset.** devboxd runs as root on every machine that installs it, so each release says what changed before anyone runs it. Anything under `packages/daemon` or `packages/machine` is part of devboxd. Write the changeset for the person who runs devboxd, not for the code.

## Paths that machines depend on

A machine that has devbox installed holds these paths. Moving one breaks every such machine until it runs `install.sh` again, so treat a move as a change to a public interface.

| Path | Who holds it |
| --- | --- |
| `install.sh` | The install command in the README, and both scripts in `scripts/` |
| `packages/cli/src/cli.ts` | The `devbox` wrapper in `~/.local/bin` and every systemd unit |
| `packages/cli/shell/*` | The `source` line in `~/.zshenv`, `~/.zprofile` and `~/.zshrc`, and the link from `~/.config/starship.toml` |
| `packages/cli/instructions/AGENTS.md` | Links named `CLAUDE.md` in Claude homes an older devbox set up. A home set up now links to `<data>/.config/devbox/AGENTS.md`, which the person writes |
| `apps/hub/out` | `devbox hub`, which serves the built page from there, and the Worker's static assets |
| `wrangler.jsonc` | Workers Builds, which reads it from the repo root and deploys the Worker named in it |
| `scripts/upstash-start.sh` | The Init Command pasted into the Upstash Console |
| `scripts/instabox-setup.sh` | The setup command in `docs/hosted-boxes.md` |
| `daemon.sh` | The daemon's install command in `docs/daemon.md` |
| `devboxd-linux-x64`, `devboxd-linux-arm64`, `SHA256SUMS` in the latest release | `daemon.sh`, which downloads them by these names. `.github/workflows/release.yml` makes them when a version with notes in `packages/daemon/CHANGELOG.md` reaches main, and tags the release `devboxd-v<version>` |

`devbox up` replaces a link whose target is gone and rewrites the `source` line it wrote, so a moved file under `shell/` heals on the next `up`. Nothing heals the other rows.
