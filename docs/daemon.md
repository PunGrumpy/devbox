# Run the daemon as root

`devboxd` runs as root on a server and reports to a [hub on Cloudflare](cloudflare.md): its disks, processes, system services, listening ports and pending updates. It runs your [projects](projects.md) and [databases](databases.md), and does what else you let the hub ask for. A [hub on a machine](hub.md) does not reach it.

A hub reads a report of 256 KiB at most, so devboxd leaves out processes, ports, services and disks where they do not fit, and when projects and databases alone are longer than that, the page keeps what it last read and says so until a report fits again.

## Install the daemon as root

The server needs Linux with systemd, on x86_64 or aarch64. A Mac [joins without `devboxd`](machine.md#what-a-mac-does-not-have).

1. On the hub, open **New machine** and pick **A server I have**.
2. Type its name and select **Make the command**.
3. Run the command on the server within ten minutes:

```sh
curl -fsSL https://raw.githubusercontent.com/PunGrumpy/devbox/main/daemon.sh | DEVBOX_JOIN=<code> sudo --preserve-env=DEVBOX_JOIN sh -s -- --hub https://hub.example.com --trust=<hub key> --name edge-7 --ops project,deploy,journal
```

Keep the page open. It says when the server is connected and leads to **New project** on it. When the server runs no Docker service, the page says so first, with the command that installs Docker on Ubuntu, or Debian 13 and newer, and a link to Docker's own page for anything else. If you closed the page, type the server's name there again.

The command allows every [op](#root-ops-a-hub-can-ask-for) the page offers but `reboot`. Select **Change** beside what the hub may do to pick others.

> [!IMPORTANT]
> A new code for a name stops the token that name held before. On a machine that runs a [spoke](manage-machines.md#vitals-updates-and-pairing), either [move it to devboxd](#move-a-machine-from-its-spoke-to-devboxd), or give devboxd a name of its own, such as `edge-7-root`.

### Update it, or change what it allows

Run the install command again without `DEVBOX_JOIN=<code>` to update. devboxd keeps its token, and your projects go on serving.

Run again for the same hub, `enroll` keeps each `--trust`, `--name` and `--ops` you leave out. devboxd 0.2.0 and older keep none of them, so give it every flag again. A list you give replaces the whole one before, and `enroll` says which keys and ops the machine loses. Give `none` as the whole list to give all of them up. Another hub gets none of them, and the ops go too when `--trust` names none of the keys that had them. Where the page needs an op the machine does not allow, it shows the full command to run there as root, with `--workspace` on a machine whose [workspace devboxd carries](#move-a-machine-from-its-spoke-to-devboxd):

```sh
sudo devboxd enroll --hub https://hub.example.com --trust=<hub key> --name edge-7 --ops project,deploy,journal,restart-unit
```

`journalctl -u devboxd` shows what devboxd says. `--binary <path>` gives `daemon.sh` a build of your own, made with `bun run build`.

### What the install does

`daemon.sh` downloads the build for the machine and `SHA256SUMS` from this repo's latest release, or `DEVBOX_REPO`'s, over https alone. It checks the sum, tries the binary, installs it, and runs `devboxd enroll` with the rest of its arguments. `enroll` trades the code for a join token and starts `devboxd.service`.

The code goes in `DEVBOX_JOIN`, since a command line shows in the process list and in sudo's log. `daemon.sh` and `enroll` both refuse a code in an argument. The code works once.

| Path | What it holds |
| --- | --- |
| `/usr/local/bin/devboxd` | The binary |
| `/etc/systemd/system/devboxd.service` | The unit |
| `/etc/devbox/daemon.json` | The hub, the keys devboxd trusts and the ops it allows, `0600` |
| `/etc/devbox/workspace` | With `--workspace`, the user whose side devboxd carries |
| `/var/lib/devbox/hub-join` | The join token, `0600` |
| `/var/lib/devbox/hub-join-traded` | The hub that gave the token, and the SHA-256 of the code and of the token, `0600` |
| `/var/lib/devbox/unloaded` | There only while devboxd has yet to start on a change |
| `/run/devboxd.lock` | A lock, while `enroll` or a leave changes these files |
| `/run/devboxd` | With `--workspace`, the socket that user's agent connects to |
| `~/.config/devbox/workspace-hub` | In that user's home, the public key of the hub that asked last. The agent makes the [marks of its accounts](manage-machines.md#which-accounts-are-the-same) for that hub |
| `/var/log/devbox/actions.log` | A line for each op a hub asked for, `0600`. It starts anew at 16 MiB, and the last four stay beside it |

Projects and their backups have [paths of their own](projects.md#where-it-keeps-things), and so do [databases](databases.md#where-it-keeps-things).

## Root ops a hub can ask for

A machine does only the ops `--ops` names, with a comma between. One that was never given `--ops` does none.

| Op | What it lets the hub do |
| --- | --- |
| `project` | Set up a [project](projects.md) or change it, and deploy it. This runs code the hub chooses, in a container |
| `deploy` | Deploy the newest version of a project that is there, or go back to the release before |
| `project-log` | Read what a deploy said, and what the project's container says |
| `project-secret` | Write or remove a project's secret, and never read one |
| `backup-project` | Back up a project's folders now. The hub cannot see or change where to |
| `remove-project` | Take a project off the machine, and leave its data and secrets |
| `database` | Make or update a [database](databases.md), and connect a project to it or disconnect it |
| `backup-database` | Dump a database now, and restore a dump into a new one. devboxd 0.2.0 and older do not have this op, and `enroll` refuses the whole list when it names one |
| `remove-database` | Take a database off the machine, and leave its volume |
| `restart-unit` | [Restart a system service](#what-a-restart-does) |
| `journal` | Read up to 500 of a service's last journal lines |
| `connections` | Read [what the machine talks to](#what-the-machine-talks-to). devboxd 0.2.0 and older do not have this op, and `enroll` refuses the whole list when it names one |
| `updates` | Install security updates, with `unattended-upgrade` or `dnf upgrade --security` |
| `reboot` | Reboot the machine |
| `workspace` | Ask the user `--workspace` names for what a [spoke](manage-machines.md) does, such as Apply, Update, [backups of what agents remember](backup.md) and [clearing disk space](clean.md#from-the-hub) |

Each request needs a signature from a trusted key over a nonce devboxd handed out in the last minute.

Before it runs an op, devboxd writes a line to `/var/log/devbox/actions.log`: when, what, and the fingerprint of the key that signed it. A second line says how it went. It writes nothing for `project-log`, which a page asks for every few seconds. When it cannot write there, or when someone other than root owns the log or its directory, it runs nothing until root puts that right. A key that asks for more than 120 such things in a minute, or writes more than 1,000 secrets, gets 429 for the rest.

For a request to clear, that line holds the name of the list and the numbers or kinds picked from it. The names behind the numbers, and every path, stay out of the log.

In a journal, devboxd puts `[redacted]` for what it can tell is a password, a token, a key or a sign-in link.

> [!WARNING]
> devboxd can miss a secret in a journal or a project's log. One that a service prints with nothing to tell it by still reaches the hub.

### What the machine talks to

With `connections` in `--ops`, devboxd looks once a minute at the TCP connections the machine's own kernel knows. It reads `/proc`, for the machine and for each container, and asks docker which container is whose. It sends nothing to find a host or a port, and asks no DNS server.

For each connection it keeps who holds it here, the address at the other end, the port, and when it last saw it. The holder is a project, a database, devbox's proxy, a systemd service, or else a process by the name it gave itself. A connection shorter than a minute can come and go unseen.

The address of a visitor never leaves the machine. devboxd only counts them, whoever serves the site:

- Whoever comes in at port 80 or 443 is a visitor, whatever the address.
- Whoever comes in at a container from a public address is a visitor too, at any port, since docker may have moved it. An address is public when it is not loopback, private, a carrier's or a tailnet's, link-local or unique local.

Every other address is told: whoever comes in at another port of the machine, as with ssh, a private or tailnet address at a container, and all that goes out. So a site the machine itself serves at another port, such as 8080, does tell who visits it.

devboxd keeps this for 24 hours in memory and never on disk, so a restart of devboxd forgets it. It keeps at most 500 entries, and one answer holds about 300 of them. The answer says when some were left out. Those open now come first, then the newest. The hub stores none of it, and only an [owner](hub.md#let-other-people-in) can ask.

A machine that was enrolled before devboxd had this op does not get it by an update. To turn it on, run `devboxd enroll` again with `connections` added to the list in `--ops`. To turn it off, run it again without. devboxd then stops looking, and forgets what it saw.

### What a restart does

`restart-unit` restarts any system service that runs a process, or one that failed, and not only those devbox installs. It never starts a service someone stopped. It refuses a `Type=oneshot` unit and one that is `active (exited)`, since a restart would run their commands again as root. It refuses devboxd itself and `devbox-updates.service`. A restart that takes longer than 25 seconds answers 504 and may still finish.

> [!WARNING]
> A restart reaches more than the one unit. systemd also restarts every active unit that names it in `Requires=`, `Requisite=`, `BindsTo=` or `PartOf=`, oneshot units too, whose commands then run again as root, and starts the stopped units it wants or requires. A restart of `user@1000.service` ends every agent session of a T3 Code that runs as that user's service.

## Stop or remove the daemon

| Command | What it does |
| --- | --- |
| `sudo devboxd disconnect` | Stops and disables the service, and keeps every file |
| `sudo systemctl enable --now devboxd` | Starts it again, as it was |
| `sudo devboxd uninstall` | Removes the binary, the unit, the log and devboxd's settings |

`uninstall` leaves your projects and databases running, with their data. Remove those on the hub first if you want them gone. If it stops half way, run it again.

## Move a machine from its spoke to devboxd

One command moves a machine to devboxd under the name it has. T3 Code and every agent session go on running.

1. Open the machine's page on the hub. Above its overview is a warning that says what the hub cannot see there. Select **Make the command**.
2. Pick what the hub may do there, with **Change**.
3. Run the command on the machine within ten minutes, as the user T3 Code and the agents run as:

```sh
curl -fsSL https://raw.githubusercontent.com/PunGrumpy/devbox/main/install.sh | DEVBOX_JOIN=<code> sh -s -- up --root --ops project,deploy,journal,workspace
```

It updates devbox, runs `daemon.sh` through sudo, and keeps every other flag of the last [`devbox up`](machine.md#what-runs-as-root).

When that user may not use sudo, someone who may runs this, where `dev` is the user. Its devbox has to be up to date:

```sh
curl -fsSL https://raw.githubusercontent.com/PunGrumpy/devbox/main/daemon.sh | DEVBOX_JOIN=<code> sudo --preserve-env=DEVBOX_JOIN sh -s -- --hub https://hub.example.com --trust=<hub key> --workspace dev --ops workspace
```

`enroll` first checks that the spoke can go, and changes nothing when it cannot, such as while a run goes or when the spoke trusts a key this command does not name. Then devboxd takes over, and the spoke's unit, token and flags are removed. If it stops anywhere, run the same command again, code and all.

`--ops workspace` lets the hub ask for what it asked the spoke. Those requests run as `dev`. Without it the page only reads: the machine still looks once a day at [what can be cleared](clean.md#from-the-hub) and says how much, and clears nothing for the hub. It also gives the hub [the list of its skills](manage-machines.md#the-list-of-its-skills), with their descriptions. Add root ops with a comma, such as `--ops workspace,restart-unit,journal`.

> [!WARNING]
> If `dev` has sudo without a password, a workspace request is as good as root.

A later `enroll` needs `--workspace dev` too, or it refuses. `--workspace none` gives the workspace up.

To undo the move, make a new code for the same name. Run the first line as any user with sudo, and the rest as `dev`:

```sh
sudo devboxd uninstall
devbox workspace release
DEVBOX_JOIN=<new code> devbox up --no-root --spoke --hub-url https://hub.example.com --trust=<hub key>
```
