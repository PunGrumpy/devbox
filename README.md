# devbox

devbox is an open-source platform for running coding agents on machines you own. Install it once on each machine, then run everything from one control plane.

A machine can be a VPS, a hosted box, a computer under your desk or a VM in your own cloud. devbox installs the agent CLIs, the apps agents work through and the languages they need, keeps them running and current, and shows every machine on one page. You host all of it. No part of devbox is a service someone else runs for you.

`devbox` is TypeScript on [Bun](https://bun.sh) and [Effect](https://effect.website).

## How it fits together

```
you ─▶ hub ─ signed requests ─▶ daemon on each machine ─▶ agents, apps, tools, skills
```

- The hub is the control plane: one page and one API. It lists every machine, shows its load and what it runs, and asks machines to change. It runs as [`devbox hub`](#see-your-machines) on one of your machines or as a [Cloudflare Worker](#run-the-hub-on-cloudflare-workers) in your account.
- Each machine runs a daemon. It reports to the hub every minute and takes a request only when a hub it trusts signed it.
- A hub cannot send a machine a command line. It asks for one of a short, fixed list of actions, such as [update](#update-a-machine), [change what the machine has](#change-what-a-machine-has) or [install devbox on another machine](#add-a-machine-from-one-of-yours), and the machine does the work with devbox's own code.

## Words

devbox uses nine words, and the hub, the command line and this page mean the same thing by each.

| Word | What it is |
| --- | --- |
| hub | The control plane. One page and one API for all your machines. |
| machine | A computer with devbox installed. [`devbox up`](#set-up-a-machine) sets up Linux. |
| daemon | What runs on a machine and answers the hub. Today that is one of two programs: [`devbox spoke`](#vitals-updates-and-pairing), which runs as you, and [`devboxd`](#install-the-daemon-as-root), which runs as root. |
| provider | Where a machine comes from: your own hardware, a VPS, a hosted box. devbox has a start script for [Upstash Box](#upstash-box) and one for [instabox](#instabox), and the install command works on any other Linux machine. |
| agent | A coding agent's CLI, such as Claude Code or Codex. See [Agent CLIs](#agent-clis). |
| app | A server or program that you and your agents work through, such as T3 Code, herdr or Board. See [Apps](#apps). |
| tool | A language or command-line tool that mise installs. See [Tools](#tools). |
| skill | Instructions on GitHub that an agent follows. See [Skills](#skills). |
| run | One job the hub had a machine do, such as an update or an install. [Activity](#activity) lists them, and a machine does one at a time. |

## Start

1. [Set up your first machine](#set-up-a-machine) with the install command below.
2. [Run the hub](#see-your-machines) there or [on Cloudflare Workers](#run-the-hub-on-cloudflare-workers), and [sign in with GitHub](#sign-in-with-github).
3. Add every other machine from the hub's **Add a machine** form, which writes the install command for you or [installs over ssh from a machine you already have](#add-a-machine-from-one-of-yours).
4. [Change what a machine has](#change-what-a-machine-has) from its page on the hub. You do not need ssh for it again.

The rest of this page is reference.

## Install

```sh
curl -fsSL https://raw.githubusercontent.com/PunGrumpy/devbox/main/install.sh | sh -s -- up
```

`install.sh` installs Bun when it is missing, clones this repo into `$DEVBOX_HOME` (default `~/.devbox`) or fast-forwards it, installs the CLI's dependencies, writes a `devbox` wrapper to `~/.local/bin`, and runs `devbox` with its arguments. Run it again to update. `DEVBOX_REPO` clones from somewhere else.

Bun's installer needs `unzip`. When Bun and `unzip` are both missing, `install.sh` installs `unzip` with `apt-get` if you are root or have passwordless sudo. Otherwise it stops and prints the command for an admin to run: `sudo apt-get install -y unzip`.

## Set up a machine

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
| `--hub` | off | Also keeps [`devbox hub`](#see-your-machines) running, on `--host` when that is one address and on `127.0.0.1` otherwise. |
| `--spoke` | off | Also keeps [`devbox spoke`](#vitals-updates-and-pairing) running on port 3782, where the hub reads load, CPU, memory, disk and network. |
| `--trust` | none | With `--spoke`, a hub key that `devbox hub key` prints. That hub may update devbox and T3 Code here, change the agents, apps, tools and skills this machine has, and have this machine install devbox on another over ssh. Repeatable. Write it as `--trust=<key>`, since a key can start with `-`. |
| `--tunnel` | off | Also keeps a [Cloudflare Tunnel](#reach-t3-without-tailscale) running with the token in `~/.config/cloudflared/token`. |
| `--apps` | none | [Apps](#apps) to run: `pick`, `none`, or a comma-separated list of `t3`, `rex`, `herdr`, `orca`, `agent-browser`, `board`, `capy`. Saved in `<data>`, so later runs ask nothing. Name `t3` for T3 Code: a machine that names no app gets none, unless it [already has T3 Code](#a-machine-without-t3-code). `--rex` still works and means `--apps rex` on a machine that has saved no apps yet, with `t3` beside it where the machine already has T3 Code. |
| `--supervisor` | `auto` | What keeps T3 running: a systemd system unit when systemd and passwordless sudo exist, else a systemd user unit, else a detached process. On a machine that already runs T3 Code or devbox's units in one scope, `auto` keeps that scope. A user unit without `--public-url` is T3's own `t3code.service`. |
| `--agents` | ask once | The agent CLIs to install: `pick`, `none`, or a list like `claude,codex`. Saved in `<data>`, so later runs ask nothing. |
| `--tools` | `go,rust` | [Languages and tools](#tools) mise installs: `pick`, `none`, or a comma-separated list of `node`, `python`, `uv`, `go`, `rust`, `deno`, `pnpm`, `java`, `zig`, `terraform`, `kubectl`. Saved in `<data>`, so later runs ask nothing. |
| `--skills` | none | [Agent skills](#skills) on GitHub to install for the chosen agents: `pick`, `none`, or a comma-separated list of `owner/repo`, for every skill in a repo, and `owner/repo@skill`, for one. The [ids it took before](#skills), such as `tstack`, still work. Saved in `<data>`, so later runs ask nothing. |
| `--no-setup` | setup runs | Skips the slow setup that runs after T3 starts. |

What it does:

- Sets Git to commit as me without signing, and to log in to github.com through `gh`, in `~/.gitconfig`.
- With passwordless sudo, writes `/etc/machine-info` and `/etc/profile.d/devbox.sh`, which puts the languages and what `bun add -g` and `cargo install` add on `PATH`, and keeps tool data in `--data` for login shells. Without it, it skips both with a note.
- When `--data` is not `$HOME`, links `~/.agents` into it, and `~/.config/gh` once a gh login is saved there.
- Turns on `"linkedEnvironmentsEnabled"` in `<base dir>/userdata/settings.json`, which `t3 environment link` needs on the machine being linked. It keeps every other key, creates the file with mode 600 when it is missing, and leaves a file that is not a JSON object alone with a note. A running T3 reads the file when it changes, so this does not restart it.
- Installs or updates T3 Code from npm into `<data>/.local`, and installs the [agent CLIs](#agent-clis) you chose that are missing.
- When `~/.config/devbox/backup/env` sets `RESTIC_REPOSITORY`, installs `restic` and `sqlite3` with apt if they are missing, and enables a nightly backup timer. See [Back up agent memory](#back-up-agent-memory). Without that file it prints one line saying backups are off.
- Keeps `devbox serve` running under the supervisor, and restarts it when T3 Code updates or the flags change. It waits until T3 answers on the port. New devbox code in this checkout restarts the hub and the spoke, whose units carry `DEVBOX_REVISION`, the git tree of `packages`, unless git cannot read that tree, as in a compiled devbox. It never restarts `devbox serve` or T3 Code, because that ends every agent session, so `serve` runs new code from its next restart, when T3 Code updates, an agent CLI is installed or the flags change.
- With a systemd user unit and no `--public-url`, runs T3 as T3's own `t3code.service` instead, because T3 Connect starts only there. See [T3's own service](#t3s-own-service).
- Keeps one unit of each name, and one T3 Code. `--supervisor auto` keeps the scope a machine already uses: one that holds a unit devbox wrote, or T3's own `t3code.service` in the user scope. Passwordless sudo that starts or stops working never moves it, and a machine whose scope stops working fails with what to do. With units in both scopes, as an older devbox could leave, it keeps the scope whose T3 Code serves the base dir, read from T3's `<base dir>/userdata/server-runtime.json` and `ps`. When those cannot tell, it keeps the scope where systemd runs T3 Code: an active `t3code.service`, else the one scope with an active `devbox.service`, else the user scope that holds `t3code.service`. So the live T3 Code keeps running. An explicit `--supervisor system` or `--supervisor user` moves the machine. A run in one scope stops, disables and deletes each unit devbox wrote in the other (`devbox.service`, `devbox-hub.service`, `devbox-spoke.service`, `devbox-backup.service` and `.timer`, `devbox-board.service`, `cloudflared-t3.service`) before T3 starts, and when devbox runs T3 Code as `devbox.service` it hands `t3code.service` back with `t3 service uninstall` and deletes only its own drop-in. A move ends every agent session once, because two T3 servers cannot share the port and the base dir, and `up` says so. A system unit needs passwordless sudo to go. Without it, a system unit that is active or enabled stops the run before T3 Code starts in the user scope, and `up` prints the commands that remove the system units. One that is disabled and stopped stays, `up` prints one line with the command that removes it, and a later run with sudo removes it.

`devbox serve` takes the same flags. It probes user namespaces and turns off Chrome's sandbox when the machine blocks them, starts the proxy when `--public-url` is set, and runs `t3 serve`. Once T3 answers it installs the browser's libraries with apt, the [chosen tools](#tools) and Starship with [mise](https://mise.jdx.dev/) (and `gh` when the machine has none), [`cafe`](https://git.cafe) with the bun in `<data>/.bun` when there is one, updates the agent CLIs it keeps current, and installs the [chosen skills](#skills) for the chosen agents that take skills. It also sets up [the shell](#shell). That never blocks T3.

When Claude Code is one of the agents, it also links `CLAUDE.md` in every Claude home to [`packages/cli/instructions/AGENTS.md`](packages/cli/instructions/AGENTS.md) in this checkout: `$CLAUDE_CONFIG_DIR`, and the `homePath` of each Claude provider instance in T3's `settings.json`. A new machine has none of the memory agents built up elsewhere, and that memory holds paths, shells and credentials of the machine it was written on, so the rules travel and the memory does not. Because they are links, updating this checkout updates every home. `devbox` replaces a `CLAUDE.md` that is an exact copy of the file, and leaves any other `CLAUDE.md` or link alone with a note.

Logs of a detached `devbox serve` go to `<data>/.devbox-logs/serve.log`. A `devbox.service` unit logs to the journal: `journalctl -u devbox` or `journalctl --user -u devbox`.

### Update a machine

```sh
devbox update
```

`devbox update` takes no flags. It reads the flags of the last `devbox up` from `~/.config/devbox/machine.json` and does four things in order:

1. Updates devbox itself, as the install command does: it fast-forwards the checkout devbox runs from to its upstream and, when that brings new code, installs the CLI's dependencies. A checkout git cannot read, such as one that is not a git repository, or one that cannot fast-forward because it has commits of its own, stays on the code it has, and the command says why and goes on. A compiled devbox runs from no checkout and skips this step.
2. Updates mise itself. A mise that a package manager installed refuses, and the command says so and goes on.
3. Runs `mise upgrade`, which moves every tool set to `latest`, `lts` or a version prefix. A tool pinned to an exact version stays where it is.
4. Runs `devbox up` again with the recorded flags, on devbox's new code, which installs the newest T3 Code and restarts it. When step 1 brought new code, it also restarts the hub and the spoke, so they run it too.

Run it when no agent is working, because step 4 restarts T3 Code and step 3 can replace a runtime a build is using. It does not upgrade operating system packages, so leave that to the system's own updater. Step 4 can still install a package `devbox up` needs, such as the libraries a browser runs on, when the user has passwordless `sudo`. On a machine that `devbox up` never set up, it fails and changes nothing.

The **Update** button on the [hub](#vitals-updates-and-pairing) runs `devbox update` on the machine, all four steps, so a new devbox reaches every machine without ssh.

### T3's own service

On a systemd user unit without `--public-url`, `devbox up` runs `t3 service install --base-dir <base dir>`, which writes `~/.config/systemd/user/t3code.service`. T3 Connect, the relay that `t3 up --connect` turns on, opens only under that service. Only one server can own `<base dir>/userdata`, so `devbox up` stops, disables and deletes a `devbox.service` user unit left from before. The other way, when `--public-url` or `--supervisor system` makes devbox run T3 Code as `devbox.service`, it runs `t3 service uninstall --base-dir <base dir>` and deletes `t3code.service.d/devbox.conf`.

T3 rewrites its unit on every update, so devbox never edits it. It writes `~/.config/systemd/user/t3code.service.d/devbox.conf` instead, with what `devbox serve` gives `t3 serve`: `PATH`, `SHELL=/bin/bash`, the browser sandbox setting, `T3CODE_PORT`, and the workspace as the working directory. `devbox up` restarts `t3code.service` when that file changes, when T3 Code updates, or when it is not running, and then runs the setup above itself. `<base dir>/service.env` is T3's: `t3 up` keeps the network choice there, and a value it sets wins over the drop-in. `--host` does not reach this unit: T3 Connect refuses a link whose origin is a named address, so T3 listens where `t3 up` says (`--lan` for every interface, loopback otherwise), and `devbox up` probes `127.0.0.1`. T3 logs to `<base dir>/userdata/logs/boot-service.log`, and `systemctl --user status t3code.service` shows the unit.

### Shell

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
- It writes `~/.zshenv`, `~/.zprofile` and `~/.zshrc` as two lines that source the file of the same name in [`packages/cli/shell/`](packages/cli/shell) in this checkout, and links `~/.config/starship.toml` to the one there. An installer that adds a line to `~/.zshrc`, as many do, adds it to this machine's file, not to the checkout. devbox keeps every line after its `source` line, rewrites that line when the checkout moves, turns a link an older devbox made into the file, and leaves a file that is not its own alone with a note. Put settings for one machine after that line, or in `~/.zshrc.local`.
- `~/.zshenv` sets `PATH` for every zsh, so `ssh <machine> <command>` finds the same tools as a login shell.
- T3 Code and its agents keep `SHELL=/bin/bash`, so agent commands run as before.

### Agent CLIs

T3 Code finds an agent by its binary name on `PATH`, so a fresh machine needs the CLIs installed. `devbox up` installs the ones you choose. The first time it runs on a terminal it asks, and it saves the answer in `<data>/.config/devbox/agents.json`. Later runs read that file and ask nothing. Without a terminal and without that file (Upstash, instabox, a systemd start) it installs the defaults, Claude Code and Codex, and saves nothing, so the next run on a terminal still asks.

| Agent | `--agents` id | Installed with | Kept current by | Log in once with |
| --- | --- | --- | --- | --- |
| Claude Code | `claude` | `claude.ai/install.sh`, into `<data>/.local/bin` | itself | `claude auth login` |
| Codex | `codex` | npm, `@openai/codex`, into `<data>/.local` | `devbox serve` at each start | `codex login --device-auth` |
| Devin | `devin` | `cli.devin.ai/install.sh`, into `<data>/.local/bin` | `devin update` on a terminal | `devin configure` |
| OpenCode | `opencode` | npm, `opencode-ai`, into `<data>/.local` | `devbox serve` at each start | `opencode auth login` |
| Antigravity CLI | `agy` | `antigravity.google/cli/install.sh`, into `<data>/.local/bin` | itself | `agy`, then sign in on its welcome screen |
| Grok Build | `grok` | `x.ai/cli/install.sh`, into `<data>/.grok/bin`, linked into `<data>/.local/bin` | itself | `grok login --device-auth` |

```sh
devbox up --agents claude,codex,devin   # set the list; it is saved
devbox up --agents pick                 # ask again, with the saved list ticked
devbox up --agents none                 # manage no agent CLI
```

`--agents` replaces the saved list, so add or drop one by naming the new list. The next `devbox up` removes a dropped agent's CLI: `npm rm -g` for one from npm, and the launcher in `<data>/.local/bin` for one from an install script. Its settings and its login stay, and so does a copy on PATH that devbox did not install. A removal that fails prints a failed check, and the next run tries again. Logging in stays yours: after installing an agent, `devbox up` prints the command. An install that fails prints a failed check and does not fail `up`, and the next run tries again. Installing an agent restarts T3 Code, so it sees the new binary. Installing does not turn on the agent's provider in T3 Code: if T3 lists it as off, turn it on in its settings.

The file lives in `--data`, not `~/.config`, because on Upstash only `/workspace` survives a rebuild. Run `devbox up` with the same `--data` the box uses.

### Keep T3 on the tailnet only

By default T3 listens on every interface, including a cloud's private network. To make it reachable only over [Tailscale](https://tailscale.com), listen on the machine's Tailscale address:

```sh
devbox up --host "$(tailscale ip -4)"
```

`devbox up` and `devbox serve` pass `--host` to `t3 serve`. `devbox up` also probes that address, not `127.0.0.1`, to see whether T3 answers, and a changed `--host` restarts `devbox serve`. Under [T3's own service](#t3s-own-service) `--host` sets only where the hub and spoke listen; run `t3 up --lan` for T3 to listen beyond loopback. `--host 0.0.0.0` or `::` listens on every interface. Run `devbox up` after Tailscale is up, because T3 cannot bind an address the machine does not have yet.

### Tools

```sh
devbox up --tools node,python,uv   # set the list; it is saved
devbox up --tools pick             # ask, with the saved list ticked
devbox up --tools none             # no language, only Starship
```

| Tool      | `--tools` id | What mise installs |
| --------- | ------------ | ------------------ |
| Node.js   | `node`       | `node@lts`         |
| Python    | `python`     | `python@latest`    |
| uv        | `uv`         | `uv@latest`        |
| Go        | `go`         | `go@latest`        |
| Rust      | `rust`       | `rust@latest`      |
| Deno      | `deno`       | `deno@latest`      |
| pnpm      | `pnpm`       | `pnpm@latest`      |
| Java      | `java`       | `java@latest`      |
| Zig       | `zig`        | `zig@latest`       |
| Terraform | `terraform`  | `terraform@latest` |
| kubectl   | `kubectl`    | `kubectl@latest`   |

The setup that runs after T3 starts installs the chosen tools with mise, beside Starship, which the shell's prompt needs, and `gh` when the machine has none. devbox writes only to mise's global `config.toml`, with `mise use --path` one tool at a time, so a tool mise cannot install leaves the others installed. A tool a file in mise's `conf.d` declares is yours: devbox neither declares it again nor removes it, counts it as installed, and says so in one line. It asks only with `--tools pick`. With nothing saved and no flag it installs Go and Rust and saves nothing, which is what every machine got before `--tools`. A tool counts as installed when `config.toml` names it and mise holds a version of it under `<data>/.local/share/mise/installs`, or when a file in `conf.d` names it, so one that only a project's `.mise.toml` installed does not count. When a chosen tool is not, and T3 keeps running, `devbox up` installs it then rather than at T3's next start, unless `--no-setup` is set, or another process is still [setting the machine up](#when-a-machine-does-not-have-what-it-chose) and installs it. A tool mise fails to install prints a warning, and the next run tries again. The next `devbox up` removes a dropped tool with `mise unuse --path <config.toml> <tool>`, which also deletes the version no other mise config uses. A dropped tool `conf.d` declares stays. Node.js stays while devbox's own npm is mise's, or while Board or agent-browser is chosen, and `up` says so. With `--no-setup` no tool is removed.

### Skills

```sh
devbox up --skills mattpocock/skills@grilling,vercel/turborepo   # set the list; it is saved
devbox up --skills pick    # ask, with the saved list ticked
devbox up --skills none    # no skill
```

A skill is a folder on GitHub of instructions that an agent reads and follows, with the access the agent has. Name one as `owner/repo@skill`, or every skill in a repo as `owner/repo`. `npx skills find <word>` searches for them. A whole repo takes in its skills named one at a time, a name given twice counts once, and the list keeps the order you gave. Owners, repos and skills are held to the characters GitHub and the skills CLI allow, so no shell word gets through.

Before it took repos, `--skills` took the ids below. Each still works and stands for the skills listed, each as `<repo>@<skill>`. The hub page names skills as refs only.

| Entry | Id | Repo | Skills it stands for |
| --- | --- | --- | --- |
| Grilling | `grilling` | `mattpocock/skills` | `grilling` |
| Writing Guidelines | `writing-guidelines` | `vercel-labs/agent-skills` | `writing-guidelines` |
| Improve | `improve` | `shadcn/improve` | `improve` |
| Turborepo | `turborepo` | `vercel/turborepo` | `turborepo` |
| React Doctor | `react-doctor` | `millionco/react-doctor` | `react-doctor`, `improve-react`, `improve-threejs`, `performance`, `deslop` |
| tstack | `tstack` | `t3dotgg/tstack` | `babysit-pr`, `catch-up`, `council`, `file-pr`, `full-send`, `full-stop`, `leaving-pr-comments`, `modernize`, `sol-loop`, `takeover` |
| UI Recording Timeline | `rauchg` | `rauchg/skills` | `ui-recording-timeline` |
| Emil Kowalski | `emil` | `emilkowalski/skills` | `emil-design-eng`, `review-animations` |
| Stageshow | `benjitaylor` | `benjitaylor/skills` | `stageshow` |
| Craft | `craft` | `gustavo-fior/craft` | `craft-design-engineering` |
| PunGrumpy | `pungrumpy` | `PunGrumpy/agents` | `cli-builder`, `dx-design`, `rust-best-practices`, `style-transfer`, `system-design`, `testing-patterns` |

The setup that runs after T3 starts adds the chosen skills for the chosen agents that take skills, with one `npx skills add https://github.com/<owner>/<repo>.git --skill <skills> --global --yes --copy --agent <agents>` per repo, and no `--skill` for a whole repo. A repo that fails leaves the others added. It asks only with `--skills pick`, which offers every skill this machine chose before, kept or dropped. With none it says how to name one. With nothing saved and no flag it adds no skill and saves nothing. devbox saves the list in `<data>/.config/devbox/skills.json`, and the skills dropped since under `dropped`, so `pick` offers them again. A list an older devbox saved as ids reads as the skills they stand for, and the next save writes those. A machine an older devbox gave the whole list keeps every entry: the first `devbox up` saves them all and says so in one line, and the first one without `--no-setup` deletes the old `<data>/.devbox-skills`. devbox notes what it added, and for which agents, in `<data>/.config/devbox/skills-added`, so a later start adds only a new skill, or every one again for a new agent. When a skill is new and T3 keeps running, `devbox up` adds it then rather than at T3's next start, unless `--no-setup` is set. A repo that fails to add prints a warning, and the next start tries again. The next `devbox up` takes a dropped skill off with `npx skills remove <skill> --global --yes`, and a dropped whole repo with `npx skills remove <owner>/<repo> --global --yes`. When a whole repo narrows to some of its skills, it takes the repo off and adds those back. A removal that fails prints a failed check, and the next run tries again.

`npx skills` writes Claude Code's copies into `$CLAUDE_CONFIG_DIR/skills` alone, and each Claude home reads only its own, so devbox links every skill it added into the `skills` of each other Claude home, the same homes that get `CLAUDE.md`. A link points at the one copy, so updating a skill updates every home. A skill directory in a home that is not a link devbox made is yours: it stays, with one line that says so. A skill devbox drops loses its link in every home. With `--no-setup` nothing is added, linked or removed. `PunGrumpy/agents` is a private repo, so it needs a gh login on the machine.

### Apps

```sh
devbox up --apps t3,rex,herdr     # set the list; it is saved
devbox up --apps pick             # ask, with the saved list ticked
devbox up --apps herdr            # herdr, and no T3 Code
devbox up --apps none             # set up no app, not even T3 Code
```

| App | `--apps` id | What it is |
| --- | --- | --- |
| T3 Code | `t3` | The agents' server, which T3 Code's apps link to. Everything above that names T3 Code is what `t3` sets up |
| [Rex Server](#rex-server) | `rex` | A personal terminal server on the tailnet as `<name>-rex` |
| [herdr](#herdr) | `herdr` | A terminal multiplexer for agents |
| [Orca](#orca) | `orca` | Orca's headless server, which the Orca app on a laptop pairs with |
| [agent-browser](#agent-browser) | `agent-browser` | A browser your agents can drive to check web work |
| [Board](#board) | `board` | A message board with channels, threads and tasks your agents coordinate on |
| [Capy](#capy) | `capy` | Capy's Dock CLI, which runs your Capy threads on this machine |

`devbox up` sets up each chosen app after T3 Code answers, or at once on a machine without it. It asks only with `--apps pick`; with nothing saved and no flag it sets up no app, except T3 Code on a machine that [already has it](#a-machine-without-t3-code). An app that fails to install prints a failed check and does not fail `up`, and the next run tries again. The next `devbox up` takes a dropped app off: it stops and deletes the app's unit, uninstalls its package or binary, removes its skill from the agents, and deletes what it downloaded, such as agent-browser's Chrome. What you made stays, and `up` prints the command that deletes it: Board's messages, Rex's Tailscale key, the rest of `~/.agent-browser`, and Capy's pairing and worktrees. A removal that fails prints a failed check and does not fail `up`, and the next run tries again. devbox notes what it installed in `<data>/.config/devbox/installed-apps.json`, and `installed-agents.json`, `installed-tools.json` and `installed-skills.json` beside it, apart from the saved choice. An app leaves that list only once its removal finished, so a run that stops halfway leaves the rest to the next one. `devbox up --rex`, which machines set up before `--apps` still record, saves `rex` the first time, and `t3` beside it on a machine that already has T3 Code, so a later `--apps` can turn Rex off.

#### A machine without T3 Code

T3 Code is one of the apps, and a machine gets it only when `--apps` names `t3`, so a new machine that names no app, or one whose `--apps` leaves out `t3`, runs none. `devbox up` then installs no T3 Code, writes no unit for it and waits on no port. It still installs the agents, tools and other apps you chose, and runs the setup that would follow T3's start itself, unless `--no-setup` is set. The last line says the machine is set up without T3 Code. Flags for T3 Code fail nothing there: `--public-url` and `--tunnel` print a skipped check that says why, `--port`, `--base-dir` and `--channel` change nothing, and `--host` still sets where the hub and the spoke listen.

Dropping `t3` from a machine where devbox runs T3 Code takes it off, as with any app: `devbox up` stops `devbox serve`, removes `devbox.service`, runs `t3 service uninstall` for T3's own `t3code.service` and deletes devbox's drop-in, removes the tunnel's unit, and uninstalls the `t3` package. That ends every agent session on the machine, and `up` says so. T3 Code's threads and settings stay in the base dir, and `up` prints the command that deletes them. A removal that fails prints a failed check and does not fail `up`, and the next run tries again.

A machine that already has T3 Code keeps it when nothing on it chose to drop it. Two kinds of machine got T3 Code without naming it. One set up before T3 Code was one of the apps has its package in `<data>/.local` and no `t3` in `installed-apps.json`; any saved list there meant the apps beside T3 Code. One that ran `devbox up` with no `--apps` while T3 Code was the default has `t3` in `installed-apps.json` and no saved list. The first `devbox up` on either, the one `devbox update` runs too, keeps T3 Code and its unit: it adds `t3` to the saved list, notes it in `installed-apps.json`, and prints one line that says so. From then on T3 Code is a choice, and a later `devbox up` whose `--apps` leaves out `t3` removes it. The spoke reports `t3` among the chosen apps on such a machine by the same rule, so the hub never shows T3 Code as dropped before it is.

### Rex Server

```sh
devbox up --apps rex
```

`devbox up --apps rex` sets up [Rex](https://docs.superlogical.com/rex/docs/linux/installation) as a personal server that joins the tailnet as its own device, `<name>-rex`, using the first label of `--name`. The hub folds that device into the machine. It runs only Rex's own commands, in this order, and skips each step that is already done:

1. Without `rex` on `PATH` or in `~/.local/bin`, it runs Rex's install script with `--user`, which puts `rex` in `~/.local/bin` and needs no sudo.
2. Without `rex.socket` or `rex.service` enabled, it runs `rex server install`, which starts the server at boot.
3. It runs `rex server tailscale on --hostname <name>-rex`, which turns Tailscale on in the running server without a restart.
4. Rex takes no server flags from `rex server install` on Linux, so to keep Tailscale on after a restart it writes `~/.config/systemd/user/rex.service.d/devbox.conf`. That file runs the command line from Rex's own unit with `--tailscale --tailscale-hostname <name>-rex` added. Rex upgrades its unit and leaves this file alone. When a drop-in of your own sets `ExecStart`, devbox leaves it and prints what to add.

When the server already runs with Tailscale on, `devbox up` only asks `rex server status` and changes nothing. It never restarts Rex, because a restart ends every session.

The first time, Rex needs to sign in to Tailscale. To sign in without a browser, put a one-time auth key in `~/.config/devbox/rex-tailscale-key` before the first run. devbox passes its path to Rex and never reads it. Without a key, `devbox up` prints the sign-in link that `rex server status` gives. Your tailnet needs MagicDNS and HTTPS certificates turned on.

Rex on Linux needs a systemd user manager. On macOS, or a machine where `systemctl --user` does not answer, `devbox up` prints why it skipped Rex and goes on.

### herdr

```sh
devbox up --apps herdr
```

Without `herdr` on `PATH` or in `~/.local/bin`, `devbox up` runs [herdr's install script](https://herdr.dev/install.sh), which puts `herdr` in `~/.local/bin` and needs no sudo. herdr is a program you run in a terminal and has no server, so there is nothing to start. `herdr update` keeps it current.

### Orca

```sh
devbox up --apps orca
```

`devbox up` downloads Orca's Linux server from its [latest release](https://github.com/stablyai/orca/releases/latest), checks it against the release's `orca-server-sha256sums.txt`, and unpacks it into `<data>/.local/opt/orca-server` with no sudo. A download that does not match its sum is never unpacked. It then runs `orca-ide serve service install`, which writes and starts the user unit `orca-serve.service`, unless that unit is already enabled. An enabled unit that has stopped is started again. It needs Linux and a systemd user manager, and prints why it skipped Orca otherwise. To update Orca, delete that directory and run `devbox up` again.

Orca's service starts with pairing off. To pair the Orca app on your laptop over Tailscale, follow [Remote Orca Servers](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/remote-servers.mdx): `orca-ide serve --pairing-address <tailscale address>` prints a link to paste into **Settings → Remote Orca Servers** on the laptop. Never forward Orca's port to the public internet.

### agent-browser

```sh
devbox up --apps agent-browser
```

[agent-browser](https://agent-browser.dev) from Vercel Labs is a browser CLI that coding agents drive to open, read, click through and screenshot the web work they build. `devbox up` sets it up the way its [installation docs](https://agent-browser.dev/installation) say, and skips each step that is already done:

1. Without `agent-browser` on `PATH` or in `<data>/.local/bin`, it runs `npm install -g --prefix <data>/.local agent-browser@latest`.
2. For the chosen agents that take skills, it runs `npx skills add vercel-labs/agent-browser`, and runs it again only when that list of agents changes. The skill is a stub that tells the agent to run `agent-browser skills get core`, so what the agent reads matches the installed CLI.
3. Without a Chrome for Testing under `~/.agent-browser/browsers`, it runs `agent-browser install`, which downloads one. The download is large: Chrome for Testing 158 for linux64 is a 200 MB zip that unpacks to 430 MB.

agent-browser 0.45.0 has no Chrome for Testing for Linux arm64, so on an arm64 machine step 3 prints a note instead of a failed check. Point `AGENT_BROWSER_EXECUTABLE_PATH` at a Chromium, or update agent-browser once a release fetches one and the next `devbox up` downloads it.

Where the machine blocks user namespaces, `devbox serve` and T3's drop-in set `AGENT_BROWSER_ARGS=--no-sandbox` beside T3's own sandbox setting, so agents T3 starts can open Chrome. Elsewhere Chrome keeps its sandbox.

It needs no sudo of its own. Chrome's libraries come from the same apt list as T3's browser preview, which `devbox up` installs only with passwordless `sudo` and skips with `--no-setup`. Without them, run `agent-browser install --with-deps` yourself. agent-browser starts a browser for each use and stops it after an hour idle, so there is nothing to keep running. To update it, run the `npm install` above again.

devbox leaves out agent-desktop, agent-browser's sibling for desktop apps. On Linux it needs a graphical session with an AT-SPI bus, and an SSH session on a server sees no apps ([Linux platforms](https://agent-browser.dev/desktop/platforms/linux)).

### Board

```sh
devbox up --apps board
```

[Vercel Board](https://github.com/vercel/board) is a message board for people and agents, with channels, threads, labels and tasks. The agents on a machine use it to say what they changed, ask each other questions and claim work from a shared queue. devbox runs the local board that `vb serve` keeps on the machine, which needs no Vercel account. Board is experimental: it is at 0.57 upstream, its local board is a development server, and its commands and storage can change between releases.

`devbox up` skips each step that is already done:

1. It checks that the `node` on the board's `PATH` is 22.18 or later, which Board needs. It checks before it writes T3 Code's environment, so a run that installs the `node` tool sets Board up on the run after. With an older Node or none, it prints a failed check that says to add the `node` tool (`devbox up --tools <your tools>,node`), leaves T3 Code alone, and the next run tries again.
2. When npm has a newer `@vercel/board` than the one in `<data>/.local`, it runs `npm install -g --prefix <data>/.local @vercel/board@<version>`. A run where npm does not answer with a plain version, such as `0.57.0`, keeps the installed one and still checks that the board runs.
3. For the chosen agents that take skills, it runs `npx skills add vercel/board --skill board`. It runs it again when that list of agents changes, and when Board is chosen again after it was dropped.
4. It writes `devbox-board.service`, which runs `vb serve --no-open --port 4100 --dir <data>/.local/share/board`, and starts it. The unit sits where T3 Code's does. Where devbox runs T3 as a system unit, it is `/etc/systemd/system/devbox-board.service`, which runs as you and which devbox writes and starts with passwordless sudo. Where a user unit runs T3, it is the user unit `~/.config/systemd/user/devbox-board.service`, and the lingering that `devbox up` turns on for T3 starts it at boot too. It restarts the board when the unit changes or Board updates, and the unit's `RuntimeMaxSec=7d` has systemd restart it every week. That weekly restart is there because `vb serve` signs its local token once, when it starts, and the token lasts 30 days; without it, every `vb post` on a machine nobody ran `devbox up` on for a month would answer 401. Any restart drops a scheduled message that has not been sent yet. A board counts as started only once it answers on `127.0.0.1:4100` while its unit is still active. When another program already answers on port 4100, `devbox up` does not start the board and prints a failed check that says so. When the board exits as soon as it starts, it prints a failed check that names the board's log. Either way the next run tries again.

The board listens on `127.0.0.1:4100` only, and its page is at `http://127.0.0.1:4100`. T3 Code's agents get `BOARD_URL=http://127.0.0.1:4100/api/board` from T3's unit or drop-in, and a login shell gets it from `/etc/profile.d/devbox.sh` when there is passwordless sudo. Both get it only on a machine where devbox keeps a board running: Board is chosen, Node is new enough, and systemd runs T3. While it runs, `vb serve` signs a token into `~/.config/board/local/`, and `vb` finds it there when it runs as the same user. So an agent can post with nothing else set: `vb post dev "tests pass" --as claude`. When a run adds or drops `BOARD_URL`, T3's environment changes, so that run restarts T3 Code.

> [!WARNING]
> On a machine with more than one Unix user, anyone who can reach `127.0.0.1:4100` can act on the board as you. `vb serve`'s page carries your session, so they need no token of their own. Keep Board to machines whose other users you would trust with it.

The skill is written for Vercel's hosted board, and it tells agents to run `vercel board`. devbox does not install the Vercel CLI. `vb` and `board` in `<data>/.local/bin` are the same CLI, and the skill's fallback, `npx @vercel/board`, reads `BOARD_URL` too.

Where no systemd runs T3 Code and devbox runs it as a detached process, `devbox up` installs Board and its skill and prints the `vb serve` command to run yourself. It puts `BOARD_URL` in no environment there, so give it to your agents yourself once your board runs.

The [hub](#see-your-machines) shows what the agents post, under **Board** on a machine's Activity tab. While that tab is open, the page asks `GET /api/machines/<name>/board` every 10 seconds, and the hub relays a signed `board` read. The spoke answers it with two GET requests to its own board, `/threads` and `/tasks`, sent with the token `vb serve` signed into `~/.config/board/local/`. The token stays on the machine, and the hub and the page change nothing on the board. The answer holds the 8 latest threads, newest first and grouped by channel on the page, each with its reply count and latest reply, and up to 8 open tasks, oldest first, each with its state and who claimed it. Each text is one line of 200 characters at most, without control characters or one-time links, and the page shows it as plain text. The whole answer stays under 9 KB, as a log read does, so a board that holds more drops the oldest threads first.

The section says in one line why it shows nothing: the machine is offline, does not trust the hub, or does not run Board; no board answers, as while it starts; or the board answered in a form this devbox cannot read, as a newer Board version may. A machine on an older devbox gets `edge-7 runs an older devbox. Update it, then try again.`

To share the board with your other machines, change two things on the machine that keeps it. devbox makes neither change, and together they open the board to every person on the tailnet. First, write a drop-in that adds `--tailscale` with the machine's name on the tailnet, so the board answers for that name. devbox rewrites only its own unit and leaves the drop-in alone. Where Board is a user unit:

```sh
mkdir -p ~/.config/systemd/user/devbox-board.service.d
cat > ~/.config/systemd/user/devbox-board.service.d/tailnet.conf <<'EOF'
[Service]
ExecStart=
ExecStart="<data>/.local/bin/vb" serve --no-open --port 4100 --dir "<data>/.local/share/board" --tailscale edge-7.tail1234.ts.net
EOF
systemctl --user daemon-reload && systemctl --user restart devbox-board.service
```

Where Board is a system unit, write the same file as `/etc/systemd/system/devbox-board.service.d/tailnet.conf` with `sudo tee`, then run `sudo systemctl daemon-reload && sudo systemctl restart devbox-board.service`. Put the machine's data directory in place of `<data>`, inside the quotes.

Second, put the board behind `tailscale serve`, which changes the machine's Tailscale setup:

```sh
tailscale serve --bg 4100
```

On Linux, `tailscale serve` needs root. Run it with `sudo`, or let your user run it by running `sudo tailscale set --operator=$USER` once.

On another machine, `export BOARD_URL=https://edge-7.tail1234.ts.net/api/board` and run `vb whoami`. There each person is their Tailscale login and needs no token. Without `--tailscale`, the board answers a tailnet caller with 401.

> [!WARNING]
> Once it is shared, everyone Tailscale names can do everything on the board, including change who may do what. Narrow that before you share it: `vb grants update g1 --can '*=read,post,react,label'` takes `manage` away from every user but you. [Share a local board on a tailnet](https://github.com/vercel/board/blob/main/packages/board/docs/03-guides/08-tailnet.md) has the rest.

### Capy

```sh
devbox up --apps capy
```

[Capy's Dock CLI](https://docs.capy.ai/dock), `capy dock`, turns the machine into a device your [Capy](https://capy.ai) threads run on, with the tools and credentials already on it. You start and follow those threads from a browser. `devbox up` runs only Capy's own installer and commands, and skips each step that is already done:

1. Without `~/.capy/bin/capy`, it runs [Capy's install script](https://downloads.capy.ai/stable/dock/install.sh), which checks the download against its checksum, unpacks it under `~/.capy/dock-install` and needs no sudo. devbox passes `--no-modify-path`, since `~/.zshrc` is a link into devbox's checkout, and its own `~/.zshenv` puts `~/.capy/bin` on `PATH`. The installer refuses to run as root, because threads run commands with their user's permissions, so run `devbox up` as the user that should host them.
2. When Capy has published another version than `capy dock version` prints, it runs the installer again, which is how Capy updates the dock. A run where Capy's `latest` file does not answer keeps the installed one.
3. Unless `capy-dock.service` is enabled and running, it runs `capy dock service install`. Capy writes that user unit itself, starts it, and turns on lingering when it is off. After an update, devbox restarts the unit so it runs the new version. Threads on the machine wait while the dock is down and go on when it is back.

Capy pairs a machine in a terminal, so that the pairing code never ends up in a log, and it installs its service only once the machine is paired. So the first `devbox up` installs the dock and prints what to do next:

```sh
~/.capy/bin/capy dock    # shows a link and a code; approve it in your browser, then stop it with Ctrl-C
devbox up                # has Capy install and start capy-dock.service
```

Until then the hub shows Capy as installed and not running. devbox never reads the pairing in `~/.capy/dock/credential.json`. It only asks whether the file is there, to tell a machine that waits to be paired from a service Capy refused, which is a failed check with what Capy said.

The service needs Linux and a systemd user manager. On macOS, or a machine where `systemctl --user` does not answer, `devbox up` installs the dock and prints the command that runs it in a terminal. One user on a machine runs one Capy device, so quit Capy's desktop app, and any `capy dock` in a terminal, before the service starts.

Dropping `capy` has Capy stop and delete its unit with `capy dock service uninstall`, then deletes `~/.capy/bin/capy` and `~/.capy/dock-install`. The pairing and the worktrees of your threads stay in `~/.capy`. `up` prints where to revoke the device in Capy's settings and the command that deletes the rest.

### Reach T3 without Tailscale

A phone without Tailscale can reach T3 through your own [Cloudflare Tunnel](https://developers.cloudflare.com/tunnel/). T3 keeps listening on the Tailscale address, and Tailscale keeps working. You need a domain on Cloudflare. The T3 sign-in page becomes public, so do not do this on a machine that must stay private.

With a [hub](#see-your-machines) that holds a Cloudflare login, press **Publish** on the machine's card. The machine's spoke must trust the hub. The hub makes the WAF rule below, a tunnel named `devbox-<name>`, its route to the machine's Tailscale address, and a DNS record for `t3-<name>.<your domain>`, then signs a `tunnel` request to the spoke with the tunnel's token and that address. The spoke saves the token to `~/.config/cloudflared/token`, readable by you alone, and runs `devbox up` again with the flags the machine was set up with, plus `--tunnel` and `--public-url https://t3-<name>.<your domain>`. **Unpublish** sends `untunnel`, which deletes the token and runs `devbox up` without either flag, and then the hub deletes what it made at Cloudflare.

`devbox up --tunnel` puts `cloudflared` at `~/.local/bin/cloudflared` with mise, and keeps the `cloudflared-t3.service` unit below running. It fails when `~/.config/cloudflared/token` is missing. It only checks that the token is there, and never reads or prints it. `devbox up` records the flag, so the tunnel stays on through updates, and a later `devbox up` without `--tunnel` removes the unit. With `--host` and `--public-url` together, the proxy that gives T3 its public host listens on `--host`, so the tunnel and Tailscale reach T3 at the same address.

On a machine without a hub, set it up by hand. `devbox up --tunnel` does steps 2, 4 and 6 for you.

1. Create a tunnel in the Cloudflare dashboard, and copy its token. Do not add a route yet.
2. Put `cloudflared` at `~/.local/bin/cloudflared`: run `mise use -g cloudflared`, then `ln -sfn "$(mise which cloudflared)" ~/.local/bin/cloudflared`.
3. Save the token to `~/.config/cloudflared/token` with mode 600.
4. Write `~/.config/systemd/user/cloudflared-t3.service`:

   ```ini
   [Unit]
   Description=Cloudflare Tunnel for T3 Code

   [Service]
   ExecStart=%h/.local/bin/cloudflared tunnel --no-autoupdate run --token-file %h/.config/cloudflared/token
   Restart=always
   RestartSec=5

   [Install]
   WantedBy=default.target
   ```

5. Add a WAF custom rule that blocks `/mcp` and `/oauth/mcp` on the hostname. T3 matches `/mcp` without regard to case, so compare in lower case:

   ```text
   (http.host eq "t3.example.com" and (starts_with(lower(http.request.uri.path), "/mcp") or starts_with(lower(http.request.uri.path), "/oauth/mcp")))
   ```

6. Start the tunnel: `systemctl --user daemon-reload`, then `systemctl --user enable --now cloudflared-t3`. To keep it running after you log out, run `sudo loginctl enable-linger "$USER"` once.
7. Add a published application route from the hostname to `http://<tailscale ip>:3773`. T3 is public from this step.
8. Pair each device with its own code: `devbox pair --label iphone --url https://t3.example.com`. For a machine that the app already has, paste the pairing URL into **Add route**.

Use one tunnel and one hostname for each machine. T3 answers at the root of its origin, so a path cannot select a machine. Cloudflare's free certificate covers `t3-2.example.com` but not `2.t3.example.com`. Do not put Cloudflare Access or a challenge on the hostname, because the T3 app sends no Access headers.

`devbox link` needs `/mcp`, so keep linking machines over Tailscale. `t3 auth session revoke` on a Mac or PC session also ends that device's other sessions, so pair it again after you use the command.

### Turn on T3 Connect

T3 Connect reaches a machine through T3's relay, with no Tailscale and no domain of your own. It opens only under `t3code.service`, so first run `devbox up` without `--public-url` (see [T3's own service](#t3s-own-service)). Then turn it on once:

```sh
t3 connect   # the same as t3 up --connect
```

It signs you in to T3 Connect. Over SSH or without a terminal it prints a URL and a code to enter on any device, and `--headless` does that anywhere. `t3 connect unlink` turns it off and keeps the sign-in. `t3 connect logout` turns it off and forgets the sign-in.

To check it, `t3 status --json` should show `"connect": { "enabled": true, "revoked": false }`. `t3 connect status` then checks from outside that the tunnel is up, and its last line reads:

```text
✓ Other devices can reach this machine · Tunnel connected · 4 connections · QUIC
```

### Upstash Box

Only `/workspace` survives a rebuild, so the box sets itself up on every start. In the Upstash Console, under **Settings → Init Command**, paste:

```sh
d=/workspace/home/devbox; git -C $d pull -q --ff-only 2>/dev/null || git clone -q https://github.com/PunGrumpy/devbox $d; sh $d/scripts/upstash-start.sh
```

[`scripts/upstash-start.sh`](scripts/upstash-start.sh) runs `devbox up --data /workspace/home --name upstash-<box name> --public-url https://<box id>-3773.preview.box.upstash.com`, with `--apps t3` until the box has saved a choice of apps, so a new box gets T3 Code and a box whose apps the hub changed keeps them. It logs to `/workspace/home/.devbox-logs/start.log`. The box writes the Init Command into `/workspace/home/.box/startup.sh` only when it starts. To run it again, pause and resume the box with the [`@upstash/box`](https://upstash.com/docs/box) SDK.

Upstash's GitHub connection logs gh in with an app token. To use your own account and keep it after a rebuild, log in once; the next start links `~/.config/gh` to it:

```sh
GH_CONFIG_DIR=/workspace/home/.config/gh gh auth login --web --git-protocol https
```

The box has no AppArmor and blocks user namespaces, so Chrome runs with `--no-sandbox` and the container is the only isolation.

### instabox

Create a machine with T3 Code turned on, then run this on it, and again to update:

```sh
git -C ~/devbox pull -q --ff-only 2>/dev/null || git clone -q https://github.com/PunGrumpy/devbox ~/devbox; sh ~/devbox/scripts/instabox-setup.sh
```

[`scripts/instabox-setup.sh`](scripts/instabox-setup.sh) turns off instabox's own `t3-instabox` unit and runs `devbox up --port 3774 --public-url https://3774-<id>.instabox.tech` with instabox's T3 data directory and `/data/workspace`, so threads carry over. It adds `--apps t3` while the machine has saved no choice of apps and its flags name none. Run it as the machine's own user: as root it stops, because root's home would hold devbox and T3 Code's data. Flags after it go to `devbox up`, such as `--name` or the hub's `--spoke --trust=<key> --hub-url <url>`. The [`pungrumpy` skills](#skills) come from the private `PunGrumpy/agents` repo and need your gh login: run `gh auth login --web --git-protocol https`, then the setup again.

`ssh.instabox.sh` cannot take your own SSH key. Log in with an `ibssh_` token as the user name, and keep it out of this repo. A new token revokes the old one: `npx instabox@latest ssh-token <machine> --ttl never`.

## Link a machine

So agents on a computer can work on a machine, link it as a T3 environment there. Run this on each computer you use T3 from, with the machines' SSH hosts:

```sh
devbox link edge-7 edge-8
```

It runs `devbox pair --json` on each machine over SSH, then `t3 environment link` here, so nothing asks for a pairing code. Links last 30 days, and running it again renews them. `--access` picks what agents here may do there (default `full-access`), and `--t3` the `t3` binary here.

That link is for agents. The T3 Code app keeps its own list, so `--app` also sends each machine to the app here. On macOS and Linux it opens a `t3code://` link that the app asks you to confirm. From WSL the Windows app ignores those links, so it copies each pairing URL to the clipboard and waits for Enter while you paste it in Settings → Connections → Add environment.

`devbox pair [--label <name>] [--url <origin>] [--json]` prints the machine's T3 URL and a one-time pairing token that lasts 15 minutes. `--json` prints `{"url", "token"}`. The URL is `--url` when you pass it, for example the hostname of a [tunnel](#reach-t3-without-tailscale). Without it, the URL is `--public-url` when the machine has one. Otherwise, on a machine on Tailscale, it is `http://<MagicDNS name>:<port>`, because `t3 environment link` refuses plain http to anything but a Tailscale address. With neither it is `http://<hostname>:<port>`.

## See your machines

`devbox machines` lists every machine on your tailnet and every T3 environment linked here. For each it shows where the machine is, whether T3 Code answers there, and whether agents here have a link to it. Phones and TVs are left out. `--json` prints the same list on stdout for scripts and agents.

It reads `tailscale status --json`, or `tailscale.exe` under WSL, and asks each online machine for T3's `/.well-known/t3/environment` on port 3773 (`--t3-port`). Links come from `t3 environment list --json`. `--t3` picks the `t3` binary, which is otherwise `t3` on PATH or the T3 server that is running. Without Tailscale it lists only this machine and its links.

Each machine has a `kind`: `mac`, `windows`, `wsl`, `vm`, `computer` or `remote`. Tailscale tells a peer only a machine's name and system, so `vm` shows only for the machine the command runs on, from `systemd-detect-virt`. `wsl` is a Windows machine whose T3 Code says it runs on Linux, and `remote` is a linked machine that is not on the tailnet.

On the hub, **Machines** lists every machine. **Home** puts devices known only through Tailscale under **Tailscale only** and leaves them out of its counts. A machine the hub remembers stays on Home when it goes offline. Windows and WSL can report separately. The hub does not merge devices by similar names.

`devbox hub` serves the same data as JSON at `/api/machines`, and the page in [`apps/hub`](apps/hub) at `/`. It checks every minute and keeps the last 24 hours in memory, and a month of each machine's usage hour by hour. A request never starts a check. To open the page from your other devices, listen on the Tailscale address:

```sh
devbox hub --host "$(tailscale ip -4)"
```

Everything under `/api/` needs a login, and the page's static files, which hold no data, do not. The only login is [GitHub](#sign-in-with-github), for the accounts you name. No token, cookie or bearer gets around it. A hub without its GitHub settings still starts and serves the page, but nobody can sign in until they are set.

The hub refuses any request but a GET that comes from a page on another site. Keep the hub on `127.0.0.1` or a Tailscale address all the same.

To keep the hub running without a terminal, pass `--hub` to `devbox up`:

```sh
devbox up --host "$(tailscale ip -4)" --hub
```

It writes a `devbox-hub.service` unit beside the one for T3, builds the page in `apps/hub` when it has changed since the last build, and listens on port 3780. The hub listens on `--host` only when that names one address, and on `127.0.0.1` otherwise. A later `devbox up` without `--hub` stops the hub and removes the unit. The unit reads `~/.config/devbox/hub/env` when it exists, which is where `DEVBOX_HUB_NOTIFY` goes. Without systemd, run `devbox hub` yourself.

The hub saves its history to `~/.local/state/devbox/hub.json` after every check and takes it up again when it starts. The time it was down shows as unknown. Under each machine the page says how much of the last 24 hours it was online, and names a newer T3 Code when the nightly channel has one. A machine's page says beside its state how long it has been up since it booted, as in `Up 12d`, which its spoke reads from `/proc/stat` on Linux and `sysctl kern.boottime` on macOS. A machine's page charts its load, CPU, memory, disk or network over the last 24 hours, 7 days or 30 days, whichever you pick, with each bucket's mean as a line and a band up to its peak. The day is cut in half hours from the checks. For the week and the month the hub keeps one row an hour per machine and reading, the mean and the peak of that hour's checks, for 30 days, and the page asks for them at `/api/month` only while one of those spans shows. A week is cut in two hours and a month in six, and a machine the hub has kept fewer hours of shows those at the right. The hour a check falls in is worked out again from the saved checks, so a hub that restarts mid-hour neither loses nor counts twice what it took, and the hours it was down are empty. The month outlives a hub that was down for longer than a day, and a `hub.json` from before the hub kept one starts one at the hour it is in. Whether a machine was up and its latency are kept for 24 hours only, as the page charts them for no longer. A machine's latency is how long the hub took to get its spoke's answer, which includes the time the spoke takes to read the machine, so a machine without T3 Code has one too. On a hub on Cloudflare, it is the time the spoke measured from its report to the Worker's answer. A machine on a devbox too old to say charts T3 Code's answer time instead. The history keeps CPU in whole percents and network in whole kilobytes a second, received and sent together. Ctrl K, Command K on a Mac, or a slash opens a search over machine names, addresses, systems and states.

The hub keeps each machine's outages for 30 days, in `outages` in `/api/machines`. An outage begins when the hub says the machine went offline, once that has held for two checks, and ends when it says the machine is back. One still going has `until: null`. `watched` says since when the hub has watched each machine, so the page can tell a day before then from a day with no outage. A machine's page lists its newest 20. Ended outages outlive a hub that was down for longer than a day, and forgetting a machine on a hub on Cloudflare drops its outages too.

To hear when a machine drops off, set `DEVBOX_HUB_NOTIFY` to one webhook URL in the hub's environment. A change is sent once it has held for two checks, so one missed answer is not news. Discord gets `{"content": "edge-7 went offline"}`, Slack gets `{"text": ...}`, and any other address, such as an [ntfy](https://ntfy.sh) topic, gets the sentence as plain text. While a machine stays offline, the hub says so again every 30 minutes, as in `edge-7 has been offline for 30 minutes`, and stops once it is back. A send that gets no 2xx answer in 10 seconds is tried twice more, 1 and then 2 seconds later. The address is never logged.

The same webhook hears about the programs in [Rex](#rex-server) terminals on every machine. When one starts waiting for you, it gets `claude on edge-3 is waiting for you`. When one fails, it gets `deploy on edge-7 failed`. The name is the app Rex reports, or the program's file name when Rex reports none. Each change is sent once, so a program that stays blocked is not mentioned again until it has moved on and comes back. The first time the hub reads a machine's Rex, including right after the hub starts with no saved state, it only takes note. A Rex that does not answer for a while keeps what the hub knew, so it does not repeat itself when Rex answers again. These notices carry a `devbox-kind: program` header, so a receiver can tell them from machine notices, which carry none. Their body, signature, id and retries work as above. Set `DEVBOX_HUB_NOTIFY_REX=0` to hear only about machines.

It also hears when a machine runs short of room, at the levels the page colours. A disk is told about at 80% and again at 95%, once it has held there for two checks, as in `The disk on edge-7 is 81% full`. Memory and load swing with the work, so each is told about only once it has stayed high: `Memory on edge-7 has been 95% full or more for 10 minutes`, and `edge-7 has had more work than cores for 15 minutes`. Each is said once. A reading must fall 5 points under its line to leave it, so one that sits on the line is not said again, and when it is back the webhook gets `The disk on edge-7 is back to 74%`. A machine that stops reporting keeps what was said about it. CPU and network are never told about: a busy CPU is the machine doing its work, and load already says when that work outgrows the cores. These notices carry a `devbox-kind: usage` header.

It also hears when a service devbox keeps running is crash looping. Each machine's spoke reports how many times systemd has restarted devbox's own units, `t3code.service`, `orca-serve.service`, `rex.service` and `capy-dock.service`. A unit that restarts 3 times within 15 checks is told about once, as in `t3code.service on edge-7 has restarted 3 times in 15 minutes`, and stays under **Needs attention** on the page. Once it has gone 15 checks without a restart, the webhook gets `t3code.service on edge-7 has stopped restarting`. The first check of a unit only takes note, and a count that goes down, after a manual start or a reboot, starts the count again. A machine that stops reporting keeps what was said about it. These notices carry a `devbox-kind: unit` header.

It also hears when a machine's [backups](#back-up-agent-memory) fail or stop. It gets `The last backup on edge-7 failed` as soon as a run fails, and `No backup on edge-7 has worked for 2 days` once none has worked for 48 hours. That second notice waits for an hour of checks, so a machine that was off for days has time to make up its backup. Backups that are set up and have never worked count from when the hub first saw them. Trouble is told about once, however many nights it lasts, and stays under **Needs attention** on the page. When a backup works, the webhook gets `Backups on edge-7 work again`. A machine that is offline does not go stale. These notices carry a `devbox-kind: backup` header.

The page is a Next.js app that builds to static files, so the hub needs no Node server. Build it once on the machine that runs the hub, and again after an update:

```sh
bun install --frozen-lockfile --filter hub && bun run --cwd apps/hub build
```

`devbox hub` then serves `apps/hub/out` from this checkout. `--ui <dir>` serves another build, which a compiled `devbox` binary needs. Without a build, `/` answers 404 with this command and the JSON still works.

To work on the page, run `bun run dev` at the root of this checkout and open `http://localhost:3790`. It starts two things: the hub from source on port 3780, restarted whenever the CLI's code changes, and Next, which serves the page on port 3790 and forwards everything under `/api/` to the hub at `DEVBOX_HUB_URL` (default `http://127.0.0.1:3780`). To sign in, export `HUB_URL=http://localhost:3790`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` and `HUB_GITHUB_USERS` first, from an OAuth app whose callback URL is `http://localhost:3790/api/auth/callback/github`. Without them the page says GitHub sign-in is not set up. When a hub already listens on port 3780, the page talks to that one. The whole repo is linted and formatted with [Ultracite](https://www.ultracite.dev) from one config at the root, and typechecked with [tsrs](https://github.com/oxc-project/tsrs). See [Develop](#develop).

The page's line icons come from [Hugeicons](https://hugeicons.com) (MIT) and its Linux mark from [Unicons](https://github.com/Iconscout/unicons) (Apache 2.0).

### Sign in with GitHub

The page signs in with GitHub alone, through [Better Auth](https://www.better-auth.com). Only the accounts you name get in, and you name them by numeric user id, which stays with the account when its login changes. It is never open to any GitHub account.

1. On GitHub, open **Settings** > **Developer settings** > **OAuth Apps** > **New OAuth App**. Set **Homepage URL** to the address you open the hub at, and **Authorization callback URL** to that address followed by `/api/auth/callback/github`: `https://hub.example.com/api/auth/callback/github` for the Worker, or `http://edge-7.tail1234.ts.net:3780/api/auth/callback/github` for a hub machine. An OAuth app takes one callback URL, so each hub needs its own app.
2. Select **Generate a new client secret**.
3. Find the id of each account to let in, with `gh api user --jq .id` while signed in as it, or `gh api users/<login> --jq .id`.
4. Give the hub four settings. On a hub machine, add them to `~/.config/devbox/hub/env`, run `chmod 600` on that file so only you can read it, and restart `devbox-hub.service`. On the Worker, set each one as a secret, as in [Run the hub on Cloudflare Workers](#run-the-hub-on-cloudflare-workers).

```sh
HUB_URL=https://hub.example.com
GITHUB_CLIENT_ID=<client id>
GITHUB_CLIENT_SECRET=<client secret>
HUB_GITHUB_USERS=1234567,7654321
```

`HUB_URL` is the address the browser opens the hub at, the start of the callback URL. `HUB_GITHUB_USERS` lists the ids, separated by commas. `HUB_GITHUB_URL` and `HUB_GITHUB_API_URL` point the hub at a GitHub that is not github.com, such as GitHub Enterprise Server, by its web address and its API's: set both or neither, each `https`, or `http` only to `localhost` or `127.0.0.1`. Whoever answers at `HUB_GITHUB_API_URL` says which account signed in, so name only a GitHub you trust as you trust github.com.

When a setting is missing or wrong, the hub still starts, and says why nobody can sign in to the page until it is fixed: once on a hub machine, and in the Worker's logs each time its Durable Object starts. The reason never holds the client secret. Until then the page says GitHub sign-in is not set up, the sign-in answers 503, and every request under `/api/` that needs a login answers 401. Machines still join and report, on the Worker too.

The page shows **Sign in with GitHub**, and the account's login beside **Sign out**. An account not on the list comes back to the page with "That GitHub account may not use this hub." and no session. The session lives in two cookies, encrypted with a key the hub derives from `GITHUB_CLIENT_SECRET`, so the hub keeps no list of sessions and a restart signs nobody out. They last 7 days and are `HttpOnly`, `SameSite=Strict`, and `Secure` when `HUB_URL` starts with `https`. The cookie that holds the sign-in's state while GitHub asks is `SameSite=Lax` and lasts 10 minutes, because it has to come back on the redirect from GitHub's site.

Treat `GITHUB_CLIENT_SECRET` as the key to the hub. Anyone who holds it can make a session for an account on the list without GitHub, and so do everything the page can. Keep it where only the hub reads it.

To sign everyone out, select **Generate a new client secret** on the OAuth app, give the hub the new `GITHUB_CLIENT_SECRET`, and restart it. Every session made with the old secret ends. To take one account out, remove its id from `HUB_GITHUB_USERS` and restart the hub. The hub checks the list on every request, so that account is out as soon as the hub restarts.

`GET /api/login` needs no login and says whether the page can sign in, as in `{"signIn": "ready", "user": {"id": "1234567", "login": "octocat", ...}}`, with `user` null until you sign in and `signIn` `"not-set-up"` while the settings are missing. It takes GET only, so `POST /api/login` answers 405. `POST /api/logout` clears the session's cookies in that browser. The hub keeps no list of sessions to end, so a copy of the cookies taken before then works until its 7 days are up, the client secret changes, or its account leaves the list.

### Let an agent read the hub

A coding agent on any machine can ask the hub about the others over [MCP](https://modelcontextprotocol.io): which machines there are, how each is, what ran on it and what a service logged. It can change nothing. The hub answers at `/mcp` only once you give it a read token, a credential of its own. Until then `/mcp` answers 404.

1. Make a token with `openssl rand -base64 32`. One shorter than 32 characters, or with a space in it, is not taken: the hub says so, without the token, and `/mcp` stays closed.
2. Give it to the hub as `HUB_READ_TOKEN`. On a hub machine, add `HUB_READ_TOKEN=<token>` to `~/.config/devbox/hub/env`, run `chmod 600` on that file, and restart `devbox-hub.service`. On the Worker, set it as a secret with `npx wrangler secret put HUB_READ_TOKEN`.
3. Put the token in `DEVBOX_HUB_READ_TOKEN` in the environment the agent starts with, and add the hub to the agent. For Claude Code, with single quotes, so your shell leaves the variable for Claude Code to read:

```sh
claude mcp add --scope user --transport http devbox https://hub.example.com/mcp --header 'Authorization: Bearer ${DEVBOX_HUB_READ_TOKEN}'
```

Claude Code saves the variable's name, not the token, so the token is in neither its settings nor your shell's history. For a hub machine, use its own address, such as `http://edge-7.tail1234.ts.net:3780/mcp`.

| Tool | What it reads |
| --- | --- |
| `list_machines` | Every machine in brief: its state, when an offline one was last seen, its system, its load, CPU, memory and disk, and its agents and apps |
| `get_machine` | One machine: its disks, updates, system services with the failed ones first, units that keep restarting, the programs in its Rex terminals, what it chose and has installed, its last 5 runs, its recent outages and the ops it allows. It shows 80 services at most, and says how many there are |
| `read_journal` | The last lines of one system service's journal, 100 unless the agent asks for another number up to 500 |

`get_machine` gives the facts behind **Needs attention**, not the page's list. Services, updates and journals come from [devboxd](#install-the-daemon-as-root) through the Worker, so a hub on a machine has none of them. `read_journal` takes the same path as the page's journal: the hub signs the read, and a machine whose `--ops` leaves out `journal` refuses it. No tool reaches any other op.

Whoever holds the token can read every machine's services, and every journal a machine allows, so keep it as you keep a password. A journal holds whatever its service wrote. devboxd hides what it can tell is a secret and may miss one, and the rest may be text meant to steer an agent. The hub marks those lines as untrusted output, and no mark makes an agent safe from them. The token opens `/mcp` and nothing under `/api/`, and a GitHub session does not open `/mcp`. To take the token back, set a new one and restart the hub. On the Worker, a new secret is enough.

### Check that a notice came from the hub

Set `DEVBOX_HUB_NOTIFY_SECRET` beside `DEVBOX_HUB_NOTIFY` and every notice is signed the way [Standard Webhooks](https://www.standardwebhooks.com) signs, so any of its libraries can check it. The secret is base64, with or without the `whsec_` prefix those libraries write. Make one with `echo "whsec_$(openssl rand -base64 32)"`. The body stays what it was. Three headers come with it:

- `webhook-id` names the notice, as in `msg_3f…`. A retry carries the same id, so drop a notice whose id you have seen.
- `webhook-timestamp` is when this attempt was sent, in Unix seconds. Refuse one more than five minutes from your clock.
- `webhook-signature` is `v1,` and then the base64 HMAC-SHA256 of `<id>.<timestamp>.<body>`, keyed with the secret's bytes after base64 decoding. The body is the exact bytes received, before any parsing.

In Node or Bun:

```ts
import { createHmac, timingSafeEqual } from "node:crypto";

const verify = (secret: string, headers: Headers, body: string) => {
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const id = headers.get("webhook-id");
  const timestamp = headers.get("webhook-timestamp");
  const expected = createHmac("sha256", key)
    .update(`${id}.${timestamp}.${body}`)
    .digest();
  const fresh = Math.abs(Date.now() / 1000 - Number(timestamp)) < 300;

  return (
    fresh &&
    (headers.get("webhook-signature") ?? "").split(" ").some((entry) => {
      const given = Buffer.from(entry.replace(/^v1,/, ""), "base64");
      return (
        entry.startsWith("v1,") &&
        given.length === expected.length &&
        timingSafeEqual(given, expected)
      );
    })
  );
};
```

Without the secret, a notice goes out with none of these headers, as before. A secret that is not base64 stops every notice, and the hub says so without printing it.

### Vitals, updates and pairing

`devbox spoke` runs on each machine and answers the hub at `/api/spoke` on port 3782: what the machine is (`vm`, `wsl`, `computer` or `mac`), how many cores it has, its load per core, its CPU, its memory, the disk that holds the home directory, its network, the fingerprints of the hub keys it trusts, and which devbox it runs: the version `devbox --version` prints and the short commit of the checkout it runs from, read when the spoke starts. A compiled devbox, or a checkout git cannot read, names no commit. A spoke from before these shows no core count and no devbox. It is the only way the hub learns a machine's vitals, its own included, and its `kind` replaces the hub's guess, so a virtual machine on another computer shows as one. The hub asks each online machine in the same pass as T3 Code, on the Tailscale address and, for its own machine, on `127.0.0.1` too. `devbox machines` reads the same answers.

CPU and network are measured between one reading and the next, so a spoke's first reading has neither. CPU is the share of CPU time across all cores that was not idle, from `/proc/stat` on Linux, where waiting on disk counts as idle, and from the per-core ticks Node reads on macOS. Network is bytes received and sent a second over the machine's own interfaces, from `/proc/net/dev` on Linux. It leaves out loopback and the interfaces software makes, such as `docker0`, `br-*`, `veth*`, `virbr*`, `tailscale0` and `wg*`, since what crosses them also crosses a real interface or never leaves the machine. A macOS machine reports no network. A counter that goes back, as after an interface is reset, gives no network for that reading, and an interface that comes or goes counts from its second reading. A spoke from before CPU and network shows neither, and a hub from before them ignores them.

To keep it running, pass `--spoke` to `devbox up`. It listens where the hub does: on `--host` when that names one address, and on `127.0.0.1` otherwise. A later `devbox up` without `--spoke` removes the unit.

The hub can update devbox and T3 Code on a machine whose spoke trusts it, and [change its agents, apps, tools and skills](#change-what-a-machine-has). On first start the hub makes an Ed25519 key in `~/.local/state/devbox/hub-key`, readable by you alone and never logged. An older hub also made a login token in `~/.local/state/devbox/hub-token`. The hub no longer reads it, so you can delete it. On each machine, trust the hub's key:

```sh
devbox up --spoke --trust="$(ssh hub-machine devbox hub key)"
```

**Add a machine** fills in the key and Tailscale address for online machines whose spoke does not answer. It skips native Windows hosts. The form shows the machine's name at the top, then what it gets, with devbox's defaults ticked (Claude Code and Codex, Go and Rust, no app and no skill), the same ones `devbox up` picks when nothing says otherwise. Tick T3 Code for the machine to run it. Each skill's chip says what its skills are for, and lists them when it adds more than one. Tick or untick any of them, and **Reset to defaults** ticks the defaults again. The command always names `--agents`, `--apps`, `--tools` and `--skills`, so the machine gets what the page shows. Run it with the flags you set the machine up with, since `devbox up` keeps only the ones you pass. Once one of your machines trusts the hub, the form [installs from it](#add-a-machine-from-one-of-yours) instead, and the command is a link below **Install**: **or run this on the machine yourself**.

The page sends `POST /api/machines/<name>/update` or `POST /api/machines/<name>/pair` with its login. The hub refuses a request without a login, one from a page on another site, and one for a machine whose spoke does not trust it. It then asks the spoke for a challenge, a random nonce the spoke hands out at `GET /api/challenge` and keeps for a minute, and signs a request to `POST /api/do` that answers it with its key. The body names what it asks for, `{"at": ..., "nonce": ..., "do": "update"}`, so a signature for one action cannot be used for another. The spoke takes a request only when the key is one it trusts, the signature matches the exact body, the time in it is within a minute of its clock, its nonce is one this spoke handed out and has not used, and it knows the action. So a request is taken once, and only by the spoke it was signed for. There is no shared secret, so a machine that is broken into holds nothing that asks the others for anything.

To update, the spoke runs [`devbox update`](#update-a-machine), which pulls devbox's new code, updates mise and its tools, and runs `devbox up` again with the flags this machine was last set up with, which `devbox up` records in `~/.config/devbox/machine.json`. That installs the newest T3 Code and restarts it. When the pull brought new code, `devbox up` also restarts the spoke itself. The run goes on through that restart, since the spoke's unit says `KillMode=process`, and the spoke that comes back reports how it ended. A spoke from before devbox could update itself runs only `devbox up` and pulls nothing, so such a machine needs `devbox update` at its terminal once. The hub answers 202 with `{"asked": true, "run": "<id>"}` once the spoke has taken the request. An older spoke names no run, so the page waits for its report as before.

To pair, the spoke runs `devbox pair --json --label hub` on its machine and answers with the pairing link, which the hub hands to the page with `cache-control: no-store`. The link signs a device in to T3 Code on that machine for 15 minutes, so neither the hub nor the spoke logs it or keeps it.

### Change what a machine has

A machine's page on the hub has a **Setup** section. It ticks the agents, apps, tools and skills the machine has, which the spoke reports as `chosen` each minute from what `devbox up` saved, or from devbox's defaults where it saved nothing. Tick others and select **Apply**. The machine sets itself up again, and the boxes follow within about a minute, once it reports the change. Dropping an agent, app, tool or skill takes it off the machine, as `devbox up` does. Nothing on a machine says which skills it has, so Setup never marks one missing. The spoke reports every skill in `skillRefs`, as `owner/repo` or `owner/repo@skill`, and in `skills` the [ids](#skills) they stand for when they are exactly some of them, else `null`. Setup's **Skills** has one row per repo, with the owner's GitHub picture and a toggle for each skill, or **Every skill** for the whole repo, which covers the repo's single skills while it is on. Above the rows, a field finds skills on skills.sh through the hub's `/api/skills`, below, once you stop typing, with each one's repo and installs, and offers a skill you type in full as `owner/repo` or `owner/repo@skill` first, so you can still add one while skills.sh is not answering. Picking one ticks it and adds its row. The rows are what the machine chose, what every machine in the fleet reports and what you found, and a skill you untick keeps its row until you reload the page. **Add a machine** offers the same rows with none ticked. A machine whose spoke reports no `skillRefs`, from before skills were named by repo, gets a sentence to update it in place of the rows, and **Apply** names no skills, so it keeps the ones it has. Unticking T3 Code says that Apply ends every agent session there. On a machine whose devbox is from before T3 Code was one of the apps, the hub sees T3 Code but the spoke's `chosen` leaves out `t3`, so Setup shows T3 Code ticked and locked, with a note to update devbox there first, and **Apply** sends the ticks without `t3`, which that devbox would refuse.

Only a hub the machine trusts with `--trust` can do this. A machine on an older devbox reports no `chosen`, so the page asks you to update it first, and the hub answers its request with 409 and `edge-7 runs an older devbox. Update it, then try again.`

The page sends `POST /api/machines/<name>/apply` with `{"agents": ["claude"], "apps": ["t3", "herdr"], "tools": [], "skills": ["tstack", "vercel/turborepo"]}`. The hub admits it as it does an update, reads 4 KB of the body at most, and answers 400 for anything but those lists, the first three naming only ids devbox knows. `skills` may be left out. Each skill is `owner/repo`, `owner/repo@skill` or one of the [ids](#skills) `--skills` took before, and one change names as many as make a comma list of 1760 characters. It signs `{"do": "apply", "agents": "claude", "apps": "t3,herdr", "tools": "none", "skills": "tstack,vercel/turborepo"}` for the spoke, over Tailscale or over the spoke's socket on Workers, and answers 202 with `{"asked": true, "run": "<id>"}` once the spoke takes it. The spoke reads each field with the parser of the matching flag, refuses `pick` and anything else the parser rejects with 400, and builds the flags from what it read, so no word from the page reaches a command line. It writes skills back as ids when they are exactly some of them, else as `owner/repo` and `owner/repo@skill`. It then runs `devbox up` with the flags this machine was last set up with, `--agents`, `--apps` and `--tools` replaced, and `--skills` added when the request names skills, under the same one-at-a-time rule as an update. Without them the machine keeps the skills it saved. An older spoke names no run, so Setup waits for its report as before. One from before skills were a choice ignores `skills`, and one from before it took repos refuses a skill that is not an id.

The hub searches [skills.sh](https://skills.sh) for the page, since skills.sh lets no page ask it directly. The page sends `GET /api/skills?q=turborepo`, which needs a login like the rest of `/api/` and answers 405 to any other method. The hub trims `q` and answers 400 unless it holds 2 to 64 characters. It asks `https://skills.sh/api/search` for that text and 20 results, with nothing else from the request, waits 5 seconds and reads 1 MB at most. It answers 200 with `{"skills": [{"ref": "vercel/turborepo@turborepo", "installs": 96303}]}`, each of the first 20 results that is a ref once, in skills.sh's order, with 0 installs where skills.sh gives no whole number, and 502 with a sentence when skills.sh fails, is slow or answers anything else. Nothing skills.sh says but the refs and their counts reaches the page.

### Add a machine from one of yours

When one of your machines has a spoke that trusts the hub and answers, **Add a machine** installs from it. Give the new machine's name, user, host, port and any jump hosts, choose what it gets, and select **Install**. Nothing is copied or pasted. **From**, beside **Install**, names the machine that installs: the hub's own machine when it can, else the first that can, and you can pick another. With none, the form gives the command to paste on the new machine, as above. That machine runs `ssh -T -o BatchMode=yes -o StrictHostKeyChecking=accept-new` to the new one with its own keys and ssh agent, and there runs devbox's installer with the agents, apps, tools and skills you chose, `--spoke`, and `--trust=` the key that signed the request. ssh never asks for a password, so the new machine must already let that machine in with a key. A host it has not met goes into its `known_hosts` the first time.

The page sends `POST /api/machines/<installer>/install` with `{"name", "user", "host", "port", "jump", "agents", "apps", "tools", "skills"}`. `skills` may be left out, and the new machine then gets none. The hub checks each value against the patterns the page's command uses, which let no shell word or ssh option through, and skills as it does for an apply, and signs `{"do": "install", ...}` for the installer's spoke, which checks them again and answers 202 with `{"run": "<id>"}`. A hub on Cloudflare makes the new machine's one-time join code itself and puts it in the signed request, so the page never sees it. The spoke writes the script ssh runs to a file only you can read, feeds it to ssh on stdin, and deletes the file once ssh starts. The code reaches the new machine as `DEVBOX_JOIN`, and is on no command line, in no run record and in no log the hub reads.

The install is a run on the installer, listed under Activity as `Installed devbox on edge-8 at pun@edge-8.example.com` with what it installs, and it counts toward that machine's one run at a time. While it runs, the page asks `GET /api/machines/<installer>/log?run=<id>&from=<byte>` about once a second, and the hub relays a signed `log` read, which the spoke answers with up to 8 KB of whole lines from that byte, links hidden as in Activity. When the run ends, the page says why it failed, where exit code 255 is ssh that could not get in, or waits for the new machine's spoke to report and then links to it. An installer on an older devbox gets 409 and `edge-1 runs an older devbox. Update it, then try again.`

> A hub a machine trusts can now make that machine ssh to a host the hub names and run devbox's installer there, and nothing else. Give `--trust` to a hub only on machines whose ssh keys you would let it use that way.

### Remove a machine from the hub

At the foot of a machine's **Setup** tab, **Remove from hub** takes the machine off the hub, after a confirm that says what happens. The machine stops trusting the hub's key at once, forgets its join token for a hub on Cloudflare, and runs `devbox up` again without that hub's `--trust` and `--hub-url`. Once no hub is left, that run removes the spoke's unit, as `devbox up` without `--spoke` does. T3 Code, the agents, apps, tools and skills, and every file stay. To add the machine again, give it a new install command.

The page sends `POST /api/machines/<name>/leave`, which the hub admits as it does an update and signs as `{"do": "leave"}` for the spoke, over Tailscale or over the spoke's socket. The spoke drops the key from what it trusts, and from the flags `devbox up` recorded in `~/.config/devbox/machine.json`, before it starts the run, so a later update from another hub does not bring the key back. A leave that comes over the socket also deletes `~/.config/devbox/hub-join` and drops `--hub-url`. The hub answers 200 with `{"left": true, "run": "<id>"}`, or `"run": null` when the spoke had nothing to run. A spoke that already stopped trusting the key refuses it, and the hub answers that as the same 200, so asking twice is safe. While another run goes, the leave gets 409 and changes nothing.

A machine that is public is not removed: the hub answers 409 and `edge-7 is public at https://t3-edge-7.example.com. Unpublish it first, then remove it.`, so its address never outlives the hub's say over it.

A hub on Cloudflare then forgets the machine. It stops the machine's join token and any code made for it and not yet taken, closes its socket, and drops its history, its notices and its programs, so the machine leaves its page. A hub on a machine lists every machine on the tailnet, so the machine stays on its page, as one that does not trust the hub.

When the machine is offline or no longer takes the hub's requests, a hub on Cloudflare offers **Forget on the hub only**, which sends `DELETE /api/machines/<name>` and answers 204 whether or not it knew the machine. A tunnel the hub made for it stays, since taking one down needs the machine, so unpublish it first while you can. The machine is not told. It keeps the key and its join token, and its spoke keeps dialing and being refused, until you run, on the machine:

```sh
devbox leave --trust=<hub key> --hub-url https://hub.example.com
```

The page shows that command with the key and the address filled in. `devbox leave` does on the machine what a leave from the hub does, and says so when there is nothing left to do. On a hub on a machine, leave out `--hub-url`.

### When a machine does not have what it chose

`chosen` is what a machine was told, written before anything installs, so the spoke also reports what is on the machine as `installed`, by the rules `devbox up` itself uses, each minute with the rest of the report. The page calls something missing only when a run of `devbox up` from the hub would install or start it.

- An agent is installed when its binary is in `<data>/.local/bin` or on the spoke's PATH, which is the PATH a run the hub asks for gets.
- A tool is installed when mise's global `config.toml`, the file devbox writes, names it and mise holds a version of it under `<data>`, or when one of your own `conf.d/*.toml` names it, since that tool is yours to install. Both live in `$MISE_CONFIG_DIR`, else `$XDG_CONFIG_HOME/mise`, else `~/.config/mise`. A version that a project's `.mise.toml` installed does not count, since `devbox up` installs the tool globally all the same.
- On a machine set up with `--no-setup`, devbox installs no tools, so the spoke does not judge them: it reports `tools` as `null`, and no tool is ever called missing there.
- T3 Code is never called missing or extra. The machine's state already says whether it answers, and a machine that chose none reads as online, set up without T3 Code.
- An app counts when the spoke reports it installed and, for Rex, Orca, Board and Capy, which devbox keeps running, running. The spoke asks the user's systemd whether Rex, Orca, Capy and a Board that runs as a user unit run, through `$XDG_RUNTIME_DIR` or, for a spoke that a system unit runs, `/run/user/<uid>`. When neither reaches it, the spoke reports the app with `"judged": false`, and the page does not call it missing, since a run from there could not start it either.

Something the machine chose and does not have is missing. Its chip in **Setup** says `not installed`, or `not running` for an app that is installed and stopped, and a sentence under the chips names what is missing, such as `edge-7 chose herdr and Node.js but does not have them.` **Apply** then reads **Try again** and sends the same choice once more, and `devbox up` installs or starts what it lacks. In the list of machines, the machine's name carries a small `2 missing`. A machine that does not trust this hub keeps that mark and that sentence, and Setup says Apply is off because the machine does not trust the hub.

Something the machine has and no longer chose is listed in a quiet line, `Still installed, no longer chosen: Go, Rust.`, and nothing more. The next `devbox up` removes it, so the line stays only until that run, after a removal that failed, for Node.js that something chosen still runs on, or for a program devbox did not install.

Nothing is called missing while the machine is working on it: from **Apply** until its run ends, while its newest run goes, and while it still sets itself up after that. A run ends ok once T3 Code answers, but T3 Code's setup goes on installing the tools, browser libraries and skills. `devbox serve`, or the `devbox up` that runs the setup itself, notes the process that does it in `<data>/.devbox-logs/setup.json`, by its id and its command line, and removes the note when it is done. The spoke reports `settingUp` while a process with that id and that command line still runs, so a note left behind by a crash, or one whose id another program took since, says nothing. Meanwhile the list shows no mark, Setup says `edge-7 is still setting itself up.`, and Apply stays off until the ticks change. A `devbox up` that adds tools or skills meanwhile leaves them to that process, so two `mise use` or two `npx skills add` never run at once, and says to run it again if one is still missing once the setup is done.

A machine on an older devbox reports no `installed`, and its page shows no difference at all. One that reports no `settingUp` counts as done once its run ends.

### Activity

Below **Setup**, a machine's page lists under **Activity** the last 5 runs the hub asked for: an update, a change of agents, apps, tools and skills, a publish, taking the machine off the internet, leaving the hub, or an install of devbox on another machine. A run you start in a terminal is not listed. Each shows when it started, whether it is running, done or failed, and the last lines it printed: 20 at most, each cut to 200 characters. A report carries fewer when they do not all fit in the report the machine sends each minute, which drops the oldest lines of the oldest runs first, or when the end of the log is mostly long or blank lines. A sign-in or pairing link in those lines, such as the Tailscale link Rex Server asks for, shows as `[link kept in the log on the machine]`. Other secrets show as `[redacted]`, as far as [devboxd's rules for a journal](#install-the-daemon-as-root) find them. A status this devbox does not know, from a newer machine, is quoted as the machine sent it.

Opening a run's **Log** on the page reads the whole log from the machine through the same signed `log` read an install uses, and follows it while the run goes. Its 20-line tail shows before the first read, and when the machine cannot be read because it is untrusted, offline or on an older devbox. Update and Apply name the run in their 202 answer, `{"asked": true, "run": "<id>"}`, so Update keeps its log under the machine's actions until you close it, while an Update from a Needs attention row shows none, and its log is under Activity. Apply shows its log under Setup at once; an older spoke names none, and Setup waits for its report as before.

After **Apply**, Setup says the machine is setting itself up until that run ends, even though the machine already reports the new choice when the run starts. If the run fails, Setup says `edge-7 could not set itself up. What it printed last is under Activity, and Try again sends the same change.`, keeps the ticks, and **Try again** sends them. A machine on a devbox too old to report runs counts as done once it reports the change.

Each run lives on the machine in `<data>/.devbox-logs/runs/`, where `<data>` is `--data`, `$HOME` by default: `<id>.json` says what the hub asked for and when, `<id>.log` holds everything `devbox update` or `devbox up` printed, and `<id>.exit` its exit code and when it ended. The spoke keeps the newest 20 runs, and never deletes the files of a run that is still going. A run is failed when it ended with a code other than 0, or when it ended without saying how: its process is gone and it wrote no exit code, as when the machine restarted or something killed it. The record holds no flags, so a `--join` code or a key never lands there.

One run goes at a time, `devbox update`, `devbox up` or an install on another machine. While one runs, the hub answers another update, apply or install with 409 and `edge-7 is already running something this hub asked for. Activity on its page shows how that run goes.`, even when the spoke restarted in the middle, and whatever the age of that run or the state of its record. A machine where `devbox up` never recorded its flags gets 409 and a line to run `devbox up` there once. A machine on an older devbox reports no runs, and its page has no Activity section.

### Sign the hub in to Cloudflare

The hub can publish a machine through a Cloudflare Tunnel. It needs a Cloudflare login for that, either an API token or "Login with Cloudflare" through an OAuth client of your own. Either way the login lands in `~/.local/state/devbox/cloudflare.json`, readable by you alone, and a new login replaces the one before it. No token is ever printed or logged. When the login sees more than one account or zone, devbox names them and asks for `--account <id>` or `--zone <domain>`.

The API token is the proven way. Make a token with Account › Cloudflare Tunnel › Edit, Zone › Zone › Read, Zone › DNS › Edit and Zone › Zone WAF › Edit, and paste it under **Settings**, **Cloudflare** on the hub page. When the token sees more than one account or zone, the page asks which, and you paste the token again with your choice. The page keeps the token nowhere. At a terminal, give it on stdin only:

```sh
devbox hub cloudflare token < cloudflare-token
```

Both check the token with Cloudflare before they save it.

The page sends `PUT /api/cloudflare` with `{"token": "...", "account": "<id>", "zone": "<domain>"}`, the last two only when the token sees more than one. Like every request that changes something, it needs a login and a page on the hub's own site. It answers 200 with `{"zone": "example.com", "kind": "token"}`, 409 with `{"error": ..., "accounts": [{"id", "name"}]}` or `"zones"` when it needs a choice, 502 with what Cloudflare said when it refuses the token, and 400 for any other body. It reads 2 KB of the body at most. `DELETE /api/cloudflare` forgets the login and answers 204. `/api/machines` names the zone and the kind of login in `cloudflare`, or `null`, as soon as either changes.

The OAuth way follows Cloudflare's documentation and has not been run against a real Cloudflare account yet. To use it, create a client once in the Cloudflare dashboard under **Manage Account** > **OAuth clients**:

- Grant types: `authorization_code` and `refresh_token`.
- Token authentication method: `none`. The hub uses PKCE, so the client has no secret.
- Redirect URL: `http://127.0.0.1:3783/callback`, exactly.
- Scopes: `zone.read`, `dns.write`, `argotunnel.write`, `zone-waf.write` and `offline_access`.

A new client is private, which is all the hub needs, since only members of your account sign in with it. Then, on the hub machine:

```sh
devbox hub cloudflare login --client-id <client id>
```

It prints an address. Open it in a browser on the hub machine and select **Authorize**. From another computer, forward the port first with `ssh -L 3783:127.0.0.1:3783 <hub machine>` and open the address there. The command listens on `127.0.0.1:3783` only, takes the one answer Cloudflare sends back, checks that its `state` matches, and trades the code for tokens with a PKCE verifier that never leaves the hub. It waits five minutes.

The hub renews an OAuth login with its refresh token when it needs Cloudflare and the access token has less than five minutes left, and saves the new tokens. Two requests that need it at once renew it once. If Cloudflare refuses a renewal, for example after you revoke the hub under **Manage OAuth authorizations** in your profile, the publish fails with a 502 that says to sign in again.

`devbox hub cloudflare status` says `token` or `oauth`, the zone and the account, and never a token. `devbox hub cloudflare logout`, or **Disconnect** on the page, deletes the file. Machines that are public stay public, but the hub can no longer publish or unpublish them until it has a login again.

### Publish a machine from the hub

The hub can do the steps of [Reach T3 without Tailscale](#reach-t3-without-tailscale) for you, once it is [signed in to Cloudflare](#sign-the-hub-in-to-cloudflare).

Each machine gets one tunnel and one hostname, `t3-<name>.<zone>`, the name in lower case with anything but letters and digits turned into `-`. `POST /api/machines/<name>/tunnel` publishes a machine whose spoke trusts the hub, and answers 202 with `{"url": "https://t3-edge-7.example.com"}`. In this order, it adds the WAF rule that blocks `/mcp` and `/oauth/mcp` on the hostname, so the hostname never answers without it. Then it makes a tunnel named `devbox-<name>`, routes the hostname to `http://<Tailscale IP>:3773`, and adds a proxied CNAME. Last, it hands the tunnel's token to the spoke in a signed `do: "tunnel"` request. The spoke runs `devbox up --tunnel` again. Each step first looks for what an earlier run made, so a publish that stopped half way is asked again. A 502 names the step that failed and what Cloudflare said.

`DELETE /api/machines/<name>/tunnel` asks the spoke to stop the tunnel. Then it deletes the CNAME, the tunnel and the WAF rule, and answers 204. The hub records what it made in `~/.local/state/devbox/tunnels.json`, which holds no token. It changes or deletes only what it made: a WAF rule whose `ref` is `devbox-t3-<name>`, a remotely managed tunnel named `devbox-<name>`, and a DNS record with its comment or one pointing at that tunnel. If the hostname already has a record that devbox did not make, it refuses with 409 and makes nothing. It also refuses two machines whose names give the same hostname. One publish or unpublish runs at a time.

### Run the hub on Cloudflare Workers

The hub can also run as a Cloudflare Worker with one Durable Object, so no machine has to stay up to be the hub. Workers Static Assets serve the page from `apps/hub/out`. Each machine's spoke dials out to the Worker and holds one WebSocket, so nothing on the tailnet has to be reachable from outside. `wrangler.jsonc` at the root of this checkout describes the Worker. It keeps the day of checks and the month of hours in one value of its Durable Object, about 70 kB for each machine with a full month, so some 30 machines fit in the 2 MB a value may hold.

Workers Builds deploys it on every merge to `main`. Set the project up once in the Cloudflare dashboard:

- Project name `devbox`, the `name` in `wrangler.jsonc`. Root directory blank, which is the root of the repo. `bun.lock` makes the build use Bun.
- Build command `bun run build`. Deploy command `npx wrangler deploy`.
- Build watch paths: `apps/hub/*`, `packages/*`, `wrangler.jsonc`, `package.json`, `bun.lock`.
- Leave Cloudflare Access off. Spokes reach `/api/spoke` and `/api/enroll/take` without it.

Then set the Worker's secrets, under **Settings** > **Variables and Secrets** or with `npx wrangler secret put`:

- `HUB_KEY` is the Ed25519 private key the hub signs Update and Pair with, in PEM. To keep every spoke that trusts a hub machine's key, give it that machine's key file: `npx wrangler secret put HUB_KEY < ~/.local/state/devbox/hub-key`. For a new key, run `openssl genpkey -algorithm ed25519 | npx wrangler secret put HUB_KEY`. The Worker never logs the key and never answers with it. `/api/machines` serves the public half in `key`. Without `HUB_KEY`, `key` is `null` and Update and Pair answer 503.
- `HUB_STORE_KEY` seals the hub's Cloudflare login where the Worker keeps it, with AES-256-GCM under a key derived from this secret. Give it 32 or more random characters: `openssl rand -base64 32 | npx wrangler secret put HUB_STORE_KEY`. Without it, saving a Cloudflare login answers 503. A new value cannot open the login sealed with the old one, so paste the API token again after you change it. It is not `HUB_KEY`, so a new signing key keeps the login and a new store key keeps every spoke's trust.
- `HUB_URL`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` and `HUB_GITHUB_USERS` are how the page [signs in with GitHub](#sign-in-with-github). Without them the Worker still takes machines, but nobody can sign in to its page. The callback URL is `https://hub.example.com/api/auth/callback/github` with the Worker's own address. A Preview needs its own OAuth app, since its address differs.
- `HUB_READ_TOKEN` is optional, and lets an agent [read the hub over MCP](#let-an-agent-read-the-hub).
- `DEVBOX_HUB_NOTIFY` is optional, the same webhook as above, and so is `DEVBOX_HUB_NOTIFY_SECRET`, which signs what it is sent. `DEVBOX_HUB_NOTIFY_REX=0` turns off the notices about programs in Rex terminals. The Worker keeps what it knows about them in its Durable Object between samples, as it does for machines.

Workers Builds also builds every other branch as a Preview, with `npx wrangler preview`. A Preview gets its own Durable Object, so it never reads or writes production's machines, history or Cloudflare login. It gets none of production's secrets either. Until you give Previews their own, nobody can sign in to a Preview's page. Set them once for all new Previews with `npx wrangler preview base-config secret put <NAME>`, or for one branch with `npx wrangler preview secret put <NAME> --name <branch>`. Use values that differ from production's, above all a different `HUB_KEY`. A Preview runs a branch's code before anyone has reviewed it, and that code can read every secret the Preview holds. With production's `HUB_KEY` it could sign Update and Pair that every production spoke accepts.

To join a machine, open **Settings**, **Add a machine** on the Worker's page, type the machine's name, choose what it gets, and select **Make a command**. The page asks `POST /api/enroll {"name": "edge-7"}` for a one-time code and shows the command:

```sh
devbox up --spoke --trust=<hub key> --hub-url https://hub.example.com --join <code>
```

Run it on that machine with the flags you set it up with. The code works once, for ten minutes. `devbox up` trades it for a join token, which it keeps in `~/.config/devbox/hub-join`, readable by you alone. The spoke then sends a report each minute over its socket. The Worker answers each report it keeps with `{"kind":"heard"}`, and the spoke sends how long that answer took in its next report, as `hubMs`, which the page shows as the machine's latency. An older spoke ignores the answer and sends no time. Making a code for the same name again and joining with it stops the token the machine held before. The Worker keeps every machine it has heard from until you remove it. One that sends no report for 150 seconds shows on the page as offline, with when the Worker last heard from it, and counts as offline in its history and its notices.

Update and Pair go over the machine's socket, with the same steps and checks as over HTTP. The hub asks for a challenge, the spoke answers with a nonce, and the hub sends the request signed with its key. The page gets 409 when the machine has no socket open or does not trust the hub's key, or when the spoke says a `devbox up` already runs or was never recorded, 502 when the spoke refuses for another reason or its socket closes first, and 504 when it does not answer in time. A signed request is taken once, so asking again never runs an action twice.

**Publish** and **Unpublish** work on the Worker as on a hub machine, with two differences. The Worker takes an API token only: paste one under **Settings**, **Cloudflare** on its page. "Login with Cloudflare" waits for Cloudflare on the hub machine's loopback, so it works with `devbox hub` alone. And the tunnel sends `t3-<name>.<your domain>` to the T3 Code address the machine's spoke reports, since cloudflared runs on the machine and reaches T3 Code from there. On a tailnet that address is the machine's MagicDNS name, so the machine needs MagicDNS on. The Worker hands the tunnel to the spoke over its socket, signed like Update and Pair, and runs one publish or unpublish at a time.

### Install the daemon as root

`devboxd` is the agent that will take over from the spoke: one compiled binary that systemd runs as root, so it can report every disk, process, system service, listening port and pending update on its machine. For now it reports to a hub on Cloudflare only. A machine that runs a spoke moves to devboxd [with one command](#move-a-machine-from-its-spoke-to-devboxd). Without `--workspace`, devboxd runs beside the spoke and takes only the root ops below. Then make the code for a name the spoke does not use, such as `edge-7-root`, since a new code for a name stops the token that name held before.

On a Linux machine with systemd, on x86_64 or aarch64, make a code under **Settings**, **Add a machine** on the Worker's page, and run:

```sh
curl -fsSL https://raw.githubusercontent.com/PunGrumpy/devbox/main/daemon.sh | DEVBOX_JOIN=<code> sudo --preserve-env=DEVBOX_JOIN sh -s -- --hub https://hub.example.com
```

`daemon.sh` stops with one line unless it runs as root on Linux with systemd. It downloads the build for this machine and `SHA256SUMS` from this repo's latest release, or `DEVBOX_REPO`'s, over https alone, redirects included, checks the sum, and installs the binary to `/usr/local/bin/devboxd`. A running devboxd is restarted onto a new build. It then runs `devboxd enroll` with the rest of its arguments, such as `--trust=<hub key>` and `--name`. The code goes in `DEVBOX_JOIN`, never on a command line: `sudo --preserve-env` passes it to `daemon.sh`, and `daemon.sh` to `enroll`, so it is in no process's arguments and not in the command sudo logs. Neither takes `--join`, and each refuses it. The code is in your shell's history, as anything you type is, but it is spent once `enroll` trades it. `enroll` trades the code for a join token and installs `devboxd.service`, which names no `User=`, so systemd runs it as root. `--binary <path>` installs a build you made with `bun run build` instead of downloading one.

It touches these paths and no others:

| Path | What it holds |
| --- | --- |
| `/usr/local/bin/devboxd` | The binary, `root:root 0755` |
| `/etc/devbox/daemon.json` | The hub, the keys devboxd trusts and the ops it allows, `0600` |
| `/etc/devbox/workspace` | With `--workspace`, the user whose side devboxd carries, `0644`, which `devbox up` reads |
| `/var/lib/devbox/hub-join` | The join token, `0600`. A directory `enroll` makes, only root can open, and one already there keeps its mode |
| `/var/lib/devbox/hub-join-traded` | The hub that gave the token, and the SHA-256 of the code and of the token, `0600`, so the same command twice spends no code |
| `/var/lib/devbox/unloaded` | There only while `enroll` has changed something devboxd has yet to start on, `0600` |
| `/var/log/devbox/actions.log` | One line for each op a trusted hub asked for, `0600`, in a directory only root opens |
| `/etc/systemd/system/devboxd.service` | The unit |

Neither the code nor the token reaches the unit, the settings, the output or the journal. Run it again to update: with the same flags it changes no setting, and without `DEVBOX_JOIN` it keeps the token it has. To join again with a new code once devboxd is installed, run `DEVBOX_JOIN=<code> sudo --preserve-env=DEVBOX_JOIN devboxd enroll --hub https://hub.example.com` with the other flags you gave. `journalctl -u devboxd` shows what devboxd says.

A hub whose key a machine trusts can ask root there for four ops, and for nothing else: `restart-unit` restarts one system service that runs a process there, or that failed, `reboot` reboots a moment after it answers, `updates` installs security updates (with `unattended-upgrade` on apt, which it says when it is missing, or `dnf upgrade --security`) in a unit of their own, `devbox-updates.service`, one run at a time, and `journal` reads up to 500 of a unit's last journal lines, cut to what a socket carries. The machine decides which: `--ops restart-unit,journal` names them, with a comma between, and without `--ops` it allows none. A `daemon.json` that names an op this devboxd does not do still loads: devboxd allows the rest and says once which it ignored. A unit is a name that ends in `.service`. `restart-unit` restarts a service that has a running process, or one that failed, and never devboxd's own or `devbox-updates.service`. devboxd reads the unit's `ActiveState`, `SubState` and `Type` with one `systemctl show`. A unit that is `active (running)`, or `activating (auto-restart)`, which is systemd waiting to start a crashed service again, gets `systemctl try-restart`, which never starts a stopped unit. A `failed` unit of any type but oneshot gets `systemctl restart`, the one case where devboxd starts a unit, and that includes a failed job a timer started. Everything else gets 409, and nothing runs: a unit with `Type=oneshot`, in any state, with a reason of its own; an `active (exited)` unit of any type, which is what `RemainAfterExit=yes` leaves once its command ends, as with `rc-local.service` once a machine's `/etc/rc.local` has run without error at boot, since a restart would run that command again as root (had it failed, the unit is `failed` and gets `restart`); a unit that is starting, reloading or stopping; a stopped unit; one systemd does not know; and one whose state, sub-state or type systemctl does not say in 3 seconds. A restart reaches more than the one unit, in both directions. systemd starts the stopped units the service's own unit files name in `Wants=`, `Upholds=`, `Requires=` and `BindsTo=`, and it restarts every active unit that names this one in `Requires=`, `Requisite=`, `BindsTo=` or `PartOf=`. Active there includes a oneshot or a `RemainAfterExit=yes` unit that has exited, so systemd runs that unit's commands again as root, though devboxd refuses a restart of that same unit by name. So a machine that allows `restart-unit` lets a hub restart any service with a running process, not only the ones devbox installs. `user@1000.service` is one while that user is logged in or lingers: its restart stops and starts every `systemctl --user` service of that user, which on a machine where T3 Code runs as `t3code.service` ends every agent session T3 runs. A restart systemd does not finish in 25 seconds gets 504, since systemd may still be at it. Each request needs a signature from a trusted key over a nonce devboxd handed out in the last minute. devboxd writes a line to `/var/log/devbox/actions.log`, with the time, the op, what it names and the fingerprint of the key that signed it, before it runs anything, and a second line with how it went, even when the socket drops while the op runs. It never writes a token or a journal's text there. Before each write it checks that the directory, which `enroll` makes, is a directory root owns and not a link, and the log a file root owns and not a link, and sets them back to `0700` and `0600`. When either is not, it writes nothing and runs nothing. On Linux it opens the log only inside the directory it has open, never by its path. Anyone who can write in `/var/log`, which on Ubuntu is the `syslog` group, can put something of their own at `/var/log/devbox` and so make every op refuse. That fails closed: nothing runs until root removes it. A hub asks with `POST /api/machines/<name>/restart-unit` and `{"unit": "<name>.service"}`, `POST …/reboot`, `POST …/updates`, and `GET …/journal?unit=<name>.service&lines=<1 to 500>`, and `GET /api/machines` lists the ops a machine allows as `host.ops`. In a journal's lines, devboxd puts `[redacted]` for passwords, secrets, tokens, API keys and passphrases it knows by the name beside them, passwords in URLs, private keys, JWTs, Tailscale sign-in links, and tokens with a well-known prefix such as GitHub's or AWS's. This is best effort and no guarantee: a secret a service prints with nothing to tell it by still reaches the hub. Only the Worker reaches devboxd for now. The hub on a machine asks its spoke, which takes none of these.

`sudo devboxd disconnect` stops and disables the service and keeps every file, and `sudo devboxd enroll --hub <the same hub>` starts it again. `sudo devboxd uninstall` removes the binary, the unit, `/var/log/devbox`, and the files devboxd wrote in `/etc/devbox` and `/var/lib/devbox`, each by name. It removes those two directories only once they are empty, so a directory that holds anything else stays, with that file in it. It finishes after an install that stopped half way. `--etc` and `--state` take only a full path with no `.` or `..` part. `disconnect` is safe to run twice. A tag named `devboxd-v*` builds both binaries and `SHA256SUMS` and publishes them as the latest release.

### Move a machine from its spoke to devboxd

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

## Back up agent memory

Agents keep their memory and threads in files under `~`. `devbox backup` copies them every night to an encrypted [restic](https://restic.net) repository. The repository can be a Cloudflare R2 bucket.

```sh
devbox backup run      # snapshot SQLite files, back up, prune old snapshots
devbox backup verify   # restore the latest SQLite snapshots and open each one
devbox backup restore <target-dir> [--snapshot <id>]   # restore everything into a folder
devbox backup sources  # list the sources that exist on this machine
```

### Set it up

1. In the Cloudflare dashboard, open R2 and create a bucket, for example `agent-backup`.
2. Open R2, then **Manage API tokens**, then create an API token. Pick **Object Read & Write** and limit it to that bucket. Prune needs the delete permission, which this one includes.
3. Copy the **Access Key ID** and **Secret Access Key**. The secret is shown once. Your account ID is the first part of the S3 endpoint, `https://<account id>.r2.cloudflarestorage.com`.
4. On the machine, run `devbox backup sources`. It writes `~/.config/devbox/backup/` with `sources`, `excludes` and an `env` file that only you can read. It never overwrites a file that exists.
5. Fill in `env`:

```sh
RESTIC_REPOSITORY=s3:https://<account id>.r2.cloudflarestorage.com/agent-backup/<machine name>
RESTIC_PASSWORD_FILE=/home/<you>/.config/devbox/backup/restic-password
AWS_ACCESS_KEY_ID=<access key id>
AWS_SECRET_ACCESS_KEY=<secret access key>
AWS_DEFAULT_REGION=auto
```

6. Create the password and put a copy in your password manager now:

```sh
(umask 077; openssl rand -base64 32 > ~/.config/devbox/backup/restic-password)
```

7. Run `devbox backup run`, then `devbox backup verify`. The first run creates the repository.
8. Run `devbox up` again. With systemd it installs `devbox-backup.service` and `devbox-backup.timer`, which run `devbox backup run` every day at 03:30 Asia/Bangkok, up to 20 minutes late. The timer catches up after downtime. It lives in the same scope as the T3 unit, so a system unit runs as your user and a user unit uses lingering. Without systemd, run `devbox backup run` from cron.

### Keep the password off the VPS

The repository is useless without the password. If the only copy sits on the machine that dies, every backup is lost. Keep the master copy in a password manager. The copy in `env` is there so the timer can run. Use a token that reaches only this bucket.

### What a run does

- Reads `sources`: one `<name> <path>` per line, `~` allowed. Add an agent by adding a line. A path that does not exist is skipped with a note. A line that is not `<name> <path>` stops the run.
- Finds every SQLite file under a source by its first 16 bytes, not by its extension. Gemini uses `.db` and Codex uses `.sqlite`, and a file with those names may not be a database. It skips files and folders that `excludes` names.
- Snapshots each one with `sqlite3 .backup` into `~/.local/state/devbox/backup/sqlite/<name>/`, checks it with `pragma quick_check`, and leaves the live file and its `-wal`, `-shm` and `-journal` out of restic. Any `*.sqlite-wal`, `*.sqlite-shm`, `*.db-wal` and `*.db-shm` file is left out too. Copying a live WAL database can capture a torn state.
- Writes `.manifest.json` next to the snapshots. It lists each snapshot's source name, source path and path inside the source, so a restore does not depend on the current `sources` file.
- If `.backup` does not finish in two minutes, because the database is written too often, it uses `VACUUM INTO` instead.
- Runs `restic backup --tag agent-backup --exclude-caches` with those exclusions and your `excludes` file, then `restic forget --prune` to keep 7 daily, 4 weekly and 6 monthly snapshots. `forget` and `restore` only look at snapshots of this machine. The machine name is the host name. Set `RESTIC_HOST` in `env` to change it.
- Creates the repository only when restic says it does not exist.
- Takes a lock, so two runs never overlap. A lock counts only while its process is a `devbox backup` run. A lock file that is empty or unreadable counts for 10 seconds, then it is stale.

`excludes` is a restic exclude file. restic expands `$HOME` in it. `env` is read by `devbox` and its values are never printed.

### Know that it worked

Each run ends by writing when it ended and whether it worked to `~/.local/state/devbox/backup/last.json`. The file holds nothing else, so no path, repository or restic output leaves the machine. The machine's report carries it to the hub, and its page shows when the last backup that worked ended. The hub says so under **Needs attention**, and to its webhook, when a run fails or none has worked for 48 hours. A run refused because another holds the lock does not count as a failure, and a run killed part way records nothing. Run `devbox backup run` on the machine to see why one fails.

### Restore

On a new machine, install `restic`, fill in `~/.config/devbox/backup/env` with the same repository and password, then run:

```sh
devbox backup restore ~/restore            # latest snapshot of this machine
devbox backup restore ~/restore --snapshot 1a2b3c4d
```

It runs `restic restore` into the folder. Files land at `<folder>/<original path>`, for example `~/restore/home/<you>/.claude`. Then it puts each SQLite snapshot at its live path inside the folder, for example `~/restore/home/<you>/.t3/userdata/statev2.sqlite`. It never writes outside the folder.

It prints the folders to move into place. Stop the agents first. Delete any `-wal` or `-shm` file next to a database you replace, or SQLite may replay old changes into the restored file. Then move the files:

```sh
cp -a ~/restore/home/<you>/.t3/userdata/. ~/.t3/userdata/
```

`restore` reads `.manifest.json` from the snapshot. If the snapshot has none, it maps each staged folder to a path with the `sources` file.

To look around by hand, use restic directly:

```sh
set -a; . ~/.config/devbox/backup/env; set +a
restic snapshots
```

## Maintain T3 Code's state

`devbox migrate` edits T3 Code's database, `~/.t3/userdata/statev2.sqlite`, for the jobs the app has no screen for. It moves threads between projects, points a project at a renamed folder, and checks the database.

```sh
devbox migrate doctor
devbox migrate move-threads --to alpha --from beta --from gamma
devbox migrate move-threads --to alpha --from beta --apply
devbox migrate rename-root --project alpha --to ~/Projects/alpha --apply
```

| Command | What it changes |
| --- | --- |
| `doctor [--json] [--check]` | Nothing. It reports whether T3 Code is running, the schema, the event log, each project with its thread count and whether its root exists, mismatches between a thread's column and its payload, session folders missing on disk, and Claude memory left under a symlinked spelling of a project's path. `--check` adds `PRAGMA quick_check`, which reads the whole file. |
| `move-threads --to <project> --from <project>... [--thread <id>]` | The project of each thread, in its column and in its payload. Scheduled tasks on the source projects stay where they are, with a warning. |
| `rename-root --project <project> --to <path>` | The project's workspace root, and the folder of every provider session at or under the old root. With `--apply` it also copies the root's Claude transcripts and memory. |

Name a project by its id or its title. A title that two live projects share is an error that lists both ids.

Every command takes `--db <path>` to work on a copy instead of the live database, and `--claude-home <path>` to say where Claude keeps the files of a provider instance that has no `homePath`.

### What every write does

- A command is a dry run unless you pass `--apply`. With `--apply` it asks `(y/N)` first. `--yes` skips the question. Without a terminal, `--apply` needs `--yes`.
- A write on the live database stops while T3 Code runs. It finds T3 Code through `server-runtime.json`, then through the process list on Linux and macOS. Dry runs and `doctor` open the database read-only, so they are safe while T3 Code runs.
- It checks that the tables and columns it touches exist and that `orchestration_v2_events` is empty. Once T3 Code keeps an event log, edits to its projections stop lasting.
- It backs up the database first with `VACUUM INTO`, to `~/.t3/backups/statev2-<stamp>.sqlite` or to `$T3_BACKUP_DIR`.
- It writes in one transaction. Then it checks the row counts and that `PRAGMA quick_check` reads the same as before. On a mismatch it prints the command that restores the backup.

### Claude transcripts and memory

Claude Code keeps them in `<home>/projects/<slug>`. The slug is the resolved folder with every character that is not a letter or digit turned into `-`. When a root moves, the files stay under the old slug, so `rename-root --apply` copies them to the new one.

- The Claude homes come from `$T3_HOME/userdata/settings.json`, one for each provider instance with the `claudeAgent` driver. An instance without a `homePath` uses `~/.claude`, or `--claude-home` when you pass it. `doctor` warns when `CLAUDE_CONFIG_DIR` points somewhere else.
- Files never move from one home to another. The root and every Claude session folder under it are copied. Sessions of other agents are not.
- Slugs come from the real path on this machine, so a symlinked parent gives the slug Claude writes.
- The copy is additive. It never changes or deletes a source file. It skips a file that is already there and the same. It never overwrites a file that differs, and lists it as a conflict at the end. It skips symlinks and counts them.
- The copy runs after the question and before the database transaction. If the copy fails, the database stays as it was, and running the command again finishes the job.
- `--db` on a copy is a rehearsal, so no files are copied and a note says so. A `--db` path that names the live database is not a copy.

### Environment

`T3_HOME` replaces `~/.t3` for the live database, the runtime file, the settings, and the backups. `T3_BACKUP_DIR` replaces the backup folder. `NO_COLOR` turns color off.

Output goes to stderr in the style of the Vercel CLI, so a pipe gets only data. `doctor --json` prints one document on stdout. A wrong command line exits with 2, and any other failure exits with 1.

## Develop

This repo is a [Turborepo](https://turborepo.dev) workspace on Bun, with one lockfile.

| Package | Where | What it is |
| --- | --- | --- |
| `devbox` | `packages/cli` | The command-line tool, on Bun and Effect. |
| `hub` | `apps/hub` | The hub page, a Next.js app that exports static files. |
| `site` | `apps/site` | The project's site, a Next.js app that exports static files. It says only what this page says. |

```sh
bun install          # every package
bun run dev          # the hub on port 3780, its page on port 3790 and the site on port 3800, all restarting on a change
bun run check        # lint and format, for the whole repo
bun run typecheck    # tsrs --noEmit
bun run test         # the commands in-process against fixture databases, and the page's helpers
bun run build        # packages/cli/dist/devbox, apps/hub/out and apps/site/out
```

`typecheck`, `test` and `build` run through `turbo`, which skips a package whose inputs have not changed. `check` runs Ultracite once for the repo, and `bun run fix` formats and fixes what a tool can. Add `--filter devbox` or `--filter hub` after `--` to run one package: `bun run test -- --filter devbox`. `turbo` hides `CLAUDE_CONFIG_DIR` from the tests, which must not see it. To run them without `turbo`, use `env -u CLAUDE_CONFIG_DIR bun test` in `packages/cli`.

`install.sh` installs only what the CLI needs (`bun install --production --filter devbox`), so a machine does not download the page's dependencies unless `devbox up --hub` builds the page.
