# Set up a machine

`devbox up` sets up a machine you code on: your agents, apps, languages and skills. It runs on Linux, and on a Mac [with less](#what-a-mac-does-not-have). A server that only runs [projects](projects.md) needs [`devboxd`](daemon.md#install-the-daemon-as-root) and not this.

## Install

Run this as the user your agents will run as:

```sh
curl -fsSL https://raw.githubusercontent.com/PunGrumpy/devbox/main/install.sh | sh -s -- up --agents claude,codex
```

`install.sh` installs Bun when it is missing, clones this repo into `$DEVBOX_HOME` (default `~/.devbox`), puts `devbox` in `~/.local/bin`, and runs `devbox` with its arguments. `DEVBOX_REPO` clones from somewhere else.

It needs `git`, and Bun's installer needs `unzip`. Without one of them and without passwordless sudo, `install.sh` stops and prints the command for an admin to run.

> [!WARNING]
> With `--apps t3`, T3 Code can listen on every interface of the machine. On one the internet reaches, [keep it on the tailnet](remote-access.md#keep-t3-on-the-tailnet-only).

Then [set your Git name and email](#your-git-name-and-email), and [sign in to each agent](agents.md#agent-clis).

## Flags of `devbox up`

```sh
devbox up --name edge-7 --agents claude,codex --apps t3 --tools node,python
```

`devbox up` changes only what differs, and says what it changed. A second run prints `No changes`. The defaults below are for a first run. After that, a flag you leave out [keeps what it was](#what-stays-when-you-run-it-again).

What the machine gets:

| Flag | Default | What it sets |
| --- | --- | --- |
| `--agents` | ask once | The [agent CLIs](agents.md#agent-clis): `pick`, `none`, or a list like `claude,codex`. Without a terminal, none |
| `--apps` | none | The [apps](apps.md): `pick`, `none`, or a list of `t3`, `rex`, `herdr`, `orca`, `agent-browser`, `board`, `capy` |
| `--tools` | none | The [languages and tools](agents.md#tools): `pick`, `none`, or a list of `node`, `python`, `uv`, `go`, `rust`, `deno`, `pnpm`, `java`, `zig`, `terraform`, `kubectl` and any other name [mise](https://mise.jdx.dev/registry.html) has |
| `--skills` | none | The [skills](agents.md#skills): `pick`, `none`, or a list of `owner/repo` and `owner/repo@skill` |
| `--name` | the hostname | The name T3 Code shows |
| `--data` | `$HOME` | The directory that survives a rebuild. T3 Code, mise, Rust, Claude Code and agent skills keep their data here |
| `--remove` | none | Agents, apps, tools and skills to take off, such as `herdr,go`. The rest of each list stays |
| `--no-setup` | setup runs | Skips the [setup](#what-devbox-serve-does) that installs tools and skills |

How a hub reaches it:

| Flag | Default | What it sets |
| --- | --- | --- |
| `--spoke` | off | Keeps [`devbox spoke`](manage-machines.md#vitals-updates-and-pairing) running on port 3782, which reports to a hub |
| `--trust` | none | With `--spoke`, the key of a hub that may [change this machine](manage-machines.md#vitals-updates-and-pairing). Repeatable, and it adds to the keys trusted before. Write it as `--trust=<key>`, since a key can start with `-` |
| `--hub-url` | none | With `--spoke`, the [hub on Cloudflare](cloudflare.md#join-a-machine-you-code-on) to report to |
| `--join` | none | The one-time code from that hub. `DEVBOX_JOIN` holds it as well, and keeps it out of the process list |
| `--root` | ask | With `--hub-url`, installs [`devboxd` as root](#what-runs-as-root) in place of the spoke. `--no-root` keeps the spoke |
| `--ops` | `workspace` | With devboxd, the [ops](daemon.md#root-ops-a-hub-can-ask-for) that hub may ask for, with a comma between, or `none` |
| `--hub` | off | Keeps [`devbox hub`](hub.md#see-your-machines) running on this machine |

How T3 Code runs:

| Flag | Default | What it sets |
| --- | --- | --- |
| `--host` | `0.0.0.0` | The address T3 Code listens on, so every interface. [Listen on the tailnet only](remote-access.md#keep-t3-on-the-tailnet-only) on a machine others can reach |
| `--port` | `3773` | The port T3 Code answers on |
| `--public-url` | none | The origin an edge proxy serves the machine on. T3 Code then runs behind a proxy that gives it this host |
| `--tunnel` | off | Keeps a [Cloudflare Tunnel](remote-access.md#reach-t3-without-tailscale) running |
| `--base-dir` | `<data>/.t3` | T3 Code's data directory |
| `--workspace` | `<data>` | The working directory for agent sessions |
| `--channel` | `nightly` | The npm dist-tag T3 Code installs and updates from |
| `--supervisor` | `auto` | What keeps T3 Code running: `system`, `user` or `detached`. See [Units](#units) |
| `--restart` | off | Restarts T3 Code without asking when the run has to, which ends the agent sessions open in it |

`--rex` is from before `--apps` and means `--apps rex` on a machine that has saved no apps.

## What runs as root

T3 Code, the agents and the tools run as the user who runs `devbox up`. Beside them, `devbox up` can install [`devboxd`](daemon.md), which runs as root. A [hub on Cloudflare](cloudflare.md#join-a-machine-you-code-on) then sees the machine's services, ports and updates, and can run projects and databases on it.

With `--hub-url` and a join code, on Linux with systemd, `devbox up` settles this before it changes anything:

- On a terminal it says which files devboxd writes and what the hub may ask it for, and asks. Enter is yes. Where sudo needs your password, sudo then asks for it.
- Without a terminal it installs devboxd where sudo needs no password, and says so. Where sudo needs one, it sets up [`devbox spoke`](manage-machines.md#vitals-updates-and-pairing), which runs as you.
- With `--root` it asks nothing. When the machine cannot run devboxd, it stops and says why.
- With `--no-root` it sets up the spoke.

A machine that has a spoke keeps it through `devbox update`, a run from the hub's page and a `devbox up` without a terminal. Only your yes or `--root` [moves it to devboxd](daemon.md#move-a-machine-from-its-spoke-to-devboxd). Until then `devbox up` ends with a warning that says what the hub cannot see there, and the command that adds it. The machine's page has the same warning, with a button that makes the command.

When the install of devboxd fails, the run stops and says why. Run the same command again once that is fixed, code and all. It goes on from where it stopped.

As root, `devbox up` installs no devboxd. T3 Code and every agent would run as root, so it says how to make a user and run it as them.

## What stays when you run it again

A line you paste changes what it names and nothing else:

- A flag you leave out keeps what the last `devbox up` set, and the run says which. Turn one off by name: `--no-hub`, `--no-spoke`, `--no-tunnel`, `--setup`, `--public-url none` or `--hub-url none`. `--public-url none` turns the tunnel off too.
- The lists come along to a new `--data`, and the apps you drop on the way leave the old one. The rest of the old one stays as it is, T3 Code's threads in `.t3` and Claude Code's login and history in `.claude` too. The run says what did not come along and what is still in use there.
- The first `--data` other than `$HOME` takes `~/.agents` with it when both are on one disk. In every other move `devbox up` copies no folder that agents may be writing to. When the new place lacks what `~/.agents`, `~/.config/gh` or `~/.config/git` lead to, it stops before it changes anything, with exit code 2, and prints the commands that copy it. End the open agent sessions, run them, then run the same `devbox up` again. When both places have the folder, the new one's is used and the other stays.
- `--agents`, `--apps`, `--tools` and `--skills` each name a whole list. When one leaves out something the machine has, `devbox up` says what would go and asks.
- An older devbox gave a machine Claude Code, Codex, Go and Rust when you named none. The first run of a newer one keeps those the machine still has, says so and saves them as your choice. An agent that devbox installed and whose command is gone comes back too, and `devbox up --remove codex` then takes Codex off.
- When a run has to restart T3 Code while agent sessions are open, it asks. A new T3 Code version alone waits for `devbox update` or `--restart`.

Without a terminal, `devbox up` stops there with exit code 2 and prints what to add: `--remove` with the names to take off, or `--restart`. A run you start from the hub's page does not ask, since you chose there.

## What `devbox up` does

- Installs the agents, apps, tools and skills you chose, and removes the ones you dropped. A skill you changed is [moved aside and not deleted](agents.md#drop-a-skill).
- Installs or updates T3 Code when it is one of the apps, and waits until it answers.
- Has Git log in to github.com through `gh`.
- With passwordless sudo, puts the languages on `PATH` for login shells, in `/etc/profile.d/devbox.sh`.
- When `--data` is not `$HOME`, links `~/.agents`, `~/.config/gh` and `~/.config/git` into it.
- Turns on `"linkedEnvironmentsEnabled"` in T3 Code's settings, which `t3 environment link` needs on the machine being linked.
- Turns on nightly [backups](backup.md) once you have set them up.

It restarts T3 Code only when T3 Code updates, an agent is installed or a flag it runs with changes, since that ends every agent session. A run that stops halfway leaves the rest to the next one.

### Units

`--supervisor auto` keeps T3 Code in a systemd system unit when there is passwordless sudo, else in a user unit, else in a detached process. A machine that already runs devbox's units in one scope stays there. To move it, pass `--supervisor system` or `--supervisor user`.

> [!WARNING]
> A move ends every agent session, since two T3 Code servers cannot share the port and the data.

Without sudo, a run that would have to remove a system unit stops before it starts T3 Code, and prints the commands to run.

## What `devbox serve` does

`devbox up` keeps `devbox serve` running. It runs T3 Code, and once that answers it installs the chosen tools, the browser's libraries, the chosen skills and [the shell](#shell), and updates the agents from npm. That never holds up T3 Code. It turns off Chrome's sandbox only on a machine that blocks user namespaces.

Its log is `journalctl -u devbox` or `journalctl --user -u devbox`, and `<data>/.devbox-logs/serve.log` without systemd.

## Your Git name and email

Agents commit with the name and email Git has on the machine. devbox sets none, so set them once:

```sh
git config --global user.name "Mona Lisa"
git config --global user.email mona@example.com
```

A machine an older devbox set up may still commit in its author's name, unsigned. Check yours with `git config --global --list`.

When `--data` is not `$HOME`, `~/.gitconfig` can be lost in a rebuild. Save the settings under `--data` instead, and the next `devbox up` links `~/.config/git` to them:

```sh
mkdir -p /persist/.config/git
git config --file /persist/.config/git/config user.name "Mona Lisa"
git config --file /persist/.config/git/config user.email mona@example.com
```

## Your own agent rules

Write the rules Claude Code follows on every project in `<data>/.config/devbox/AGENTS.md`. devbox links `CLAUDE.md` to it in every Claude home: `$CLAUDE_CONFIG_DIR`, and the `homePath` of each Claude provider in T3 Code's settings. An edit then reaches every home at once. devbox leaves a `CLAUDE.md` of your own alone, with a note. On a machine an older devbox set up, `CLAUDE.md` may still link to its author's rules. Write your own file, or delete the links.

To have the same rules on every machine, put them in [a set of dotfiles](dotfiles.md) as `AGENTS.md`.

## Update a machine

```sh
devbox update
```

Run it when no agent is working. It restarts T3 Code when there is a new version, and can replace a runtime a build is using. It takes no flags, since it uses those of the last `devbox up`:

1. Updates devbox itself. A checkout that cannot fast-forward stays on the code it has, and the command says so and goes on.
2. Updates mise.
3. Runs `mise upgrade`, which leaves a tool pinned to an exact version where it is.
4. Runs `devbox up` with the recorded flags, which installs the newest T3 Code.

An older devbox knows only the tools with a name [of devbox's own](agents.md#tools). When you go back to one, `devbox up` says which of the others it leaves out. They stay installed and on the saved list, so the next newer devbox has them again. Change the tools there meanwhile, and they are off the list and yours to take off.

It does not upgrade the operating system's packages. When devbox cannot start after an update, run the [install command](#install) again. **Update** on the [hub](manage-machines.md#vitals-updates-and-pairing) runs the same command.

## A machine with t3os

[t3os](https://github.com/pingdotgg/t3os) is Ubuntu 26.04 with the settings, screens and tools agents need. devbox runs on it, and never installs or updates it. On the machine, tell an agent to run `t3os update` and follow it. Three things differ from a plain Ubuntu:

- **The channel.** t3os installs the stable T3 Code, and `devbox up` installs `nightly` unless you say otherwise. Pass `--channel latest` to stay on stable.
- **The browser's sandbox.** If you lay t3os over a machine devbox had set up, run `devbox up` again, so Chrome gets its sandbox back.
- **The firewall.** The internet reaches only SSH. To serve a project's domains from the machine, [open ports 80 and 443](projects.md#open-the-ports-on-t3os).

The machine's page on the hub says [which t3os it runs and what its own check found](manage-machines.md#a-machine-with-t3os-on-the-hub).

## What a Mac does not have

A Mac joins a hub like any machine you code on. `devbox up` puts your agents, apps, tools and skills there, and the hub shows its CPU, memory, disk and agents, updates devbox there and changes what it has. This is what it lacks, and what to do in its place:

| Not on a Mac | Why | Instead |
| --- | --- | --- |
| [Projects](projects.md) and [databases](databases.md), and the services, ports, disks, processes and system updates of the machine | [`devboxd`](daemon.md) runs only on Linux with systemd | Run them on a Linux server. The hub sees the Mac through `devbox spoke` |
| Anything that starts by itself: `devbox spoke`, T3 Code, `devbox hub` and a tunnel | devbox keeps them running with systemd | Start each one again after a restart, T3 Code with `devbox up`, and the spoke also after an update |
| [Storage](clean.md) and `devbox clean` | devbox cannot look at a Mac yet | Clear the Mac yourself |
| Who can log in, on the **Users** tab | devbox reads it from Linux's own files | The tab still changes agents, apps, tools and skills |
| Nightly [backups](backup.md), and setting them up from the hub | A systemd timer starts them | [Set them up by hand](backup.md#by-hand), and run `devbox backup run` from cron |
| [Rex Server](apps.md#rex-server) and [Orca](apps.md#orca) | devbox sets them up on Linux only | Run them on a Linux machine |
| Capy and Board as services | A systemd user service keeps them running | `devbox up` installs them, and prints the command that runs each |
| Network speed, in the usage of the machine | devbox reads it from Linux's `/proc` | Look at Activity Monitor |

To connect the Mac to a hub on Cloudflare, run the command from **New machine**. Then start the spoke with that hub's address and key, and keep it running:

```sh
devbox spoke --hub-url https://hub.example.com --trust=<hub key>
```

## T3's own service

In a user unit without `--public-url`, devbox runs T3 Code as T3's own `t3code.service`, since [T3 Connect](remote-access.md#turn-on-t3-connect) works only there. `systemctl --user status t3code.service` shows it, and its log is `<base dir>/userdata/logs/boot-service.log`.

`--host` does not reach this unit. T3 Code listens where `t3 up` says: `--lan` for every interface, loopback otherwise. devbox writes its part to `~/.config/systemd/user/t3code.service.d/devbox.conf`, and a value in T3's `<base dir>/service.env` wins over it.

## Shell

`devbox serve` gives you zsh with a [Starship](https://starship.rs) prompt. With passwordless sudo it installs zsh and makes it your login shell. Without it, it prints the command for an admin to run.

```
edge-7 ~/Developments/devbox main !? ↑2
[•]                                                              48s
```

- The first line is the machine's name, the directory and the git branch. Then come the files not committed (`!` changed, `+` staged, `?` new, `-` deleted, `=` in conflict) and the commits not pushed or not pulled.
- The dot in `[•]` is red after a command that failed. A command that ran two seconds or longer leaves its time at the right.
- Up and Down walk only the history that starts with what you have typed.

`~/.zshenv`, `~/.zprofile` and `~/.zshrc` each source a file in [`packages/cli/shell/`](../packages/cli/shell). Put your own settings after that line, or in `~/.zshrc.local`, and devbox keeps them. A file that is not devbox's is left alone, with a note.

To have your own shell on every machine, [keep your dotfiles on the hub](dotfiles.md). A file your set holds is then the set's, and devbox gives the machine only those it lacks. A set without a `.zshrc` keeps devbox's.

T3 Code and its agents keep `SHELL=/bin/bash`.
