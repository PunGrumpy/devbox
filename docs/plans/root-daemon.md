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
- [ ] Files: `packages/daemon/src/ops.ts` (new, the table), `answer.ts` (new, devboxd's answer to each frame), `action-log.ts` (new, the checked write), `enroll.ts` (`--ops`, the log's directory), `main.ts`, `host/services.ts` (`propertiesOf`, shared with `units.ts`); `packages/machine/src/fields.ts` (`Unit`, `restartOf`, `journalReadOf`), `signed.ts` (`ROOT_OPS` and every refusal's words), `daemon-config.ts`, `inventory.ts` (`ops`), `unit-names.ts`; `packages/cli/src/hub/act.ts` (routes, checks before signing, `KNOWN_REFUSALS`), `ask.ts`; `packages/cli/test/daemon-ops.test.ts` (new), `daemon-smoke.ts`, `worker-smoke.ts`; `README.md`.
- [ ] Builds: `OPS` in `ops.ts`, the whole of what a hub may ask root to do, each entry its parameters' parser, who it runs as (`"root"`) and what it runs, all by argv. `restart-unit { unit }` restarts a service that has a running process, or one that failed. devboxd reads `systemctl show --property=ActiveState,SubState,Type -- <unit>` within 3 s, by key, whatever order the lines come in, and `restartVerdict` in `ops.ts` decides from that alone, with the table `RESTARTABLE`. For any type but `oneshot`: `active` with `running` gets `systemctl try-restart -- <unit>`; `activating` with `auto-restart`, a service systemd waits to start again after it crashed, gets `try-restart` too; and `failed`, in any sub-state, gets `systemctl restart -- <unit>`, the one case that starts a unit. `try-restart` never starts a stopped unit. Everything else answers 409 and runs nothing: `Type=oneshot` in any state, with a reason of its own; `active` with `exited`, of any type, which is any unit with `RemainAfterExit=yes` once its command ended, as `rc-local.service` (`Type=forking`) is once a machine's `/etc/rc.local` has run without error at boot, and whose restart would run that command again as root (had it failed, the unit is `failed` and gets `restart`); `reloading`; `activating` in any other sub-state, `start`, `start-pre` and `auto-restart-queued` among them; `deactivating`; `inactive`, which is also what systemd says of a unit it does not know, with an empty `Type=`; and any of the three missing, or not one word of lowercase letters and hyphens. A failed unit of any type but oneshot is started again, and that includes a failed job a timer started. The action log's `answered` line says the state, sub-state and type devboxd read. A restart reaches more than the one unit, in both directions: systemd starts the stopped units the service's own unit files name in `Wants=`, `Upholds=`, `Requires=` and `BindsTo=`, and restarts every active unit that names this one in `Requires=`, `Requisite=`, `BindsTo=` or `PartOf=`. Active there includes a oneshot or a `RemainAfterExit=yes` unit that has exited, so systemd runs that unit's commands again as root, though devboxd refuses a restart of that same unit by name. devboxd does not pass `--job-mode=ignore-requirements`: systemd documents it as a debugging mode. A restart systemctl does not finish in 25 s answers 504, which says systemd may still be at it. `reboot` answers 202, then runs `systemctl reboot` 2 s later. `updates` starts `unattended-upgrade` on apt, refused when it is missing, or `dnf -y upgrade --security`, in the transient unit `devbox-updates.service`, answers 202 at once, and reads that unit's `ActiveState` with the same `systemctl show`: it starts only when the unit is inactive or failed, refuses with 409 in any other state, and with 502 when systemctl says no state in 3 s. `journal { unit, lines }` runs `journalctl -u <unit> -n <lines> --no-pager -o short-iso`, `lines` 1 to 500, and answers the newest lines that fit in a socket frame, each at most 1,000 characters, with `cut` when it left any out. `daemon.json` `ops` lists what the machine allows, none by default, and `devboxd enroll --ops a,b` writes it, refusing a name the table does not hold. `devboxd run` loads a `daemon.json` whose `ops` names one this build lacks, allows only the names its table holds, and says once at start which it ignored. `daemon.sh` passes `--ops` on to `enroll`, as it does every argument but its own. The inventory carries `ops`, so `/api/machines` serves `host.ops`. The Worker hub takes `POST /api/machines/<name>/restart-unit` (`{"unit": …}`), `POST …/reboot`, `POST …/updates` and `GET …/journal?unit=…&lines=…`, checks a unit and lines with the patterns devboxd uses before it signs, and tells the page every refusal below in its own words.
- [ ] Result: the same signature and nonce as the spoke's guard every op. A line goes to `/var/log/devbox/actions.log` (`0600`, directory `0700`) before an op runs, with the time, the op, its parameters and the fingerprint of the key that signed it, and another with how it went. A request it cannot log runs nothing. A refusal after a good signature is logged too. No token, join code or journal text is written there. `enroll` makes `/var/log/devbox`, or sets it back, right after it checks it runs as root with systemd and before it trades a code or writes a setting, so an enroll that cannot keep the log changes nothing devboxd reads. `/var/log` is `root:syslog 0775` on Ubuntu, so anyone in `syslog` can put something of theirs at `/var/log/devbox` and make every op refuse. That fails closed: nothing runs until root removes it. Every write opens the directory with `O_NOFOLLOW`, refuses it unless it is a directory devboxd's user owns, and sets it back to `0700`. It then opens the log inside that open directory, through `/proc/self/fd`, with `O_NOFOLLOW`; on Linux it never falls back to the log's path, so without `/proc/self/fd` the write fails and the op is refused, refuses it unless it is a regular file devboxd's user owns under one name, and sets it back to `0600`. A link at either path, or another owner, is the 500 that runs nothing. The span from the `asked` line through the `answered` line cannot be interrupted, so an op whose socket drops while it runs, as a restart of `tailscaled.service` does, still writes how it went.
- [ ] Refusals, as devboxd gives them and as the page gets them:

  | devboxd | Why | Page |
  | --- | --- | --- |
  | 401 `the request is not signed` | no signature | 502 `<name> did not take this hub's signature. Check that its clock is right, then try again.` |
  | 401 `the signature does not match`, `the body is not a signed request`, `the request is too old or too new`, `this spoke did not hand out that nonce, or already took it`, `the challenge is too old` | `verifyRequest` | the same 502 |
  | 403 `this spoke does not trust that key` | a key not in `trust`, or `trust` empty | 403 `<name> does not trust this hub's key. Root on <name> trusts it with devboxd enroll --trust.` |
  | 413 `a signed request is not that long` | body over 4 KiB, checked before any signature | 502 `<name> did not …` (the hub never sends one) |
  | 404 `devboxd does not do <op>` | not in the table | 404 `<name>'s devboxd does not do <op>.` |
  | 403 `this machine does not allow <op>` | not in `ops` | 403 `<name> does not allow <op>. Root on <name> allows it with devboxd enroll --ops.` |
  | 400 `a unit is a name that ends in .service, of letters, digits and @ _ . : -, starting with a letter or digit` | `Unit` | 400, the same words as a sentence |
  | 400 `restarting devboxd.service would cut off devboxd's answer, so a hub cannot ask for it` | its own unit | 400, the same |
  | 400 `restarting devbox-updates.service would stop the security updates it runs, so a hub cannot ask for it` | the updates' unit, which only `updates` starts | 400, the same |
  | 409 `devboxd does not see <unit> running a process or failed, and it restarts only a service that runs one or that failed` | not `Type=oneshot`, and neither `active (running)`, `activating (auto-restart)` nor `failed`: `active (exited)`, starting, reloading, stopping, stopped, unknown to systemd, or systemctl said no state, sub-state or type in 3 s | 409 `devboxd on <name> does not see that unit running a process or failed, and it restarts only a service that runs one or that failed. To run it again, restart it on <name> yourself.` |
  | 409 `<unit> is a one-off job, Type=oneshot, and a hub restarts services and runs no one-off jobs` | `Type=oneshot`, in any state | 409 `<name> runs that unit as a one-off job, and a hub restarts services and runs no one-off jobs. If it should run again, run it on <name> yourself.` |
  | 504 `systemctl did not finish the restart in time, and systemd may still be working on it` | `try-restart` or `restart` ran past 25 s | 504 `<name> did not finish restarting the unit in time, and systemd there may still be working on it. Read its journal before you try again.` |
  | 400 `a journal read asks for 1 to 500 lines` | `lines` | 400, the same |
  | 500 `devboxd could not write its action log, so it ran nothing` | log unwritable, or its directory or file is a link, owned by another user, or not what it should be | 500 `<name> could not write its action log, so it ran nothing.` |
  | 409 `security updates already run on this machine` | `devbox-updates.service` in any state but inactive or failed | 409 `<name> is already installing security updates. The journal of devbox-updates.service on it shows how they go.` |
  | 409 `unattended-upgrade is not installed, so devboxd installs no security updates here` | apt without it | 409 `<name> has no unattended-upgrade. Install the unattended-upgrades package there, then try again.` |
  | 409 `this machine has neither apt nor dnf, so devboxd installs no security updates here` | neither | 409 `<name> has neither apt nor dnf, so devboxd installs no security updates there.` |
  | 502 `systemctl could not restart that unit`, `journalctl could not read that unit's journal`, `systemd-run could not start the security updates` | the command failed; its first line of stderr goes to the log only | 502 `<name> did not restart the unit.`, `… gave no journal for that unit.`, `… did not start its security updates.` |
  | 502 `systemctl did not say whether security updates already run, so devboxd started none` | no state for `devbox-updates.service` in 3 s | 502 `<name> did not start its security updates.` |
  | a spoke's 400 `this spoke does not do that` | the name has no devboxd | 409 `<name> has no devboxd, which is what takes <op> from a hub. Install devboxd there with daemon.sh, then try again.` |

- [ ] Unit: `daemon-ops.test.ts` against the fake machine. A signed restart of an active unit runs exactly its state read and `systemctl try-restart -- <unit>`, after its line is in the log, and of a failed unit `systemctl restart -- <unit>`. `systemd-poweroff.service`, `systemd-reboot.service`, `systemd-halt.service`, `systemd-kexec.service`, `apt-daily-upgrade.service` and `modprobe@x.service`, which the fake does not know, so its systemctl shows them with an empty `Type=` and the log says it did not read their type, a stopped unit, and a unit whose state read fails, times out or says nothing get 409 and no `restart`, `try-restart` or `start`. A failed, an active (exited) and an activating oneshot get the oneshot's 409 and the same, and the log's `answered` line says the state, sub-state and type it read. An active (running) `simple` service runs exactly the read and `try-restart`, so does `user@1000.service` while it runs, an `activating (auto-restart)` unit gets `try-restart`, and a failed `notify` service gets `restart`. `rc-local.service`, `Type=forking` and active (exited), a `Type=simple` unit active (exited), and units `activating (start)`, `activating (start-pre)`, `activating (auto-restart-queued)`, `reloading (reload)`, `deactivating (stop-sigterm)` and `inactive (dead)` get 409 and run nothing. A read with no `Type` or `SubState` line, or an empty one, gets 409, and one with its lines in another order still restarts. Each row of `RESTARTABLE` is proved through the daemon, not by calling `restartVerdict`. A restart past its time limit gets 504. Unsigned, badly signed, untrusted, replayed, not allowed, not in the table (with its line in the log), a body over 4 KiB (413 with no signature, so before any check of one), and units `-f`, `--no-block`, `a b.service`, `../x.service`, `/etc/x.service`, `x.service;reboot`, `$(reboot).service`, `x.socket`, ``, `devboxd.service` and `devbox-updates.service` are refused and run nothing. An unwritable log runs nothing, and so does a log that is a link, which leaves its target as it was, and a log directory that is a link. A directory already there as `0755` ends `0700`, and a log as `0644` ends `0600`. An answer interrupted while its op runs still writes its `answered` line. `updates` refuses, and starts nothing, when its state read times out. 0, 501 and `1e2` lines are refused, and a journal over a frame comes back cut and says so. `updates` on apt with and without `unattended-upgrade`, on dnf, on neither, and a second while one runs. `reboot` answers before it runs. The hub refuses a bad unit or line count before it signs, and passes each refusal on with its status. `daemon-ops.test.ts` also has the hub refuse each of the four routes with 401 to a caller with no session or a made-up one. `daemon-enroll.test.ts`: `--ops nonsense` names the valid ops and spends no code; no `--ops` writes none; enroll makes the log's directory `0700`; an enroll that drops the trusted key while the log's directory is a link fails with `daemon.json` unchanged, and once the link is gone, writes it and restarts `devboxd.service`. `daemon-run.test.ts`: a `daemon.json` naming an op this build lacks runs, reports only the ops it does, and says the ignored name once. `hub-worker-host.test.ts`: `host.ops` is served, an op newer than the hub too.
- [ ] Live: `bun run smoke:worker`, without root, runs the compiled devboxd against the Worker in workerd with `ops: ["journal"]`: a reboot comes back 403 through the Worker, a journal read 500, since it cannot write `/var/log/devbox`, and `/api/machines` serves `host.ops`. CI's `Daemon / ubuntu-latest` job runs `bun run smoke:daemon --require`: it installs a throwaway `devbox-smoke-target.service`, which it starts, `devbox-smoke-stopped.service`, which it never starts, `devbox-smoke-oneshot.service`, `Type=oneshot` with `RemainAfterExit=yes` running `/bin/true`, which it starts once, and `devbox-smoke-exited.service`, `Type=simple` with `RemainAfterExit=yes` running `/bin/true`, which it starts and waits up to 10 s to read `SubState=exited`, installs devboxd with `--trust=<the local Worker's key> --ops restart-unit,journal`, and through the Worker's API a restart moves the running unit's `ActiveEnterTimestampMonotonic`, a restart of the stopped one answers 409 and leaves it inactive, a restart of the oneshot answers 409 and leaves its `ActiveEnterTimestampMonotonic` where it was, so does a restart of the active (exited) simple unit, a journal read returns its lines, and a reboot answers 403 with the machine still up. `actions.log` holds `asked` lines for the four restarts and the journal read, three 409 `answered` lines, a `refused` line for the reboot, modes `600` and `700`, and no secret or journal text. The four units are removed when the smoke ends, pass or fail. An unsigned request cannot be sent through the hub, which signs everything, so the unit tests alone prove 401.
- [ ] Perf: none.

## D6a. The look

- [x] Depends on: trunk.
- [x] Builds: the page's tokens and frame measured against Rex and the Vercel dashboard in a browser, before any is changed. Rex's ink, paper and dark text match the page's tokens already, so they stay. The Vercel dashboard needs a sign-in, so its frame was measured on Geist's public pages: a 64 px top bar, a content column of at most 1220 px, and tabs 50 px tall, 24 px apart, with a 2 px underline. The page took those three, at the `side` breakpoint and up; below it the 52 px bar stays. Type stays Rex's: 14 px tabs at weight 400, a 24 px name.
- [x] Live: screenshots at 1280 px and 390 px, light and dark, beside the references, kept outside the repo.

## D6b. A machine's page

- [x] Depends on: D1, D6a. Waits for the owner's review.
- [x] Builds: tabs Overview, Services, Processes, Network, Updates, Logs, Workspace, Activity, each at `#/machines/<name>/<tab>`; Logs carries its unit as `?unit=`. Setup is now Workspace, and `#/machines/<name>/setup` opens it. Overview keeps the headline numbers, the last 30 days and the outages, puts a failed service and a required reboot first, and adds a row of host numbers and every disk with swap. Services lists every system service failed first, with a search and a failed filter; Processes sorts by any column, busiest by CPU first; Network lists listening ports; Updates says what waits, what is for security, the reboot and when it looked. The page keeps `host.ops` and offers an op only where it lists it and the machine is online: Restart on a row devboxd would restart (`canRestart` in `apps/hub/lib/host.ts`), asking with the unit's name, and for `user@<uid>.service` that it ends every agent session T3 Code runs; Logs on every row; Install security updates on Updates; Reboot in the machine's menu. Every refusal shows the hub's sentence. Where the machine allows none, one line gives the `devboxd enroll --ops` command. A machine with no devboxd says so on each host tab and links the README's daemon section; an offline one says when its devboxd last sent what the page shows, and offers nothing.
- [x] Live: every tab against the fake hub, built, for edge-7 (host, every op), node-8 (host, no ops), build-2 (no devboxd) and lab-3 (offline with a host), at 1280 px and 390 px, light and dark. Restart answered once and was refused once as a one-off job; Logs asked for 500 lines came back cut at 300, where the fake hub cuts; Install security updates started and was then refused as already running; Reboot asked with the name and was taken.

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
- **D4, D5**: the hub turns a refusal it does not know into a 502 (`spokeReply` in `packages/cli/src/hub/act.ts`). Each new refusal needs an entry in `KNOWN_REFUSALS`, or the page never shows the reason. D5 added one for each of devboxd's, in the table under D5.
- **D4**: `Do` in `signed.ts` now holds the four root ops. The spoke's own map leaves them out, so it answers them as any action it does not know. devboxd keeps its own nonces in `answer.ts`, apart from the spoke's. The workspace's ops join `OPS` in `ops.ts` with `as: "workspace"`; `Op` allows only `"root"` today.
- **D5**: three rules in a row named kinds of unit to refuse, and each missed one. The first took any name, the second any state but stopped, and the third any type but `oneshot`. The third still let a hub run `rc-local.service` again, `Type=forking` with `RemainAfterExit=yes`, which is `active` with no process once booted, so `try-restart` runs `/etc/rc.local` again as root, and a `Type=simple` unit with `RemainAfterExit=yes` the same way. The rule now names what a hub may restart instead: a service with a running process, one systemd waits to start again after it crashed, and one that failed, as `ActiveState` and `SubState` say. What that still allows, and a reader may not expect: a machine that allows `restart-unit` lets a hub restart any service with a running process, whatever it is. `user@1000.service` runs while its user is logged in or lingers, so it is not a unit that gets 409, as this plan once said: its restart stops and starts every `systemctl --user` service of that user, which on a user box includes T3 Code's `t3code.service`, and so ends every agent session T3 runs. A failed unit of any type but oneshot is started again, a failed job a timer started included, and a `Type=simple` job a timer started is killed and started again while it runs. A restart also starts the stopped units the service's own unit files want, require or bind to, as `systemd-logind.service` wants `modprobe@drm.service`, and restarts the active units that require it, bind to it or are part of it, exited oneshots among them, whose commands then run again: a `compose.service` that is `Type=oneshot` and requires `docker.service` runs again when a hub restarts `docker.service`. Restarting `dbus.service` is allowed like any other, and a machine does not recover from it without a reboot. A service that stops between devboxd's read and its `try-restart` stays stopped, and the page is told it restarted. A `RemainAfterExit=yes` unit whose command ends between the read and the `try-restart` runs it again. Which units a machine lets a hub restart, by name, is a question for the owner. Anyone who can write in `/var/log` can make every op refuse by putting something of theirs at `/var/log/devbox`, which fails closed. A machine's 401 reaches the page as a 502, since the page takes a 401 for its own login. `updates` logs only that it started; how it went is the journal of `devbox-updates.service`, which a machine that allows `journal` can be asked for. The log line after a reboot is written only when `systemctl reboot` returns before the machine stops.
- **enroll**, already so on `main` and left for a follow-up: `enroll` writes `daemon.json` before the unit file, and restarts `devboxd.service` only when that run changed the token, `daemon.json` or the unit file. When a step after writing `daemon.json` fails while `devboxd.service` runs, the new settings sit on disk and the service keeps running on the old ones. A re-run heals it only when it still has something to change: a unit file it failed to write is written and the service restarted, and a service a failed `start` left stopped is started. After a failed `daemon-reload` or `enable`, or an enroll killed between writing `daemon.json` and the restart, a re-run with the same flags sees no change, and the service stays on the old settings until something else restarts it.
- **D6b**: the Logs tab reads `journal`, and says how many lines came of how many were asked when the answer is cut. `host.ops` is in the page's schema now.
- **D6b**: the page mirrors devboxd's restart rule in `apps/hub/lib/host.ts`, by hand, with a WARNING beside it. Nothing checks the two agree; a test across the packages, or the rule in a file both may import, would.
- **D6b**: the page writes the whole `devboxd enroll` only on the Worker, where the hub's origin is the page's and the snapshot carries its key. The hub on a machine takes no root op until D7, and the page does not offer it a command, so there the page says which flag to add and links the README. The hub does not send which `--trust`, `--etc` or `--state` a machine was enrolled with either, so the command carries this hub's key alone, and a line under it says to add the rest.
- **D6b**: the page's staleness threshold is three of devboxd's `REPORT_MS` (`packages/daemon/src/dial.ts`), copied by hand into `apps/hub/lib/host.ts`, since the page imports no package. A host older than that on a machine whose socket is open still gets its ops, with the note above them.
- **D6c**: a failed service and a required reboot show on a machine's Overview and as marks on its tabs, but are not items of Needs attention (`apps/hub/lib/attention.ts`), so the fleet's pages do not see them yet.
- **D6c**: the Overview of a machine with devboxd shows two Services: the spoke's own units beside Live, and the host's count above. The spoke's go when it does.
- **D6c**: on a phone the services table scrolls sideways to reach Restart. ServerOS opens a service's own page there instead.
- **D7**: the hub on a machine asks the spoke over HTTP, and the spoke takes none of the root ops, so only the Worker reaches devboxd's ops until D7.
- **D7**: the Worker replaces the name a machine reports with the one it enrolled as, so `name` in `daemon.json` matters only to the on-machine hub.
- **D6c**: the page's command for adding a machine (`apps/hub/lib/recipe.ts`) does not offer `daemon.sh` yet.
- **D8**: `daemon.sh` refuses anything but Linux.
- **Releases**: `daemon.sh` downloads from the repo's latest release, so a release of anything but `devboxd` breaks every install until the next one.
- **D9**: `kindHere` lives in `spoke.ts` and `rosterOf` in `report.ts`. Move them before deleting the spoke.
- **D2, for D6b**: the inventory now carries what a Services tab like ServerOS's draws. Every field is optional on the wire, and a daemon before them sends none.
  - Each service has `memory`, the bytes its control group uses (`MemoryCurrent`), `cpu`, the percent of one core it used since the read a minute before, above 100 for more than one core, `pid`, its `MainPID`, and `ports`, `{ protocol, port }` of every socket a process in its control group listens on, lowest first, 8 at most. `memory` and `cpu` are null where systemd does not account the unit, which is every inactive one. `cpu` is also null on devboxd's first read and for a unit that started again since, so a page drawn in the first minute after devboxd starts shows no CPU. `pid` is null for a unit with no main process, as an active oneshot.
  - A control group counts everything under it. `user@1000.service` holds every `systemctl --user` service of that user and its login's children, so its memory is the user's whole session (2.3 GB on the machine this was written on), and a port held by T3 Code's `t3code.service`, or any process a user started from a T3 session, lands on `user@1000.service`.
  - Without root, `ss` names no process for another user's socket, so only the daemon's own user's ports land on a service. The `Port` rows are as before.
  - The host has `os`, `{ id, name, version }` from `/etc/os-release` (`ubuntu`, `Ubuntu`, `24.04`; `version` null on a rolling distribution), and `hardware`, `{ vendor, product }` from `/sys/class/dmi/id/sys_vendor` and `product_name`, each trimmed and cut to 64 characters, or null. `hardware` is absent where the firmware names neither, as under WSL and in most containers. devboxd sends the strings as the firmware writes them and asks no metadata address. The page maps them to a provider and a logo: `DigitalOcean`, `Amazon EC2`, `Hetzner`, `Google` (product `Google Compute Engine`), `Microsoft Corporation` (Azure and Hyper-V), `QEMU`, `VMware, Inc.` and the like.
  - The services devboxd sends are the failed first, then the rest but the inactive, then the inactive, 200 at most, so a running service is no longer the one cut on a machine with many loaded units.
  - The largest host frame the fake machine makes, 200 services each with memory, CPU and 8 ports, 300 ports and 50 processes, is 132 KB, under the 256 KB the hub reads.
  - `apps/hub/lib/machines.ts` reads the new fields, and drops only the one it cannot read, not the whole host. Nothing on the page draws them yet.

## Not proven yet

- The release workflow. It runs only on a `devboxd-v*` tag, and none exists. Until one does, `daemon.sh` installs only with `--binary`.
- Whether `devboxd` stays near 53 MB over days as a root service. Three minutes is all that was measured. The binary is 109 MB on disk, nearly all of it the Bun runtime.
- The live boxes of D3 to D5 run in CI. On the owner's own machines they need `sudo`. D5's root checks in `daemon-smoke.ts` were written without being run, since the machine they were written on has no passwordless sudo; their first run is CI's.
- A service's ports as root, and the throwaway unit's memory and main process in `daemon-smoke.ts`, were written without being run here. Their first run is CI's. Without root, a listener started in a login session landed on `user@1000.service` here, and `smoke:worker` saw memory on 11 services and an `os` of `ubuntu`. `hardware` has never been read from a real DMI, since the machine this was written on runs under WSL, which has none.
- `reboot` and `updates` have no live check, by design: CI cannot reboot its runner and keep the job, and a real security update takes minutes. The fake machine alone drives them, and the dnf path has never met a real dnf.
