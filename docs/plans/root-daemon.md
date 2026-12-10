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

One machine, one entry. devboxd reports under the machine's name, and the dev side (T3 Code, agents, skills, apps) runs as a named workspace user, through an agent of that user's that devboxd relays to. A machine that has a spoke today moves to devboxd with one command, and keeps its name, T3 Code and every agent session. A server names no workspace and shows no Workspace tab. This was designed on 10 December 2026, before any code, and waits for the owner's review. D4a to D4f are its pull requests, in order. `packages/machine/src/apps.ts` and `chosenApps` stay as they are.

### The shape

`daemon.json` names the workspace user. It becomes readable by every user, `0644`, since `devbox up` reads it as that user, and it holds no secret: the join token stays in `/var/lib/devbox/hub-join`, `0600`.

```jsonc
// /etc/devbox/daemon.json, root:root 0644
{
  "hubUrl": "https://hub.example.com",
  "trust": ["<hub key>"],
  "workspace": { "user": "dev" }, // null on a server
  "ops": ["journal"],
  "name": "edge-7",
}
```

```ts
// packages/machine/src/daemon-config.ts. devboxd refuses uid 0 when it looks the name up.
export const LocalUser = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[a-z_][a-z0-9_-]{0,31}$/u))
);
export const Workspace = Schema.Struct({ user: LocalUser });
// DaemonConfig.workspace: Schema.Null becomes Schema.NullOr(Workspace)

// packages/machine/src/fleet.ts. ReportFields gains two optional fields.
daemon: Schema.optionalKey(Schema.Struct({ version: Schema.String })),
workspace: Schema.optionalKey(
  Schema.Struct({
    user: Schema.String,
    /** When devboxd last heard the agent's half, as an ISO time, or null before it has. */
    heardAt: Schema.NullOr(Schema.String),
    /** Why the half is missing or older than three minutes, in devboxd's own words, or null. */
    missing: Schema.NullOr(Schema.String),
  })
),

// packages/machine/src/workspace.ts (new). The local socket: one JSON object per line, each way.
export const WORKSPACE_SOCKET = "/run/devboxd/workspace.sock";
export const MAX_AGENT_LINE_BYTES = 64 * 1024;
export const WORKSPACE_OPS = ["update", "pair", "tunnel", "untunnel", "apply", "install", "log", "board"] as const;

/** The half of a report only the workspace user can read. Each field as ReportFields types it, none optional. */
export const WorkspaceHalf = Schema.Struct({
  devbox, t3, platform, links, rex, apps, chosen, installed, runs, settingUp, units,
});

/** From the agent: its half each minute, or its answer to a request devboxd forwarded. */
export const FromAgent = Schema.fromJsonString(
  Schema.Union([
    Schema.Struct({ kind: Schema.Literal("workspace"), workspace: WorkspaceHalf }),
    Up,
  ])
);

/** From devboxd: a request it verified and forwards, with the key that signed it and its hub, for install. */
export const ToAgent = Schema.fromJsonString(
  Schema.Struct({
    id: Schema.String,
    do: Schema.Literals(WORKSPACE_OPS),
    fields: SignedFields, // the signed body's fields, as verifyRequest gives them
    key: PublicKey,
    hubUrl: HubUrl,
  })
);
```

devboxd sends one report built from both halves. Its own fields are `name`, `kind`, `trusts`, `vitals`, `tailnet`, `hubMs`, `daemon` and `workspace`, and nothing from the agent replaces them, `trusts` least of all, since the hub admits actions by it. The agent's half fills `devbox`, `t3`, `platform`, `links`, `rex`, `apps`, `chosen`, `installed`, `runs`, `settingUp` and `units`. `fitRuns` cuts the runs after the merge, so the frame stays `keepable`. devboxd keeps the last half it heard, in memory, and sends it with `heardAt`; once it is three minutes old it also says why in `missing`. `devbox` is then the workspace's devbox, the one Update updates, and `daemon.version` is devboxd's. Without a workspace the report is today's, plus `daemon`.

### Who runs what, as whom

- **devboxd**, as root, in `devboxd.service`. It dials the hub, verifies every request, writes the action log and runs the four root ops. With a workspace, its unit gains `RuntimeDirectory=devboxd` with `RuntimeDirectoryMode=0755`, so systemd makes `/run/devboxd` as `root:root 0755`. devboxd binds `workspace.sock` there, then `lchown`s it to the workspace user and sets it `0600`. Bun binds a socket with the process's umask, `0755` under `0022` (measured here), and Linux asks for write permission on a socket to connect to it, so before the `lchown` only root can connect, and after it only that user and root. No other user can make a file in `/run/devboxd`. devboxd never opens, reads, stats or follows a path in the user's home or runtime directory, and on a hub's say it runs nothing as that user.
- **The agent**, `devbox workspace`, as the workspace user, from that user's checkout, in `devbox-workspace.service`. `devbox up` writes that unit in the scope T3 Code's units use: a user unit under the user's manager, or, where devbox runs system units, a system unit with `User=`. It has the spoke unit's `KillMode=process`, `Restart=always` and `PATH` line. It connects to `workspace.sock` as that user, sends its half every 60 s, and answers each forwarded request with the spoke's own action code, moved out of `spoke.ts` into a module both use. It checks no signature: only root can make that socket, so what comes through it, devboxd verified.
- **`devbox up`, `devbox update`, `devbox pair`, and ssh for an install**, as the workspace user, started by the agent exactly as the spoke starts them now: detached, written to the run's files under `<data>/.devbox-logs/runs`, outliving a restart of the agent.
- **At the takeover only**, `devboxd enroll`, as root at the owner's terminal, runs the user side twice: `systemd-run --uid=<user> --wait --pipe --quiet --collect -p RuntimeMaxSec=120 --setenv=XDG_RUNTIME_DIR=/run/user/<uid> -- /bin/sh -c 'exec "$HOME/.local/bin/devbox" workspace adopt "$@"' devbox [--check] --hub <hub>`. systemd runs it in a unit of its own, with `HOME`, `USER`, `LOGNAME` and `SHELL` from the passwd entry, `/` as its working directory, and none of `enroll`'s environment, so `DEVBOX_JOIN` never reaches it. `/bin/sh` finds the user's `devbox` as the user, so root follows no path of the user's. Its stdin, stdout and stderr are pipes, never root's terminal, so it cannot push keystrokes into root's shell with `TIOCSTI`, which kernels before 6.2 allow. Its stdout is one JSON line of at most 16 KB, parsed, and whatever it leaves running is killed with its unit.
- **The user's systemd manager.** With lingering on, `user@<uid>.service` runs from boot with no login, starts the agent, and answers `systemctl --user` from any process of that user that names `XDG_RUNTIME_DIR`, whatever session it is in. Without lingering and with no login, no manager runs, a user-unit agent does not run, and the page says the agent has not connected. `devbox up` turns lingering on whenever it writes user units, so a machine it set up has it. A machine whose devbox runs system units needs no user manager, and its user keeps the passwordless sudo `devbox up` already needs there.

The workspace user can make the half say anything about the workspace, and can hold the socket and answer nothing, so their actions time out. devboxd drops the rest: a line over 64 KB closes the connection, a half more often than once in 30 s is dropped, an answer whose id devboxd did not forward to that agent is dropped, and a status outside 100 to 599 becomes 502. They cannot change what root runs, the root ops, the trust, the name or the host tabs, since devboxd takes no path, argv, unit name or setting from the agent, and its own fields win. They receive what their own workspace's requests carry, a tunnel token, an install's join code, a pairing link, as the spoke, which runs as that same user, does today. A workspace user with passwordless sudo is root already, and devboxd adds nothing to that. Another local user cannot connect to the socket, finds no secret in `daemon.json` or in the arguments of `enroll`'s units, and has no port to bind that anything reads, since the agent listens on none.

Ruled out:

- **Root reads the workspace itself.** The spoke's report reads `machine.json`, `apps.json` and the tails of run logs under `<data>`. A user who links `<data>/.devbox-logs/runs/<id>.log` to `/etc/shadow` would have root send its lines to the hub.
- **Root starts a user-side command for each report and request**, with `systemd-run --uid`, `setpriv` or `runuser`. It follows the words "the daemon runs `devbox up`" most closely, and pays a start for every call. Measured here: the whole CLI starts in 0.43 to 0.58 s and 107 MB, the report's modules alone in 0.28 s and 73 MB. The page reads a run's log once a second while someone watches it (`POLL_MS` in `apps/hub/lib/install.ts`), which would cost about a third of one core for as long as they watch. `setpriv` and `runuser` also leave whatever the command forks in `devboxd.service`'s cgroup, and `runuser` opens a PAM session each time.
- **Root asks the user's manager**, with `systemd-run --user -M <user>@.host`. sd-bus reaches another user's bus by running `systemd-stdio-bridge` in a unit with `PAMName=login` (in `libsystemd.so.0`'s strings here), which opens a login session for every call.
- **devboxd connects to a socket the agent makes.** Root would follow a path in a directory the user owns, and another user could stand at it while the agent is down.
- **The spoke's TCP port on loopback.** Any local user can bind `127.0.0.1:3782` while the agent is down, and would be sent tunnel tokens and join codes.
- **The agent checks signatures as well.** Two lists of trusted keys, root's and the user's, that can disagree.

### What the half costs, and the page without it

The agent is the spoke without its port and without its socket to the hub, so it costs what the spoke costs: 107 MB and 0.67% of one core, measured for D2. A machine that ran a spoke trades it for the agent and adds devboxd's 53 MB and 0.55%. The half is pushed once a minute, and a log read, a Board read or any other request is one line each way.

Without a half, `workspace.missing` says why, as one of `the workspace agent has not connected since devboxd started`, `the workspace agent disconnected at <time>`, `the workspace agent sends nothing devboxd can read` and `there is no user <user> here`. The Workspace tab shows the last half it had with its age, that sentence, and the fix, `devbox up as <user> on <name> starts it`, and offers no Apply or Update until the agent is back.

### Actions

| Action | Spoke today | devboxd with a workspace | devboxd without one |
| --- | --- | --- | --- |
| `update`, `apply`, `tunnel`, `untunnel`, `install` | the spoke starts the run | devboxd verifies, logs and forwards; the agent starts the run | 409 `this machine names no workspace user` |
| `pair`, `log`, `board` | the spoke answers | forwarded; the agent answers | the same 409 |
| `leave` | the spoke forgets the hub and runs `devbox up` | 404 `devboxd does not do leave`; the hub forgets the machine itself | the same |
| `restart-unit`, `reboot`, `updates`, `journal` | 400, the spoke does none | root, as D5 built them | the same |

- `OPS` in `ops.ts` takes the eight with `as: "workspace"`. An op is allowed when its `as` is `"root"` and `ops` lists it, or its `as` is `"workspace"` and `daemon.json` names a workspace. Naming the user allows all eight, as a spoke's `--trust` does now, and `ops` stays the list of what root does.
- A workspace op whose agent is not connected answers 409 `the workspace agent is not connected`. devboxd waits for the agent's answer for less than the hub waits for it, 28 s for `pair`, 7 s for `board` and 4 s for the rest, then answers 504 `the workspace agent did not answer in time`.
- The action log gets an `asked` and an `answered` line for `update`, `apply`, `tunnel`, `untunnel`, `install` and `pair`, each with `"as": "<user>"`. Their params never hold `token` or `join`: a tunnel's are its `url`, an install's its target and choices. `answered` holds the status and the run's id, never the agent's words or a pairing link. `log` and `board` read and change nothing, the page asks for a log once a second, and the log has no rotation, so neither is logged.
- The hub's routes are the same for both: it relays to whichever socket holds the name. It changes in two places. `KNOWN_REFUSALS` gets the three refusals above in the hub's own words. `leave` for a machine whose report carries `daemon` is not relayed: the hub checks the tunnel as it does now, forgets the machine, closes its socket and answers `{"left": true, "run": null}`. devboxd keeps the key until root runs `devboxd uninstall`, and dials with a token the hub no longer takes once each five minutes.

### Taking over the name

1. On the page, make a code for the machine's own name, such as `edge-7`.
2. On `edge-7`: `curl -fsSL …/daemon.sh | DEVBOX_JOIN=<code> sudo --preserve-env=DEVBOX_JOIN sh -s -- --hub https://hub.example.com --trust=<hub key> --workspace dev`, with `--ops` as wanted.
3. `daemon.sh` installs the binary as D3 does and runs `devboxd enroll` with the rest.
4. `enroll` checks root and systemd and settles the log's directory, as now. It looks `dev` up in passwd, and refuses a name that is not there, uid 0, and a run without `--workspace` when `daemon.json` already names one: `--workspace none` gives one up.
5. `enroll` runs `devbox workspace adopt --check --hub <hub>` as `dev`, as above. That refuses, saying why, when `dev`'s devbox has no `workspace` command (update it as `dev` first), when it cannot write the units T3 Code runs under (the user's manager does not answer, or a machine with system units lost its passwordless sudo), and when the spoke reports to another hub, a hub on a machine among them, since that takes no devboxd until D7. Nothing has changed, and the spoke still reports.
6. `enroll` trades the code. That stops the spoke's token, but the spoke's open socket goes on carrying the name until another dials, since the hub matches sockets to tokens by name. A code that is spent, expired or unknown changes nothing, and the spoke keeps its token.
7. `enroll` writes `daemon.json` with the workspace and the unit with `RuntimeDirectory`, and starts or restarts devboxd. devboxd dials, the hub closes the spoke's socket with 4000, and the page's requests reach devboxd from then on. devboxd binds `workspace.sock` for `dev`.
8. `enroll` runs `devbox workspace adopt --hub <hub>` as `dev`. It writes `devbox-workspace.service` and waits until it is active. It then drops `--spoke`, `--trust` and `--hub-url` from the flags `machine.json` records (`withoutHub` in `leave.ts`), deletes `~/.config/devbox/hub-join`, and stops, disables and deletes `devbox-spoke.service`. A run the spoke started goes on, since that unit says `KillMode=process`, and the agent reports it. It touches no other unit, T3 Code's least of all, so no agent session ends.
9. `enroll` waits up to 60 s for `/run/devboxd/workspace.state`, which devboxd writes, to say the agent connected, and says so.

The same command again, without `DEVBOX_JOIN`, keeps the token and changes nothing. A failure before step 6 leaves the spoke reporting. A failure in steps 7 to 9 leaves the name with devboxd, or about to be, and the workspace not yet on it: the page says the agent has not connected, the spoke runs but can no longer dial, and T3 Code runs on. The same command without `DEVBOX_JOIN` finishes it, and so does the next `devbox up` as `dev`. To undo: `sudo devboxd uninstall`, then, as `dev`, `devbox workspace release` and `DEVBOX_JOIN=<new code> devbox up <the recorded flags> --spoke --hub-url <hub> --trust=<hub key>`.

### `devbox up` and `devbox update`

`devbox up` reads `/etc/devbox/daemon.json`. When that file is there, parses, and names the user who runs `devbox up`, devboxd carries the machine, and:

- It drops `--spoke`, `--trust` and `--hub-url`, with one line that says devboxd carries this machine, records the flags without them, and refuses `--join`, which only a spoke spends. `devbox update` runs `devbox up` with the recorded flags, so a record that still holds `--spoke` loses it the same way.
- It writes `devbox-workspace.service` where the spoke's unit would go, restarts it on new code as it restarts the spoke's now, and deletes `devbox-spoke.service`.

Otherwise it does exactly what it does on `main` now: when there is no file, when it cannot read it (every `daemon.json` before D4c is `0600`), and when it names no workspace or another user. It never deletes `devbox-workspace.service` on its own, so a file it misreads cannot take a workspace's agent away: it says the unit is there and that `devbox workspace release` removes it. Machines pick up `main` on their own, and no machine has a `daemon.json` that names a workspace before D4c, so this changes none of them the day it merges.

### The hubs

The Worker serves `daemon` and `workspace` in `/api/machines`, adds the refusals and the `leave` above, and changes nothing else. The page shows the Workspace tab when a report has `chosen` or `workspace`, so a server's devboxd shows none. The hub on a machine reads spokes over HTTP and takes no devboxd until D7. A machine that reports to it keeps its spoke, and step 5 refuses to take it over. D9 then deletes the spoke's port and its socket to the hub, and keeps the shared actions and `devbox workspace`.

### For the owner to decide

- The agent is a long-lived process of the user's that devboxd relays to, not a command devboxd starts for each request. `devbox up` runs as the user's child of that agent, as it does under the spoke now.
- `daemon.json` becomes `0644`. The other way is a second file, `/etc/devbox/workspace`, `0644`, that holds the user alone.
- Naming a workspace user allows all eight workspace requests, as `--trust` does for a spoke, apart from `ops`.
- `log` and `board` reads stay out of the action log.
- `leave` on devboxd forgets the machine at the hub, and leaves devboxd installed and trusting the key until root uninstalls it.

### D4a. The shapes

- [x] Depends on: D3.
- [x] Files: `packages/machine/src/daemon-config.ts`, `fleet.ts`, `workspace.ts` (new), `signed.ts` (`WORKSPACE_OPS`, the three refusals' words); `packages/daemon/src/main.ts` (`daemon` in the report); `packages/cli/src/hub/sample.ts`, `api.ts`; `apps/hub/lib/machines.ts`; tests beside each. As built, `sample.ts` and `api.ts` needed no change, and `vitals.ts` (`Daemon`, `WorkspaceStatus`) and `snapshot.ts` (`Machine`, `Seen`) did; see "Found while building".
- [x] Builds: `workspace` in `daemon.json` takes `null` or `{ user }`, so a devboxd of this build loads a file a later `enroll` writes. Today's schema takes `null` alone, so it would refuse that file and stop. The report's optional `daemon` and `workspace`, which the Worker keeps and `/api/machines` serves. devboxd sends `daemon: { version }`.
- [x] Result: the page is as it was. `/api/machines` shows `daemon.version` for each machine on devboxd.
- [x] Unit: a spoke's report without either field reads as before. `daemon.json` with `"workspace": null` and with `{ "user": "dev" }` loads; with `{ "user": "a b" }` it fails naming `workspace` and not its value. `FromAgent` and `ToAgent` read what they write, and a line over 64 KB is refused before it is parsed.
- [x] Live: `bun run smoke:worker` reads `daemon.version` back from `/api/machines`.
- [x] Perf: none.

### D4b. The agent

- [ ] Depends on: D4a.
- [ ] Files: `packages/daemon/src/actions.ts` (new: the spoke's actions, moved out of the closure in `spoke.ts` unchanged), `spoke.ts`, `workspace.ts` (new: `devbox workspace`, `adopt` and `release`); `packages/cli/src/cli.ts` (registers it); `packages/cli/test/workspace-agent.test.ts` (new).
- [ ] Builds: `devbox workspace --t3 <path> --t3-port <port> [--socket <path>]`. It connects to the socket, sends its half every 60 s with `reportHere`'s readers, answers each `ToAgent` with the spoke's action and its exact reply, and dials again after a drop, sooner at first and later each time, as `dial` does. `devbox workspace adopt [--check] --hub <hub>` and `devbox workspace release`, as "Taking over the name" says. No unit runs any of them yet.
- [ ] Result: nothing on any machine changes. The spoke's tests pass untouched, which shows the actions moved without changing.
- [ ] Unit: against a fake devboxd on a real socket in a temporary directory: the first half within a second of connecting, and one each minute after. `apply` starts its run and answers 202 with its id, and a second answers 409 `ALREADY_RUNNING`. `log` returns the chunk. An op the agent does not know answers 400 `this spoke does not do that`, which the hub turns into "update it". A dropped socket is dialed again. `adopt --check` refuses a record whose spoke reports to a hub on a machine or to another Worker, and passes one that reports to `--hub` and one with no spoke. `adopt` twice leaves the same record and units, and a run that was going goes on.
- [ ] Live: none. Its first run as a real user under a real root is D4c's.
- [ ] Perf: resident memory and CPU of `devbox workspace` over three minutes against a fake devboxd, beside the spoke's 107 MB and 0.67% of one core. Fails above either by more than 10%.

### D4c. devboxd carries a workspace

- [ ] Depends on: D4b. Waits for the owner's review.
- [ ] Files: `packages/daemon/src/agent-socket.ts` (new: bind, `lchown`, read lines, forward, keep the half), `answer.ts` (the `as` rule), `ops.ts` (the eight with `as: "workspace"`), `main.ts` (the merge, `workspace.state`), `enroll.ts` (`--workspace`, the passwd look-up, the check, `0644`), `unit.ts` (`RuntimeDirectory`); `packages/cli/src/hub/act.ts` (`KNOWN_REFUSALS`); `packages/cli/test/daemon-workspace.test.ts` (new), `daemon-enroll.test.ts`, `daemon-smoke.ts`.
- [ ] Builds: root's side of "Who runs what, as whom", and the actions table. `enroll --workspace <user>` works on a machine where that user has no spoke; `adopt --check` refuses one that has, until D4e.
- [ ] Result: a machine with a workspace and its agent running shows once, with its host and its Workspace, and Apply runs `devbox up` as that user. A machine without one answers each workspace request with a reason the page shows.
- [ ] Unit: against the fake machine and a fake agent. The socket is bound, then owned by the user's uid and `0600`, in a directory devboxd did not make itself. The half is merged under devboxd's own `name`, `trusts`, `vitals` and `tailnet`, whatever the agent sends for them. A half that would overflow the report loses its oldest run lines first. An agent that sends a 65 KB line is dropped, one that sends halves twice a second keeps one each 30 s, and an answer for an id never forwarded to it reaches no one. Each `missing` sentence, in turn. A workspace request with no workspace, with no agent, and with an agent that never answers gets its 409 or 504 and its log lines. A tunnel's log line holds its url and no token, an install's no join code, a pair's no link. `enroll --workspace root` and a missing user change nothing, and a run without `--workspace` keeps it and says how to give it up.
- [ ] Live: CI's root smoke, checks 1 to 7 under "Proven only in CI".
- [ ] Perf: devboxd's own memory and CPU over three minutes with an agent connected, beside D2's 53 MB and 0.55%. Fails above 150 MB or 1% of one core, D2's bar.

### D4d. `devbox up` keeps the agent

- [ ] Depends on: D4b. Can run beside D4c.
- [ ] Files: `packages/cli/src/machine/plan.ts` (`workspaceUnitFile`, `EnableWorkspace`, the carried rule), `up.ts` (reads `daemon.json`, drops the flags), `packages/machine/src/config.ts`, `unit-names.ts` (`WORKSPACE_UNIT`); `packages/daemon/src/units.ts` (lists it); `packages/cli/test/up-*.test.ts`.
- [ ] Builds: "`devbox up` and `devbox update`" above.
- [ ] Result: no machine changes the day it merges. On a machine devboxd carries, `devbox up` as its workspace user writes and starts the agent and never brings the spoke back.
- [ ] Unit: the plan and every unit file a spoke machine gets, with user units and with system units, are byte for byte what `main` gives them, with no `daemon.json`, with one it cannot read, with one that names no workspace, and with one that names another user. With one that names this user: the workspace unit, `RemoveSpoke`, a record without `--spoke`, `--trust` or `--hub-url`, `--join` refused, a second run that changes nothing, and new code that restarts the agent and not T3 Code.
- [ ] Live: in D4c's smoke, `devbox up` as the workspace user on the carried machine writes and starts the agent, and the page shows the workspace within two minutes.
- [ ] Perf: none.

### D4e. Take over a spoke's name

- [ ] Depends on: D4c, D4d. Waits for the owner's review.
- [ ] Files: `packages/daemon/src/enroll.ts` (steps 5 to 9), `workspace.ts` (`adopt` retires a spoke); `README.md` (the daemon section: one machine, one command, the undo, `0644`), `AGENTS.md` (the rule below); `packages/cli/test/daemon-enroll.test.ts`, `daemon-smoke.ts`.
- [ ] Builds: "Taking over the name". `AGENTS.md` gains: devboxd runs nothing as the workspace user on a hub's say, and reaches that user's side only over `workspace.sock`.
- [ ] Result: one command moves a spoke machine to devboxd under its name, with T3 Code and every session going on.
- [ ] Unit: `enroll`'s order against the fake machine. Each refusal in step 5 leaves the spoke's unit, its record and the code untouched. A code the hub refuses leaves everything. An `adopt` that fails after the trade exits 1 with the command to run again, and that command, without the code, finishes it. A second run changes nothing. A run without `--workspace` is refused.
- [ ] Live: CI's root smoke, checks 8 to 11 under "Proven only in CI".
- [ ] Perf: seconds from the command to `/api/machines` showing one entry with a host and a workspace. Fails above 120.

### D4f. The page

- [ ] Depends on: D4a; live against D4c. Waits for the owner's review.
- [ ] Files: `apps/hub/lib/machines.ts`, the Workspace tab, Remove in the machine's menu; `packages/cli/src/hub/api.ts` (`leave` for a machine on devboxd); tests beside each.
- [ ] Builds: the Workspace tab follows `chosen` or `workspace`. `missing` shows with the half's age and the fix, and Apply and Update are off while it does. Remove on a machine with devboxd says devboxd stays installed until `sudo devboxd uninstall`.
- [ ] Live: the built page against the fake hub for edge-7 (devboxd with a workspace), node-8 (devboxd with none: no tab), lab-3 (an agent that has not connected) and build-2 (a spoke), at 1280 px and 390 px, light and dark.
- [ ] Perf: none.

### Proven only in CI

The machine this was designed on has no passwordless sudo, so CI's `Daemon / ubuntu-latest` is the first to run each of these, with real sudo and systemd. The smoke makes `devbox-smoke-ws` with `useradd -m`, turns lingering on for it, installs this checkout for it with `install.sh`, runs `devbox up --apps none --agents none --tools none --skills none --no-setup` as it, and removes the user and its units when it ends, pass or fail.

1. The socket: `stat -c '%U:%G %a' /run/devboxd` prints `root:root 755`, and `stat -c '%U %a' /run/devboxd/workspace.sock` prints `devbox-smoke-ws 600`.
2. No one else connects: `sudo -u nobody bun -e 'await Bun.connect({ unix: "/run/devboxd/workspace.sock", socket: {} })'` exits non-zero with `EACCES`, and so does the runner's own user.
3. The agent is the user: `pgrep -u devbox-smoke-ws -f 'cli.ts workspace'` gives one process, and `pgrep -u 0 -f 'cli.ts workspace'` none.
4. One entry: within 120 s, `/api/machines` has one machine named `smoke-ws`, with `host.root` true, `daemon.version`, `workspace.user` `devbox-smoke-ws`, `workspace.missing` null, and `chosen`.
5. Apply as the user: `POST /api/machines/smoke-ws/apply` naming no agents, apps or tools answers 202 with a run. While it runs, `ps -o uid= -p "$(pgrep -u devbox-smoke-ws -f 'cli.ts up')"` prints that user's uid. Once its log says it ended, `sudo find /home/devbox-smoke-ws -newer <stamp> ! -user devbox-smoke-ws` prints nothing.
6. The user's manager from a system unit: `sudo systemd-run --uid=devbox-smoke-ws --wait --pipe --quiet --collect --setenv=XDG_RUNTIME_DIR=/run/user/<uid> -- systemctl --user is-active default.target` prints `active` with lingering on. With lingering off and the manager stopped, `enroll --workspace` refuses at step 5, and the code it was given still trades afterwards.
7. No secret on the user's side: `/proc/<agent pid>/environ`, and the environment of the `adopt` unit, which the smoke has it print, hold no `DEVBOX_JOIN`. `actions.log` holds the apply's lines with `"as":"devbox-smoke-ws"` and neither the join code nor a token. `systemctl show` of every `run-*` unit `enroll` started holds no secret.
8. The takeover: the user first runs `devbox up` with `--spoke --hub-url <local Worker> --trust=<its key>` and a code for `smoke-ws`, and the page shows `smoke-ws` from a spoke, with no host. `daemon.sh --workspace devbox-smoke-ws` with a second code for `smoke-ws` then leaves, within 120 s, one `smoke-ws` with a host and a workspace. As the user, `systemctl --user is-active devbox-spoke.service` prints `inactive`, its unit file and `~/.config/devbox/hub-join` are gone, `machine.json`'s `up` holds none of `--spoke`, `--hub-url` and `--trust`, and every other user unit's `ActiveEnterTimestampMonotonic` is what it was before.
9. Twice: the same command without `DEVBOX_JOIN` leaves the `ActiveEnterTimestampMonotonic` of `devboxd.service` and of `devbox-workspace.service` where they were.
10. The undo: `sudo devboxd uninstall`, `devbox workspace release` and a third code with `--spoke` bring back one `smoke-ws` from a spoke, with no host, and no `devbox-workspace.service`.
11. System units: a second user, `devbox-smoke-sys`, with passwordless sudo, whose devbox runs system units, gets its agent as `/etc/systemd/system/devbox-workspace.service` with `User=devbox-smoke-sys`, and check 3 holds for it.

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
- [x] Builds, after the owner asked for ServerOS's anatomy in Rex's tokens: Services is ServerOS's table. A filter of All, Running, Stopped and Problems with a count on each, a search and a sort (problems first, name, CPU, memory) sit above one card. A row shows the service's tile with its brand's mark (`apps/hub/lib/brands.ts`, simple-icons, one import per mark, each listed in `apps/hub/NOTICE.md` under the licence simple-icons' data gives it, which `apps/hub/test/mark-licences.test.ts` checks), its name and kind, a status dot and word, CPU on a 20-segment gauge with its figure, memory as `380 MiB` over `of 30 GiB`, uptime with an orange restarts chip, its ports as `:5432`, and a chevron. The chevron opens the unit, its description, how long it has been in its state, its CPU and memory, PID, restarts and sockets, with Logs and Restart under the rules above, so a phone, whose row hides those columns, still has them. A name too long for its column is cut with an ellipsis and shown whole on hover and in the opened row; a click anywhere on a row opens it. CPU is the percent of one core, as on Processes and in `top`: the gauge fills at one core and stays full while the figure goes past it, `240%`, and its colour is the page's CPU rule applied to the share of all the machine's cores, so `240%` of an 8-core machine is 30% and draws calm; the figure's label says both. Uptime reads in two units, `9d 2h`. A oneshot that ran and ended (`active`, `exited`) counts as stopped and says Exited. The search finds a service by its unit, its description, its brand's name and its kind. A host whose devboxd sends no usage loses the CPU, Memory and Ports columns, and the section says that devboxd is too old to send them. A host whose devboxd could not list its sockets (`ss` did not answer, so no service carries `ports`) loses the Ports column, and Network says devboxd could not list them rather than that nothing listens. On a phone a row keeps its tile, name, state and chevron. The chosen tab sits on a rounded shape filled with the page's `--wash`. The header leads the state with an icon and adds chips for the provider the firmware names and the OS devboxd read, else Tailscale's; a chip the hub has nothing for is not drawn. A vendor is matched as a whole word at the start, so `Intelligent Systems` is not Intel and `Google` alone, which is also a Chromebook's or a Pixel's, names no provider; firmware fillers such as `To Be Filled By O.E.M.`, `System manufacturer` and `Default string` name none either, and Hewlett Packard Enterprise is named without HP's mark. Every tab has an icon in the page's own stroke. The fleet's table and phone rows put the OS's mark before each name, and a card pins it to the kind's tile. Processes takes the gauge, binary memory and marks; Network takes `:443` and marks.
- [x] Live: the built page against the fake hub at 1280 px and 390 px, light and dark: edge-7 (an Ubuntu droplet with usage), node-8 (an old devboxd), build-2 (no devboxd), Processes, the header and the fleet as table and cards.
- [ ] Left: a service has no page of its own, as ServerOS gives it, with its history of CPU and memory, since devboxd keeps none. There is no region, environment or managed flag, so ServerOS's `lon1` and its Managed filter have no counterpart. Windows, Amazon EC2, Linode, Xen, Hyper-V, Azure and a dozen common units (ssh, cron, postfix, memcached, valkey) have no simple-icons mark and get the plain tile or no mark. Let's Encrypt's mark is CC-BY-NC-4.0 and Fedora's guidelines forbid altering theirs, so Certbot and Fedora are named without one.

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
- **D4**: a new join code for a name cancels the token that name holds. Enrolling a daemon under its spoke's name cuts the spoke off, and `enroll` does not stop `devbox-spoke.service`. The workspace takes over the spoke's name and stops its unit. More exactly, read in `packages/cli/src/hub/enroll.ts` and `worker.ts`: `take` revokes the name's old tokens only when the code is good, so a spent or expired code changes nothing. The Worker matches open sockets to tokens by name, so the spoke's socket keeps the name until devboxd dials, and the Worker then closes it with 4000. The spoke waits five minutes, dials with its revoked token, is refused 401 and logs `refused token`. "Taking over the name" leans on that order.
- **D4a**: the shape above puts `WORKSPACE_OPS` in `workspace.ts`; D4a's files put it in `signed.ts`. It is in `signed.ts`, beside `ROOT_OPS`, since `Do` is now built from both and `workspace.ts` imports `signed.ts`. `SignedFields` is the signed body's fields as a schema there, and `Fields` is its type.
- **D4a**: `sample.ts` and `api.ts` needed no change. The Worker keeps the decoded report in the socket's attachment, so a field `ReportFields` holds rides along. `served` builds the snapshot through `reported` in `fleet.ts` and `merge` in `snapshot.ts`, which now carry `daemon` and `workspace` as optional keys of `Machine`, absent for a spoke, so its machine serializes byte for byte as before.
- **D4a, the old reader**: a devboxd from before D4a reads `"workspace": { "user": … }` as `has no valid "workspace"`, exits 1, and `Restart=always` with `RestartSec=5` starts it again every 5 s, forever, since systemd's default start limit, 5 in 10 s, never trips at 2 in 10 s. Nothing in D4a can change that binary. What keeps it from happening: every `daemon.json` written so far says `"workspace": null`, D4a's `enroll` still writes that, and the first file that names a user is D4c's, written by the D4c binary `daemon.sh` installs just before. The risk left is a machine rolled back to a binary from before D4a over a file D4c wrote. No `devboxd-v*` release exists yet, so such binaries are only ones built by hand or in CI.
- **D4a, the other way**: the Worker on `main` reads a D4a devboxd's report and drops `daemon`, since Effect's `Schema.Struct` passes over keys it does not hold; checked by decoding one. The page's zod object drops it too. So a D4a devboxd can report to a hub from before D4a.
- **D4a, for D4c**: D4a's `enroll` writes `"workspace": null` whatever the file held. An `enroll` from a build before D4c, run after D4c wrote a workspace, gives it up without a word. D4c's rule that a run without `--workspace` keeps it lives only in D4c's binary.
- **D4a, for D4c**: `LocalUser` takes `root`, and D4a refuses no user, since its devboxd does nothing with the name. D4c's passwd look-up refuses uid 0, which covers a uid-0 user of any name.
- **D4a, for D4c**: `agentLine` reads a whole line. The socket's reader must stop buffering a line that has not ended by 64 KiB, or a line that never ends is held whole before `agentLine` refuses it.
- **D4a, for D4c**: the hub checks a report frame against 12 KB only. That it fits the 16 KB attachment is the sender's job, through `keepable`. D4a's devboxd report has no runs and is far under it; D4c's merged report must still pass through `fitRuns`, as the shape says.
- **D4a, for D4f**: the roster keeps neither `daemon` nor `workspace`, so a machine on devboxd that stops reporting is served without them, as a spoke is. Its kept `host` still says devboxd sent it. The Workspace tab and the `leave` rule, which both key on `daemon`, need that for an offline machine.
- **D4a, for D4f**: `daemon.version` is `packages/daemon/package.json`'s `version`, `0.1.0`, which nothing bumps, and devboxd's `devbox.version` is the same string. Until a release bumps it, the page cannot tell two devboxd builds apart by it.
- **D4a**: the page drops `daemon` or `workspace` alone when its shape is one it does not know, and keeps the machine.
- **D4, D5**: the hub turns a refusal it does not know into a 502 (`spokeReply` in `packages/cli/src/hub/act.ts`). Each new refusal needs an entry in `KNOWN_REFUSALS`, or the page never shows the reason. D5 added one for each of devboxd's, in the table under D5.
- **D4**: `Do` in `signed.ts` now holds the four root ops. The spoke's own map leaves them out, so it answers them as any action it does not know. devboxd keeps its own nonces in `answer.ts`, apart from the spoke's. The workspace's ops join `OPS` in `ops.ts` with `as: "workspace"`; `Op` allows only `"root"` today.
- **D4, read while designing it**: `DaemonConfig.workspace` is `Schema.Null`, so today's devboxd refuses a `daemon.json` that names a workspace and exits, and `Restart=` starts it again into the same refusal. D4a widens it first, so a devboxd rolled back from D4c still starts.
- **D4**: `pickScope` in `packages/cli/src/machine/up.ts` puts the spoke in a system unit with `User=` when the user has passwordless sudo, so spokes run in both scopes, and the agent's unit must follow T3 Code's into either.
- **D4**: `/etc/pam.d/runuser` has no `pam_systemd`, and `runuser-l` has. A command root starts with `runuser` or `setpriv` stays in `devboxd.service`'s control group with all it forks, and `setpriv --reset-env` sets only `HOME`, `SHELL`, `USER`, `LOGNAME` and `PATH`.
- **D4**: `systemctl --user -M <user>@.host` reaches the user's manager through `systemd-stdio-bridge` in a unit with `PAMName=login`, by the strings in `libsystemd.so.0` of systemd 259, so each call opens a login session. A process of the user's own reaches that manager with `XDG_RUNTIME_DIR` alone: `env -i XDG_RUNTIME_DIR=/run/user/<uid> systemctl --user is-active default.target` printed `active`, and without it, `$DBUS_SESSION_BUS_ADDRESS and $XDG_RUNTIME_DIR not defined`. `/run/user/<uid>/systemd/private` is `0700`.
- **D4**: Bun 1.4 binds a unix socket with the process's umask, `0755` under `0022`, and `chmod` to `0600` takes. Linux asks for write permission on a socket to connect, so a socket root binds is root's alone until it is handed over.
- **D4**: the CLI costs 0.43 to 0.58 s and 107 MB to start (`bun packages/cli/src/cli.ts --version`), and the report's modules alone 0.28 s and 73 MB, against 0.11 s and 12 MB for bare Bun, on a machine with 20 cores. The page reads a run's log once a second (`POLL_MS`, `apps/hub/lib/install.ts`). A command started for each request would cost a third of a core while someone watches a run.
- **D4**: `/proc/sys/dev/tty/legacy_tiocsti` is 0 on the 6.18 kernel here, so a process cannot push keystrokes into a terminal it shares. Kernels before 6.2 allow it, so a command root runs as another user never gets root's terminal.
- **D4**: the hub's `DELETE /api/machines/<name>` forgets a machine without the tunnel check its `leave` makes, so the Workspace's Remove and the page's forget can disagree about a tunnelled machine.
- **D4**: `leave` on a spoke rewrites the user's record and runs `devbox up`. Nothing in that is a root op, and devboxd may write no user's file, so on devboxd `leave` is the hub forgetting the machine.
- **D5**: three rules in a row named kinds of unit to refuse, and each missed one. The first took any name, the second any state but stopped, and the third any type but `oneshot`. The third still let a hub run `rc-local.service` again, `Type=forking` with `RemainAfterExit=yes`, which is `active` with no process once booted, so `try-restart` runs `/etc/rc.local` again as root, and a `Type=simple` unit with `RemainAfterExit=yes` the same way. The rule now names what a hub may restart instead: a service with a running process, one systemd waits to start again after it crashed, and one that failed, as `ActiveState` and `SubState` say. What that still allows, and a reader may not expect: a machine that allows `restart-unit` lets a hub restart any service with a running process, whatever it is. `user@1000.service` runs while its user is logged in or lingers, so it is not a unit that gets 409, as this plan once said: its restart stops and starts every `systemctl --user` service of that user, which on a user box includes T3 Code's `t3code.service`, and so ends every agent session T3 runs. A failed unit of any type but oneshot is started again, a failed job a timer started included, and a `Type=simple` job a timer started is killed and started again while it runs. A restart also starts the stopped units the service's own unit files want, require or bind to, as `systemd-logind.service` wants `modprobe@drm.service`, and restarts the active units that require it, bind to it or are part of it, exited oneshots among them, whose commands then run again: a `compose.service` that is `Type=oneshot` and requires `docker.service` runs again when a hub restarts `docker.service`. Restarting `dbus.service` is allowed like any other, and a machine does not recover from it without a reboot. A service that stops between devboxd's read and its `try-restart` stays stopped, and the page is told it restarted. A `RemainAfterExit=yes` unit whose command ends between the read and the `try-restart` runs it again. Which units a machine lets a hub restart, by name, is a question for the owner. Anyone who can write in `/var/log` can make every op refuse by putting something of theirs at `/var/log/devbox`, which fails closed. A machine's 401 reaches the page as a 502, since the page takes a 401 for its own login. `updates` logs only that it started; how it went is the journal of `devbox-updates.service`, which a machine that allows `journal` can be asked for. The log line after a reboot is written only when `systemctl reboot` returns before the machine stops.
- **enroll**, already so on `main` and left for a follow-up: `enroll` writes `daemon.json` before the unit file, and restarts `devboxd.service` only when that run changed the token, `daemon.json` or the unit file. When a step after writing `daemon.json` fails while `devboxd.service` runs, the new settings sit on disk and the service keeps running on the old ones. A re-run heals it only when it still has something to change: a unit file it failed to write is written and the service restarted, and a service a failed `start` left stopped is started. After a failed `daemon-reload` or `enable`, or an enroll killed between writing `daemon.json` and the restart, a re-run with the same flags sees no change, and the service stays on the old settings until something else restarts it.
- **D6b**: the Logs tab reads `journal`, and says how many lines came of how many were asked when the answer is cut. `host.ops` is in the page's schema now.
- **D6b**: the page mirrors devboxd's restart rule in `apps/hub/lib/host.ts`, by hand, with a WARNING beside it. Nothing checks the two agree; a test across the packages, or the rule in a file both may import, would.
- **D6b**: the page writes the whole `devboxd enroll` only on the Worker, where the hub's origin is the page's and the snapshot carries its key. The hub on a machine takes no root op until D7, and the page does not offer it a command, so there the page says which flag to add and links the README. The hub does not send which `--trust`, `--etc` or `--state` a machine was enrolled with either, so the command carries this hub's key alone, and a line under it says to add the rest.
- **D6b**: the page's staleness threshold is three of devboxd's `REPORT_MS` (`packages/daemon/src/dial.ts`), copied by hand into `apps/hub/lib/host.ts`, since the page imports no package. A host older than that on a machine whose socket is open still gets its ops, with the note above them.
- **D6c**: a failed service and a required reboot show on a machine's Overview and as marks on its tabs, but are not items of Needs attention (`apps/hub/lib/attention.ts`), so the fleet's pages do not see them yet.
- **D6c**: the Overview of a machine with devboxd shows two Services: the spoke's own units beside Live, and the host's count above. The spoke's go when it does.
- **D6c**: on a phone a service's row opens in place to reach Logs and Restart. ServerOS opens a service's own page there instead.
- **D6b**: the page says memory and disk in binary units throughout, `380 MiB of 30 GiB` for a service and `17 of 30 GiB` on the machine's meters, since both count 2^30 bytes. Under half a MiB reads in whole KiB, so a small service is not `0 MiB`.
- **D6b**: a brand's mark keeps its own colour where it stands out by a contrast of 3 or more, the least WCAG asks of a graphic, from both `--paper` and `--surface` of a theme, and is drawn in ink in a theme where it would not. `apps/hub/test/brands.test.ts` checks every simple-icons colour against those grounds. The agent and app marks of `apps/hub/lib/marks.ts` stay monochrome, so a row of apps and a row of services do not colour alike.
- **D7**: the hub on a machine asks the spoke over HTTP, and the spoke takes none of the root ops, so only the Worker reaches devboxd's ops until D7.
- **D7**: the Worker replaces the name a machine reports with the one it enrolled as, so `name` in `daemon.json` matters only to the on-machine hub.
- **D6c**: the page's command for adding a machine (`apps/hub/lib/recipe.ts`) does not offer `daemon.sh` yet.
- **D8**: `daemon.sh` refuses anything but Linux.
- **Releases**: `daemon.sh` downloads from the repo's latest release, so a release of anything but `devboxd` breaks every install until the next one.
- **D9**: `kindHere` lives in `spoke.ts` and `rosterOf` in `report.ts`. Move them before deleting the spoke.
- **D2, for D6b**: the inventory now carries what a Services tab like ServerOS's draws. Every field is optional on the wire, and a daemon before them sends none.
  - Each service has `memory`, the bytes its control group uses (`MemoryCurrent`), `cpu`, the percent of one core it used since the read a minute before, above 100 for more than one core, `pid`, its `MainPID`, and `ports`, `{ protocol, port }` of every socket a process in its control group listens on, lowest first, 8 at most. `memory` and `cpu` are null where systemd does not account the unit. `cpu` is also null for a unit that is inactive, failed or waiting to start again after a crash, whose `CPUUsageNSec` systemd keeps after it stops, on devboxd's first read, and for a unit that started again since, so a page drawn in the first minute after devboxd starts shows no CPU. `ports` is absent, not empty, where `ss` did not answer. `pid` is null for a unit with no main process, as an active oneshot.
  - A control group counts everything under it. `user@1000.service` holds every `systemctl --user` service of that user and its login's children, so its memory is the user's whole session (2.3 GB on the machine this was written on), and a port held by T3 Code's `t3code.service`, or any process a user started from a T3 session, lands on `user@1000.service`.
  - Without root, `ss` names no process for another user's socket, so only the daemon's own user's ports land on a service. The `Port` rows are as before.
  - A port lands on a service only where the process's cgroup path is slices and then that service. A process in a container whose path passes through a scope or a group that is no slice, as Docker's and Kubernetes' do, lands on none, whatever the container names its own services. A container a service runs, as systemd-nspawn's or a user's Podman, lands on that service. Where the machine is itself a container that sees its host's groups, the path is read from where its own systemd sits, by `/proc/1/cgroup`. devboxd reads who holds a socket only where the whole of `ss`'s `users:(…)` text is a list of holders, and takes a line for a socket only where it opens as `ss` opens one, since `ss` prints a process's name as it is, newline and all. So a process cannot put a port on a service it is not in. It can still hide its own socket's holder. `ss -lu` lists every unconnected UDP socket, so a service's ports can include a UDP port it sends from, which changes between reads, as a QUIC client's does.
  - The host has `os`, `{ id, name, version }` from `/etc/os-release` (`ubuntu`, `Ubuntu`, `24.04`; `version` null on a rolling distribution), and `hardware`, `{ vendor, product }` from `/sys/class/dmi/id/sys_vendor` and `product_name`, each trimmed and cut to 64 characters, or null. `hardware` is absent where the firmware names neither, as under WSL and in most containers. devboxd sends the strings as the firmware writes them and asks no metadata address. The page maps them to a provider and a logo: `DigitalOcean`, `Amazon EC2`, `Hetzner`, `Google` (product `Google Compute Engine`), `Microsoft Corporation` (Azure and Hyper-V), `QEMU`, `VMware, Inc.` and the like.
  - The services devboxd sends are the failed first, then the rest but the inactive, then the inactive, 200 at most, so a running service is no longer the one cut on a machine with many loaded units.
  - The largest host frame the fake machine makes, 200 services each with memory, CPU and 8 ports, 300 ports and 50 processes, is 132 KB, under the 256 KB the hub reads.
  - `apps/hub/lib/machines.ts` reads the new fields, and drops only the one it cannot read, not the whole host. D6b draws them.

## Not proven yet

- The release workflow. It runs only on a `devboxd-v*` tag, and none exists. Until one does, `daemon.sh` installs only with `--binary`.
- Whether `devboxd` stays near 53 MB over days as a root service. Three minutes is all that was measured. The binary is 109 MB on disk, nearly all of it the Bun runtime.
- The live boxes of D3 to D5 run in CI. On the owner's own machines they need `sudo`. D5's root checks in `daemon-smoke.ts` were written without being run, since the machine they were written on has no passwordless sudo; their first run is CI's.
- A service's ports as root, and the throwaway unit's memory and main process in `daemon-smoke.ts`, cannot run here. CI's `Daemon / ubuntu-latest` ran them: the throwaway unit came back with its memory and main process, and ports landed on `ssh.service`, `systemd-resolved.service` and `chrony.service`. A machine with both cgroup versions, and a real container, have met only made-up cgroup files. Without root, a listener started in a login session landed on `user@1000.service` here, and `smoke:worker` saw memory on 11 services and an `os` of `ubuntu`. `hardware` has never been read from a real DMI, since the machine this was written on runs under WSL, which has none.
- `reboot` and `updates` have no live check, by design: CI cannot reboot its runner and keep the job, and a real security update takes minutes. The fake machine alone drives them, and the dnf path has never met a real dnf.
