# A daemon installed as root

devbox's per-machine agent becomes `devboxd`, one compiled binary that systemd runs as root, installed with one command, the way ServerOS installs `serverosd`. The hub page is rebuilt around what it reports. Setting up a dev machine (`devbox up`: T3 Code, agents, skills, apps, shell) stays, as a workspace that sits on top of the daemon and runs as a named user.

This file is the checklist. One section is one pull request. An owner ticks a box when the evidence exists, and a reviewer reads the evidence.

## Decisions

Made by the owner on 9 December 2026:

- **What a hub may ask root to do** is a short fixed list: restart a service, reboot, install security updates, read a unit's journal. No terminal, no file writes, no firewall. Everything `devbox up` does still runs as the login user.
- **The dev side stays**, as a layer on the daemon. The daemon installs alone on any server. A dev machine also names a workspace user, and the daemon runs `devbox up` as that user. No machine loses T3 Code.
- **Linux with systemd first**, macOS (a LaunchDaemon) after.

Made while grounding the plan, from the code and from ServerOS's install script and source:

- **The daemon is a compiled binary in `/usr/local/bin`**, owned by root. Root never runs code from a directory a user can write, so it does not run from the `~/.devbox` checkout.
- **Settings live in `/etc/devbox`, state in `/var/lib/devbox`, a record of every root action in `/var/log/devbox`.** Nothing the daemon needs is under a home directory.
- **The daemon only dials out.** It opens no port. Both hubs take the same socket.
- **The list of root actions a machine allows is on the machine**, in a root-owned file. A hub can ask for less than the list, never more.
- **The inventory does not ride in the report.** The Worker keeps a machine's latest report in its socket's attachment, capped at 16 KB (`MAX_ATTACHMENT_BYTES` in `packages/machine/src/wire.ts`). Units, processes and ports do not fit, so they travel in their own frame and the Durable Object stores them.
- **No design panel was run** for the paths or the wire. The paths follow the Filesystem Hierarchy Standard and ServerOS's layout, and every new field on the wire is optional.

## Done means

On a Linux machine with systemd and no devbox, one `curl … | DEVBOX_JOIN=<code> sudo --preserve-env=DEVBOX_JOIN sh` command leaves:

- `devboxd.service` active, its main process running as uid 0, its binary `root:root 0755` in `/usr/local/bin`.
- The machine on the hub page within two minutes, with every mounted disk, its busiest processes, its system services, its listening ports and its pending updates.
- A signed `restart-unit` from the hub restarting that unit, an unsigned one refused, and one the machine's own list leaves out refused.
- With a workspace user named, **Apply** on the page running `devbox up` as that user. Every file it writes belongs to that user.
- `sudo devboxd uninstall` leaving none of the paths above.

CI proves the first, third and fifth on `ubuntu-latest` on every push, with real `sudo` and real systemd.

## Order

```
D1 report carries a host ──► D2 devboxd reads the machine ──► D3 install as root ──┬─► D4 workspace ──► D8 macOS ──┐
                         │                                                        ├─► D5 root actions            ├─► D9 delete the spoke
                         │                                                        └─► D7 one socket for both hubs ┘
D6a look ────────────────┴─► D6b machine page ──► D6c machines list and Add a machine
```

- D1, D2, D3 land in that order. Each branches from the one before.
- D4, D5 and D7 each branch from D3 and touch different files, so they can run side by side.
- D6a branches from trunk. D6b and D6c need D1's shape and D6a's tokens.
- D6b, D6c, D4 and D5 change what a person does on the page. Each waits for the owner's review before it merges.
- Every merge deploys the Worker through Workers Builds, so every merge is the owner's call.

During D1 to D8 the hub takes both the spoke's report and the daemon's. One function at the hub's boundary turns a spoke's report into the new shape. D9 deletes it.

## D1. A report that carries a host

- [ ] Depends on: trunk.
- [ ] Files: `packages/machine/src/inventory.ts` (new; `host.ts` is the `Host` service), `wire.ts`, `snapshot.ts`; `packages/cli/src/hub/worker.ts`, `sample.ts`, `api.ts`; `apps/hub/lib/machines.ts`, `apps/hub/dev/fake-hub.ts`; tests beside each.
- [ ] Builds: the shape of a host (`Host`: every disk, swap, processes, system services, listening ports, updates, and whether the daemon is root), a second frame from machine to hub that carries it, and a place in the Durable Object that keeps the latest one for each machine. `/api/machines` serves it as `host` on a machine, with the time the hub received it.
- [ ] Result: nothing on the page changes. A machine whose agent sent no inventory has no `host`. The on-machine hub serves none until D7, since it has no socket to receive one on.
- [ ] Unit: a host larger than 16 KB is kept and served whole; one over the cap is refused, not truncated into nonsense; a machine that is forgotten loses its host; an offline machine keeps its last one with its time.
- [ ] Live: `bun run smoke:worker` sends an inventory over the socket from a real process and reads it back from `/api/machines`, then closes the socket and reads it again.
- [ ] Perf: the bytes the Durable Object stores for one machine's inventory. Trunk stores none, so there is no baseline. Fails above 256 KB.

## D2. `devboxd` reads the whole machine

- [ ] Depends on: D1.
- [ ] Files: `packages/daemon/src/main.ts` (new entry), `packages/daemon/src/host/*.ts` (new), `packages/daemon/package.json` (a `build` that compiles `dist/devboxd`), `packages/machine/src/inventory.ts`; `packages/cli/test/daemon-*.test.ts`, `test/support/host.ts`.
- [ ] Builds: `devboxd run`, which sends the report every minute and the inventory right after it, so a machine's processes are one minute fresh. It sends the busiest processes only, not all of them, the lowest 300 listening ports and the largest 64 disks: the hub passes over a host frame over 256 KB, and 4,000 processes come to about 360 KB. It reads disks from the mount table, swap from `/proc/meminfo`, processes from `/proc/<pid>`, services from `systemctl`, ports from `ss`, and updates from the package manager. Each read goes through the `Host` service.
- [ ] Result: run by hand without root, it reports what that user can read and says it is not root.
- [ ] Unit: each reader against the fake machine, including a machine with no `systemctl`, no `ss`, and a package manager it does not know.
- [ ] Live: `./packages/daemon/dist/devboxd run` against `bun run dev:worker`, then `/api/machines` shows this machine's real disks and services.
- [ ] Perf: resident memory and CPU of `devboxd run` over three minutes, against the spoke measured the same way. Fails above 150 MB or above 1% of one core on average. Measured on 9 December 2026: 53 MB and 0.55% for `devboxd`, 107 MB and 0.67% for the spoke.

## D3. Install as root with one command

- [ ] Depends on: D2.
- [ ] Files: `daemon.sh` (new, a path machines depend on, so it joins the table in `AGENTS.md`), `packages/daemon/src/enroll.ts`, `unit.ts`, `uninstall.ts` (new), `.github/workflows/release.yml` (new), `.github/workflows/ci.yml` (a `Daemon / ubuntu-latest` job), `packages/cli/test/daemon-smoke.ts` (new), `README.md`, `AGENTS.md`.
- [ ] Builds: `devboxd enroll`, which trades a join code for a token, writes `/etc/devbox/daemon.json` (`0600`), and writes and enables `devboxd.service` with no `User=`. It leaves a machine's spoke alone, so until D4 a machine that has one enrolls its daemon under another name. `devboxd disconnect` and `devboxd uninstall`. A release workflow that builds `linux-x64` and `linux-arm64` with `SHA256SUMS`. `daemon.sh`, which checks for Linux, systemd and root, downloads the binary, checks its sum, installs it and runs `enroll`.
- [ ] Result: one command installs the daemon. The join code never reaches a log, a run record or the unit file.
- [ ] Unit: the unit text, the file modes, a second `enroll` that changes nothing, an `uninstall` after a half-finished `enroll`.
- [ ] Live: the CI job installs with real `sudo` against a local Worker and asserts the first and fifth lines of "Done means".
- [ ] Perf: seconds from the command to the machine showing on `/api/machines`. Fails above 120.

## D4. The workspace

- [ ] Depends on: D3. Waits for the owner's review.
- [ ] Files: `packages/daemon/src/workspace.ts` (new), `spoke.ts` (the actions move behind a table of `{ op, as }`), `packages/cli/src/machine/plan.ts`, `up.ts`; `packages/machine/src/apps.ts` stays as it is.
- [ ] Builds: `workspace: { user }` in `daemon.json`. `update`, `apply`, `pair`, `install`, `tunnel`, `log` and `board` run as that user through `runuser`. `devbox up` stops writing `devbox-spoke.service`.
- [ ] Result: a machine with no workspace shows no Workspace tab. A machine that had T3 Code keeps it.
- [ ] Unit: `chosenApps` still decides; an action with no workspace user is refused with a reason.
- [ ] Live: in CI, **Apply** leaves files owned by the workspace user and a `devbox up` process whose uid is that user's.
- [ ] Perf: none. It adds no loop.

## D5. What a hub may ask root to do

- [ ] Depends on: D3. Waits for the owner's review.
- [ ] Files: `packages/daemon/src/ops.ts` (new), `packages/machine/src/fields.ts`, `signed.ts`; `packages/cli/src/hub/api.ts`; `packages/cli/test/daemon-ops.test.ts`.
- [ ] Builds: `restart-unit`, `reboot`, `updates` (security only) and `journal` (read). Each is written to `/var/log/devbox/actions.log` before it runs. `daemon.json` lists the ones this machine allows, and `daemon.sh --observe` installs with none.
- [ ] Result: the same signature and nonce as today guard every one.
- [ ] Unit: a unit name with a shell word or an option in it is refused; an op the machine's list leaves out is refused; nothing runs before its line is in the log.
- [ ] Live: in CI, a signed `restart-unit` moves a test unit's `ActiveEnterTimestamp`, and an unsigned one answers 401.
- [ ] Perf: none.

## D6a. The look

- [ ] Depends on: trunk.
- [ ] Builds: the page's tokens and frame measured against Rex and the Vercel dashboard in a browser, before any is changed.
- [ ] Live: screenshots at 1280 px and 390 px, light and dark, beside the references.

## D6b. A machine's page

- [ ] Depends on: D1, D6a. Waits for the owner's review.
- [ ] Builds: tabs Overview, Services, Processes, Network, Updates, Logs, Workspace, Activity. Overview keeps the headline numbers, the last 30 days and the outages.
- [ ] Live: every tab against the fake hub, for a machine with a host, one without, and one offline.

## D6c. The machines list, and adding a machine

- [ ] Depends on: D6b. Waits for the owner's review.
- [ ] Builds: usage for CPU, memory and disk, load and last seen in each row, with filters for saturated, elevated and stopped reporting. Add a machine shows the one command.
- [ ] Live: the command the page shows, pasted into the CI job from D3.

## D7. One socket for both hubs

- [ ] Depends on: D3.
- [ ] Builds: the on-machine hub takes the socket the Worker takes. Polling `GET /api/spoke` over the tailnet is deleted.
- [ ] Live: a daemon and an on-machine hub on one machine.

## D8. macOS

- [ ] Depends on: D4.
- [ ] Builds: a LaunchDaemon, the readers that have no `/proc`, and `darwin` builds in the release.
- [ ] Live: on a Mac. This cannot be driven from a Linux machine, so the owner or a macOS CI job runs it.

## D9. Delete the spoke

- [ ] Depends on: D7, D8.
- [ ] Builds: nothing. Deletes `devbox spoke`, `up --spoke`, the unit it wrote, the function that reads a spoke's report, and their tests and README sections.

## Found while building

- **D3**: the daemon's hint for a refused token still says to save one by hand. Point it at `devboxd enroll`. Reading a disk's bytes blocks the daemon's one thread, so a hung network mount would freeze it. Give that read a time limit before the daemon runs as root on real servers.
- **D4**: a new join code for a name cancels the token that name holds. Enrolling a daemon under its spoke's name cuts the spoke off, and `enroll` does not stop `devbox-spoke.service`. The workspace takes over the spoke's name and stops its unit.
- **D4, D5**: the hub turns a refusal it does not know into a 502 (`spokeReply` in `packages/cli/src/hub/act.ts`). Each new refusal needs an entry in `KNOWN_REFUSALS`, or the page never shows the reason.
- **D7**: the Worker replaces the name a machine reports with the one it enrolled as, so `name` in `daemon.json` matters only to the on-machine hub.
- **D6c**: the page's command for adding a machine (`apps/hub/lib/recipe.ts`) does not offer `daemon.sh` yet.
- **D8**: `daemon.sh` refuses anything but Linux.
- **Releases**: `daemon.sh` downloads from the repo's latest release, so a release of anything but `devboxd` breaks every install until the next one.
- **D9**: `kindHere` lives in `spoke.ts` and `rosterOf` in `report.ts`. Move them before deleting the spoke.

## Not proven yet

- The release workflow. It runs only on a `devboxd-v*` tag, and none exists. Until one does, `daemon.sh` installs only with `--binary`.
- Whether `devboxd` stays near 53 MB over days as a root service. Three minutes is all that was measured. The binary is 109 MB on disk, nearly all of it the Bun runtime.
- The live boxes of D3 to D5 run in CI. On the owner's own machines they need `sudo`.
