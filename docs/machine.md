# Set up a machine

This page covers `devbox up`: how to install it, its flags, what it changes on a machine, and how to update.

## Install

```sh
curl -fsSL https://raw.githubusercontent.com/PunGrumpy/devbox/main/install.sh | sh -s -- up
```

`install.sh` installs Bun when it is missing, clones this repo into `$DEVBOX_HOME` (default `~/.devbox`) or fast-forwards it, installs the CLI's dependencies, writes a `devbox` wrapper to `~/.local/bin`, and runs `devbox` with its arguments. Run it again to update. `DEVBOX_REPO` clones from somewhere else.

Bun's installer needs `unzip`. When Bun and `unzip` are both missing, `install.sh` installs `unzip` with `apt-get` if you are root or have passwordless sudo. Otherwise it stops and prints the command for an admin to run: `sudo apt-get install -y unzip`.

## Flags of `devbox up`

```sh
devbox up --name edge-7 --data /persist --apps t3 --public-url https://edge-7.example.com
```

`devbox up` reads the machine as it is, changes only what differs, and says what it changed. A second run prints `No changes`.

| Flag | Default | What it sets |
| --- | --- | --- |
| `--name` | the hostname | The environment name T3 Code shows, as `PRETTY_HOSTNAME` in `/etc/machine-info`. |
| `--data` | `$HOME` | The directory that survives a rebuild. T3 Code, mise, Rust, Claude Code and agent skills keep their data here. |
| `--public-url` | none | The origin an edge proxy serves the machine on. T3 then runs behind a proxy that gives it this host, so OAuth and pairing URLs use it. |
| `--port` | `3773` | The port T3 Code answers on, directly or through the proxy. |
| `--host` | `0.0.0.0` | The address T3 Code listens on, so every interface. With `--public-url`, the proxy listens there and T3 on `127.0.0.1` behind it. |
| `--base-dir` | `<data>/.t3` | T3 Code's data directory. |
| `--workspace` | `<data>` | The working directory for agent sessions. |
| `--channel` | `nightly` | The npm dist-tag T3 Code installs and updates from. |
| `--hub` | off | Also keeps [`devbox hub`](hub.md#see-your-machines) running, on `--host` when that is one address and on `127.0.0.1` otherwise. |
| `--spoke` | off | Also keeps [`devbox spoke`](manage-machines.md#vitals-updates-and-pairing) running on port 3782, where the hub reads load, CPU, memory, disk and network. |
| `--trust` | none | With `--spoke`, a hub key that `devbox hub key` prints. That hub may update devbox and T3 Code here, change the agents, apps, tools and skills this machine has, and have this machine install devbox on another over ssh. Repeatable. Write it as `--trust=<key>`, since a key can start with `-`. |
| `--tunnel` | off | Also keeps a [Cloudflare Tunnel](remote-access.md#reach-t3-without-tailscale) running with the token in `~/.config/cloudflared/token`. |
| `--apps` | none | [Apps](apps.md) to run: `pick`, `none`, or a comma-separated list of `t3`, `rex`, `herdr`, `orca`, `agent-browser`, `board`, `capy`. Saved in `<data>`, so later runs ask nothing. Name `t3` for T3 Code: a machine that names no app gets none, unless it [already has T3 Code](apps.md#a-machine-without-t3-code). `--rex` still works and means `--apps rex` on a machine that has saved no apps yet, with `t3` beside it where the machine already has T3 Code. |
| `--supervisor` | `auto` | What keeps T3 running: a systemd system unit when systemd and passwordless sudo exist, else a systemd user unit, else a detached process. On a machine that already runs T3 Code or devbox's units in one scope, `auto` keeps that scope. A user unit without `--public-url` is T3's own `t3code.service`. |
| `--agents` | ask once | The agent CLIs to install: `pick`, `none`, or a list like `claude,codex`. Saved in `<data>`, so later runs ask nothing. |
| `--tools` | `go,rust` | [Languages and tools](agents.md#tools) mise installs: `pick`, `none`, or a comma-separated list of `node`, `python`, `uv`, `go`, `rust`, `deno`, `pnpm`, `java`, `zig`, `terraform`, `kubectl`. Saved in `<data>`, so later runs ask nothing. |
| `--skills` | none | [Agent skills](agents.md#skills) on GitHub to install for the chosen agents: `pick`, `none`, or a comma-separated list of `owner/repo`, for every skill in a repo, and `owner/repo@skill`, for one. The [ids it took before](agents.md#skills), such as `tstack`, still work. Saved in `<data>`, so later runs ask nothing. |
| `--no-setup` | setup runs | Skips the slow setup that runs after T3 starts. |

## What `devbox up` does

Each run of `devbox up` does the following:

- Sets Git to log in to github.com through `gh`, in `~/.gitconfig`. It sets no name, email or signing, so [set your own](#your-git-name-and-email).
- With passwordless sudo, writes `/etc/machine-info` and `/etc/profile.d/devbox.sh`, which puts the languages and what `bun add -g` and `cargo install` add on `PATH`, and keeps tool data in `--data` for login shells. Without it, it skips both with a note.
- When `--data` is not `$HOME`, links `~/.agents` into it, `~/.config/gh` once a gh login is saved there, and `~/.config/git` once `config` is saved there.
- Turns on `"linkedEnvironmentsEnabled"` in `<base dir>/userdata/settings.json`, which `t3 environment link` needs on the machine being linked. It keeps every other key, creates the file with mode 600 when it is missing, and leaves a file that is not a JSON object alone with a note. A running T3 reads the file when it changes, so this does not restart it.
- Installs or updates T3 Code from npm into `<data>/.local`, and installs the [agent CLIs](agents.md#agent-clis) you chose that are missing.
- When `~/.config/devbox/backup/env` sets `RESTIC_REPOSITORY`, installs `restic` and `sqlite3` with apt if they are missing, and enables a nightly backup timer. See [Back up agent memory](backup.md). Without that file it prints one line saying backups are off.
- Keeps `devbox serve` running under the supervisor, and restarts it when T3 Code updates or the flags change. It waits until T3 answers on the port. New devbox code in this checkout restarts the hub and the spoke, whose units carry `DEVBOX_REVISION`, the git tree of `packages`, unless git cannot read that tree, as in a compiled devbox. It never restarts `devbox serve` or T3 Code, because that ends every agent session, so `serve` runs new code from its next restart, when T3 Code updates, an agent CLI is installed or the flags change. A run that stops halfway leaves the restarts it still had to do in `~/.config/devbox/owed`, and the next run does them.
- With a systemd user unit and no `--public-url`, runs T3 as T3's own `t3code.service` instead, because T3 Connect starts only there. See [T3's own service](#t3s-own-service).
- Keeps one unit of each name, and one T3 Code. `--supervisor auto` keeps the scope a machine already uses: one that holds a unit devbox wrote, or T3's own `t3code.service` in the user scope. Passwordless sudo that starts or stops working never moves it, and a machine whose scope stops working fails with what to do.

  With units in both scopes, as an older devbox could leave, it keeps the scope whose T3 Code serves the base dir, read from T3's `<base dir>/userdata/server-runtime.json` and `ps`. When those cannot tell, it keeps the scope where systemd runs T3 Code: an active `t3code.service`, else the one scope with an active `devbox.service`, else the user scope that holds `t3code.service`. So the live T3 Code keeps running.

  An explicit `--supervisor system` or `--supervisor user` moves the machine. A run in one scope stops, disables and deletes each unit devbox wrote in the other (`devbox.service`, `devbox-hub.service`, `devbox-spoke.service`, `devbox-backup.service` and `.timer`, `devbox-board.service`, `cloudflared-t3.service`) before T3 starts, and when devbox runs T3 Code as `devbox.service` it hands `t3code.service` back with `t3 service uninstall` and deletes only its own drop-in. `--supervisor detached` does the same with the units in both scopes, and a machine that moves from a detached process to a unit stops that process first.

  A move ends every agent session once, because two T3 servers cannot share the port and the base dir, and `up` says so. A system unit needs passwordless sudo to go. Without it, a system unit that is active or enabled stops the run before T3 Code starts in the user scope, and `up` prints the commands that remove the system units. One that is disabled and stopped stays, `up` prints one line with the command that removes it, and a later run with sudo removes it.

## What `devbox serve` does

`devbox serve` takes the same flags. It probes user namespaces and turns off Chrome's sandbox when the machine blocks them, starts the proxy when `--public-url` is set, and runs `t3 serve`. Once T3 answers it installs the browser's libraries with apt, the [chosen tools](agents.md#tools) and Starship with [mise](https://mise.jdx.dev/) (and `gh` when the machine has none), [`cafe`](https://git.cafe) with the bun in `<data>/.bun` when there is one, updates the agent CLIs it keeps current, and installs the [chosen skills](agents.md#skills) for the chosen agents that take skills. It also sets up [the shell](#shell). That never blocks T3.

Logs of a detached `devbox serve` go to `<data>/.devbox-logs/serve.log`. A `devbox.service` unit logs to the journal: `journalctl -u devbox` or `journalctl --user -u devbox`.

## Your Git name and email

Agents commit with the name and email Git has on the machine. Set them once:

```sh
git config --global user.name "Mona Lisa"
git config --global user.email mona@example.com
```

When `--data` is not `$HOME`, `~/.gitconfig` can be lost in a rebuild. Save the settings in `<data>/.config/git/config` instead, and the next `devbox up` links `~/.config/git` to that directory:

```sh
mkdir -p /persist/.config/git
git config --file /persist/.config/git/config user.name "Mona Lisa"
git config --file /persist/.config/git/config user.email mona@example.com
```

An older devbox set its author's name and email, and turned signing off. `devbox up` no longer writes those settings and does not remove them, so check yours with `git config --global --list`.

## Your own agent rules

Write the rules your agents follow on every project in `<data>/.config/devbox/AGENTS.md`. When Claude Code is one of the agents and that file exists, `devbox serve` links `CLAUDE.md` to it in every Claude home: `$CLAUDE_CONFIG_DIR`, and the `homePath` of each Claude provider instance in T3's `settings.json`. Without the file, devbox links nothing.

Because they are links, an edit to the file reaches every home at once. devbox replaces a `CLAUDE.md` that is an exact copy of the file, and leaves any other `CLAUDE.md` or link alone with a note.

An older devbox linked every home to [`packages/cli/instructions/AGENTS.md`](../packages/cli/instructions/AGENTS.md), its author's rules. Those links stay until you write your own file. The next run then moves them to it. To have no rules, delete the `CLAUDE.md` links.

## Update a machine

```sh
devbox update
```

`devbox update` takes no flags. It reads the flags of the last `devbox up` from `~/.config/devbox/machine.json` and does four things in order:

1. Updates devbox itself, as the install command does: it fast-forwards the checkout devbox runs from to its upstream and, when that brings new code, installs the CLI's dependencies. A run that stops before they are installed leaves them to the next one. When devbox cannot start without them, as after an update that brings a new package, run the install command again. A checkout git cannot read, such as one that is not a git repository, or one that cannot fast-forward because it has commits of its own, stays on the code it has, and the command says why and goes on. A compiled devbox runs from no checkout and skips this step.
2. Updates mise itself. A mise that a package manager installed refuses, and the command says so and goes on.
3. Runs `mise upgrade`, which moves every tool set to `latest`, `lts` or a version prefix. A tool pinned to an exact version stays where it is.
4. Runs `devbox up` again with the recorded flags, on devbox's new code, which installs the newest T3 Code and restarts it. When step 1 brought new code, it also restarts the hub and the spoke, so they run it too.

Run it when no agent is working, because step 4 restarts T3 Code and step 3 can replace a runtime a build is using. It does not upgrade operating system packages, so leave that to the system's own updater. Step 4 can still install a package `devbox up` needs, such as the libraries a browser runs on, when the user has passwordless `sudo`. On a machine that `devbox up` never set up, it fails and changes nothing.

The **Update** button on the [hub](manage-machines.md#vitals-updates-and-pairing) runs `devbox update` on the machine, all four steps, so a new devbox reaches every machine without ssh.

## A machine with t3os

[t3os](https://github.com/pingdotgg/t3os) is Ubuntu 26.04 with the settings, screens and tools agents need. devbox runs on it, installed by t3os or laid over an Ubuntu you had. The hub shows both, such as `Ubuntu 26.04 · t3os 0.0.5`, once the machine runs [`devboxd`](daemon.md), which reads the version from `/var/lib/t3os/history.jsonl`. devbox never installs or updates t3os. On the machine, tell an agent to run `t3os update` and follow it.

t3os brings its own T3 Code, as [T3's own service](#t3s-own-service), and `devbox up` keeps it there. Three things differ from a plain Ubuntu:

- **The channel.** t3os installs the stable T3 Code, and `devbox up` installs `nightly` unless you say otherwise. Pass `--channel latest` to stay on stable.
- **The browser's sandbox.** t3os lets Chrome keep its sandbox. If you lay it over a machine devbox had set up without one, run `devbox up` again with your flags, so `t3code.service` gets the sandbox back.
- **The firewall.** The internet reaches only SSH. To serve a project's domains from the machine, [open ports 80 and 443](projects.md#open-the-ports-on-t3os).

## T3's own service

On a systemd user unit without `--public-url`, `devbox up` runs `t3 service install --base-dir <base dir>`, which writes `~/.config/systemd/user/t3code.service`. T3 Connect, the relay that `t3 up --connect` turns on, opens only under that service. Only one server can own `<base dir>/userdata`, so `devbox up` stops, disables and deletes a `devbox.service` user unit left from before. The other way, when `--public-url` or `--supervisor system` makes devbox run T3 Code as `devbox.service`, it runs `t3 service uninstall --base-dir <base dir>` and deletes `t3code.service.d/devbox.conf`.

T3 rewrites its unit on every update, so devbox never edits it. It writes `~/.config/systemd/user/t3code.service.d/devbox.conf` instead, with what `devbox serve` gives `t3 serve`: `PATH`, `SHELL=/bin/bash`, the browser sandbox setting, `T3CODE_PORT`, and the workspace as the working directory. `devbox up` restarts `t3code.service` when that file changes, when T3 Code updates, or when it is not running, and then runs [the setup](#what-devbox-serve-does) itself. `<base dir>/service.env` is T3's: `t3 up` keeps the network choice there, and a value it sets wins over the drop-in. `--host` does not reach this unit: T3 Connect refuses a link whose origin is a named address, so T3 listens where `t3 up` says (`--lan` for every interface, loopback otherwise), and `devbox up` probes `127.0.0.1`. T3 logs to `<base dir>/userdata/logs/boot-service.log`, and `systemctl --user status t3code.service` shows the unit.

## Shell

`devbox serve` gives you zsh with a [Starship](https://starship.rs) prompt that is devbox's own. Colors and the font come from your own terminal app.

```
edge-7 ~/Developments/devbox main !? ↑2
[•]                                                              48s
```

- The first line is the machine's name, so a devbox never looks like your laptop, then the directory and the git branch. After the branch come a rebase or a merge left half done, the files not committed (`!` changed, `+` staged, `?` new, `-` deleted, `=` in conflict) and the commits not pushed or not pulled.
- The line you type on starts with devbox's mark, `[•]`. Its dot is red after a command that failed, and the exit code stands at the right.
- A command that ran two seconds or longer leaves its time at the right.
- The window's title is the machine's name and the directory, or the command while one runs, so tabs on different machines tell themselves apart.
- Up and Down walk only the history that starts with what you have typed.

- With passwordless sudo it installs zsh with apt and makes it your login shell. Without it, it prints the command for an admin to run.
- It writes `~/.zshenv`, `~/.zprofile` and `~/.zshrc` as two lines that source the file of the same name in [`packages/cli/shell/`](../packages/cli/shell) in this checkout, and links `~/.config/starship.toml` to the one there. An installer that adds a line to `~/.zshrc`, as many do, adds it to this machine's file, not to the checkout. devbox keeps every line after its `source` line, rewrites that line when the checkout moves, turns a link an older devbox made into the file, and leaves a file that is not its own alone with a note. Put settings for one machine after that line, or in `~/.zshrc.local`.
- `~/.zshenv` sets `PATH` for every zsh, so `ssh <machine> <command>` finds the same tools as a login shell.
- T3 Code and its agents keep `SHELL=/bin/bash`, so agent commands run as before.
