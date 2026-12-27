# Run the daemon as root

`devboxd` reports what only root can see: every disk, process, system service, listening port and pending update. This page installs it, moves a machine to it, and lists what a hub may ask it for.

## Install the daemon as root

`devboxd` is the agent that will take over from the spoke: one compiled binary that systemd runs as root, so it can report every disk, process, system service, listening port and pending update on its machine. For now it reports to a hub on Cloudflare only. A machine that runs a spoke moves to devboxd [with one command](#move-a-machine-from-its-spoke-to-devboxd). Without `--workspace`, devboxd runs beside the spoke and takes only the [root ops](#root-ops-a-hub-can-ask-for). Then make the code for a name the spoke does not use, such as `edge-7-root`, since a new code for a name stops the token that name held before.

On a Linux machine with systemd, on x86_64 or aarch64, open **New machine** on the Worker's page and pick **A server I have**. Type its name, select **Make the command**, and run what it shows there:

```sh
curl -fsSL https://raw.githubusercontent.com/PunGrumpy/devbox/main/daemon.sh | DEVBOX_JOIN=<code> sudo --preserve-env=DEVBOX_JOIN sh -s -- --hub https://hub.example.com --trust=<hub key> --name edge-7 --ops project,deploy,journal
```

The page fills in every [op](#root-ops-a-hub-can-ask-for) but `reboot`. Select **Change** beside what the hub may do to pick others. The command is for the name it was made with, so **Change** beside the name drops it and asks for a new one.

Keep the page open while the command runs. It says when the server is connected and leads to **New project** on it. When no Docker service runs there, it says that first, with the command that installs Docker on Ubuntu, or Debian 13 and newer, and a link to Docker's own page for anything else. It notices when Docker runs with the server's next report, about once a minute. If the page was closed or the name changed meanwhile, type the server's name again: the page says it is connected and leads to the same place.

`daemon.sh` stops with one line unless it runs as root on Linux with systemd. It downloads the build for this machine and `SHA256SUMS` from this repo's latest release, or `DEVBOX_REPO`'s, over https alone, redirects included, checks the sum, and installs the binary to `/usr/local/bin/devboxd`. A running devboxd is restarted onto a new build. It then runs `devboxd enroll` with the rest of its arguments, such as `--trust=<hub key>` and `--name`.

The code goes in `DEVBOX_JOIN`, never on a command line: `sudo --preserve-env` passes it to `daemon.sh`, and `daemon.sh` to `enroll`, so it is in no process's arguments and not in the command sudo logs. Neither takes `--join`, and each refuses it. The code is in your shell's history, as anything you type is, but it is spent once `enroll` trades it. `enroll` trades the code for a join token and installs `devboxd.service`, which names no `User=`, so systemd runs it as root.

`--binary <path>` installs a build you made with `bun run build` instead of downloading one.

It touches these paths and no others:

| Path | What it holds |
| --- | --- |
| `/usr/local/bin/devboxd` | The binary, `root:root 0755` |
| `/etc/devbox/daemon.json` | The hub, the keys devboxd trusts and the ops it allows, `0600` |
| `/etc/devbox/workspace` | With `--workspace`, the user whose side devboxd carries, `0644`, which `devbox up` reads |
| `/var/lib/devbox/hub-join` | The join token, `0600`. A directory `enroll` makes, only root can open, and one already there keeps its mode |
| `/var/lib/devbox/hub-join-traded` | The hub that gave the token, and the SHA-256 of the code and of the token, `0600`, so the same command twice spends no code |
| `/var/lib/devbox/unloaded` | There only while `enroll` has changed something devboxd has yet to start on, `0600` |
| `/run/devboxd.lock` | An empty file, `0600`, that an `enroll` or a leave locks while it changes the files above, until the next boot |
| `/var/lib/devbox/projects`, `keys`, `build`, `watch`, `proxy` and `seal.json` beside it | What runs your projects, and [what each holds](projects.md#where-it-keeps-things) |
| `/var/lib/devbox/databases` | The [databases](databases.md#where-it-keeps-things) devboxd runs |
| `/var/log/devbox/actions.log` | One line for each op a trusted hub asked for, `0600`, in a directory only root opens |
| `/etc/systemd/system/devboxd.service` | The unit |

Neither the code nor the token reaches the unit, the settings, the output or the journal. Run it again to update: with the same flags it changes no setting, and without `DEVBOX_JOIN` it keeps the token it has. To join again with a new code once devboxd is installed, run `DEVBOX_JOIN=<code> sudo --preserve-env=DEVBOX_JOIN devboxd enroll --hub https://hub.example.com` with the other flags you gave. `journalctl -u devboxd` shows what devboxd says.

## Root ops a hub can ask for

A hub whose key a machine trusts can ask root there for thirteen ops, and for nothing else. Six run [projects](projects.md): `project`, `remove-project`, `deploy`, `project-log`, `project-secret` and `backup-project`. Three run [databases](databases.md): `database`, `backup-database` and `remove-database`. The others look after the machine: `restart-unit` restarts one system service that runs a process there, or that failed, `reboot` reboots a moment after it answers, `updates` installs security updates (with `unattended-upgrade` on apt, which it says when it is missing, or `dnf upgrade --security`) in a unit of their own, `devbox-updates.service`, one run at a time, and `journal` reads up to 500 of a unit's last journal lines, cut to what a socket carries.

The machine decides which: `--ops restart-unit,journal` names them, with a comma between, and without `--ops` it allows none. A `daemon.json` that names an op this devboxd does not do still loads: devboxd allows the rest and says once which it ignored.

A unit is a name that ends in `.service`. `restart-unit` restarts a service that has a running process, or one that failed, and never devboxd's own or `devbox-updates.service`. devboxd reads the unit's `ActiveState`, `SubState` and `Type` with one `systemctl show`. A unit that is `active (running)`, or `activating (auto-restart)`, which is systemd waiting to start a crashed service again, gets `systemctl try-restart`, which never starts a stopped unit.

A `failed` unit of any type but oneshot gets `systemctl restart`, the one case where devboxd starts a unit, and that includes a failed job a timer started.

Everything else gets 409, and nothing runs: a unit with `Type=oneshot`, in any state, with a reason of its own; an `active (exited)` unit of any type, which is what `RemainAfterExit=yes` leaves once its command ends, as with `rc-local.service` once a machine's `/etc/rc.local` has run without error at boot, since a restart would run that command again as root (had it failed, the unit is `failed` and gets `restart`); a unit that is starting, reloading or stopping; a stopped unit; one systemd does not know; and one whose state, sub-state or type systemctl does not say in 3 seconds.

A restart reaches more than the one unit, in both directions. systemd starts the stopped units the service's own unit files name in `Wants=`, `Upholds=`, `Requires=` and `BindsTo=`, and it restarts every active unit that names this one in `Requires=`, `Requisite=`, `BindsTo=` or `PartOf=`. Active there includes a oneshot or a `RemainAfterExit=yes` unit that has exited, so systemd runs that unit's commands again as root, though devboxd refuses a restart of that same unit by name.

So a machine that allows `restart-unit` lets a hub restart any service with a running process, not only the ones devbox installs. `user@1000.service` is one while that user is logged in or lingers: its restart stops and starts every `systemctl --user` service of that user, which on a machine where T3 Code runs as `t3code.service` ends every agent session T3 runs.

A restart systemd does not finish in 25 seconds gets 504, since systemd may still be at it.

Each request needs a signature from a trusted key over a nonce devboxd handed out in the last minute. devboxd writes a line to `/var/log/devbox/actions.log`, with the time, the op, what it names and the fingerprint of the key that signed it, before it runs anything, and a second line with how it went, even when the socket drops while the op runs. It never writes a token, a secret or a journal's text there. It writes nothing for a `project-log`, which changes nothing and which a page asks for every few seconds while it follows a deploy.

Before each write it checks that the directory, which `enroll` makes, is a directory root owns and not a link, and the log a file root owns and not a link, and sets them back to `0700` and `0600`. When either is not, it writes nothing and runs nothing. On Linux it opens the log only inside the directory it has open, never by its path. Anyone who can write in `/var/log`, which on Ubuntu is the `syslog` group, can put something of their own at `/var/log/devbox` and so make every op refuse. That fails closed: nothing runs until root removes it.

A hub asks with `POST /api/machines/<name>/restart-unit` and `{"unit": "<name>.service"}`, `POST …/reboot`, `POST …/updates`, and `GET …/journal?unit=<name>.service&lines=<1 to 500>`, and `GET /api/machines` lists the ops a machine allows as `host.ops`.

In a journal's lines, devboxd puts `[redacted]` for passwords, secrets, tokens, API keys and passphrases it knows by the name beside them, passwords in URLs, private keys, JWTs, Tailscale sign-in links, the pairing link and QR code T3 Code prints when it starts, and tokens with a well-known prefix such as GitHub's or AWS's. This is best effort and no guarantee: a secret a service prints with nothing to tell it by still reaches the hub.

Only the Worker reaches devboxd for now. The hub on a machine asks its spoke, which takes none of these.

## Stop or remove the daemon

`sudo devboxd disconnect` stops and disables the service and keeps every file, and `sudo devboxd enroll --hub <the same hub>` starts it again. `sudo devboxd uninstall` removes the binary, the unit, `/var/log/devbox`, and the files devboxd wrote in `/etc/devbox` and `/var/lib/devbox`, each by name. It removes those two directories only once they are empty, so a directory that holds anything else stays, with that file in it. It finishes after an install that stopped half way. `--etc` and `--state` take only a full path with no `.` or `..` part. `disconnect` is safe to run twice. Each release of devboxd is tagged `devboxd-v<version>` and holds both binaries and `SHA256SUMS`. Its notes come from `packages/daemon/CHANGELOG.md`.

## Move a machine from its spoke to devboxd

One command moves a machine to devboxd under the name it has. T3 Code and every agent session go on running, since no step touches T3 Code's unit. It needs a devbox there that has `devbox workspace`, and says so before it changes anything when there is none. `devbox update` installs it, and restarts T3 Code only when T3 Code has a new version. Make a code on the Worker's page for the machine's own name, such as `edge-7`, and run this on `edge-7`, where `dev` is the user T3 Code and the agents run as:

```sh
curl -fsSL https://raw.githubusercontent.com/PunGrumpy/devbox/main/daemon.sh | DEVBOX_JOIN=<code> sudo --preserve-env=DEVBOX_JOIN sh -s -- --hub https://hub.example.com --trust=<hub key> --workspace dev --ops workspace
```

A code for another name leaves the spoke's name behind on the page, offline, until you remove it there.

`enroll` first asks `dev`'s own devbox whether the spoke can go, and changes nothing when it cannot. It refuses while a `devbox up` or another run a hub asked for is going, when the spoke answers a hub or trusts a key this command does not name, and when `dev`'s systemd manager does not answer. Then it trades the code, starts devboxd, and runs `devbox workspace adopt` as `dev`, which starts `devbox-workspace.service` and removes the spoke's unit, its join token and its flags. If devboxd was here before under a second name, such as `edge-7-root`, the hub forgets that name in the same trade. Last, `enroll` waits up to a minute for the workspace agent to connect, and says so.

If it stops anywhere, run the same command again, code and all. It finishes what is left, spends no code twice, and changes nothing once it is done. When the hub took the code but its answer was lost, it says to make a new code for the machine and run it again with that.

`--ops workspace` lets the hub ask for what it asked the spoke, such as Apply and Update. Those run as `dev`, never as root. Without it the page only reads that side. If `dev` has passwordless sudo, anything that runs as `dev` can become root, so on such a machine a workspace request is as good as root. Add root ops beside it with a comma, such as `--ops workspace,restart-unit,journal`.

Once devboxd carries `dev`, a run of `enroll` without `--workspace` is refused, so it cannot drop the workspace by accident. `--workspace none` gives it up.

To undo it, make a new code for the same name, then run the first line as any user with sudo and the rest as `dev`, with the flags you set the machine up with:

```sh
sudo devboxd uninstall
devbox workspace release
DEVBOX_JOIN=<new code> devbox up <your flags> --spoke --hub-url https://hub.example.com --trust=<hub key>
```
