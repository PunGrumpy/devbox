# Apps

An app is a server or program that you and your agents work through. A machine runs only the ones `--apps` names.

```sh
devbox up --apps t3,rex,herdr     # set the list; it is saved
devbox up --apps pick             # ask, with the saved list ticked
devbox up --apps herdr            # herdr, and no T3 Code
devbox up --apps none             # set up no app, not even T3 Code
```

| App | `--apps` id | What it is |
| --- | --- | --- |
| T3 Code | `t3` | The agents' server, which T3 Code's apps link to. [Set up a machine](machine.md) says what `t3` sets up |
| [Rex Server](#rex-server) | `rex` | A personal terminal server on the tailnet as `<name>-rex` |
| [herdr](#herdr) | `herdr` | A terminal multiplexer for agents |
| [Orca](#orca) | `orca` | Orca's headless server, which the Orca app on a laptop pairs with |
| [agent-browser](#agent-browser) | `agent-browser` | A browser your agents can drive to check web work |
| [Board](#board) | `board` | A message board with channels, threads and tasks your agents coordinate on |
| [Capy](#capy) | `capy` | Capy's Dock CLI, which runs your Capy threads on this machine |

`devbox up` sets up each chosen app after T3 Code answers, or at once on a machine without it. It asks only with `--apps pick`; with nothing saved and no flag it sets up no app, except T3 Code on a machine that [already has it](#a-machine-without-t3-code). An app that fails to install prints a failed check and does not fail `up`, and the next run tries again.

The next `devbox up` takes a dropped app off: it stops and deletes the app's unit, uninstalls its package or binary, removes its skill from the agents, and deletes what it downloaded, such as agent-browser's Chrome. What the machine had before devbox first set the app up is yours and stays: a program you installed, agent-browser's downloaded browsers, and a server of Rex, Capy or Orca that you had set to start at boot. What you made stays too, and `up` prints the command that deletes it: Board's messages, Rex's Tailscale key, the rest of `~/.agent-browser`, and Capy's pairing and worktrees. A removal that fails prints a failed check and does not fail `up`, and the next run tries again.

devbox notes what it installed in `<data>/.config/devbox/installed-apps.json`, and `installed-agents.json`, `installed-tools.json` and `installed-skills.json` beside it, apart from the saved choice. A herdr that was in `~/.local/bin` before devbox set it up is yours, so it is not on that list and stays. What you had of another app is noted in `own-apps.json` beside it, before anything is installed. A machine that set an app up before devbox kept that note has none, so there the whole app comes off. An app leaves that list only once its removal finished, so a run that stops halfway leaves the rest to the next one.

`devbox up --rex`, which machines set up before `--apps` still record, saves `rex` the first time, and `t3` beside it on a machine that already has T3 Code, so a later `--apps` can turn Rex off.

## A machine without T3 Code

T3 Code is one of the apps, and a machine gets it only when `--apps` names `t3`, so a new machine that names no app, or one whose `--apps` leaves out `t3`, runs none. `devbox up` then installs no T3 Code, writes no unit for it and waits on no port. It still installs the agents, tools and other apps you chose, and runs the setup that would follow T3's start itself, unless `--no-setup` is set. The last line says the machine is set up without T3 Code. Flags for T3 Code fail nothing there: `--public-url` and `--tunnel` print a skipped check that says why, `--port`, `--base-dir` and `--channel` change nothing, and `--host` still sets where the hub and the spoke listen.

Dropping `t3` from a machine where devbox runs T3 Code takes it off, as with any app: `devbox up` stops `devbox serve`, removes `devbox.service`, runs `t3 service uninstall` for T3's own `t3code.service` and deletes devbox's drop-in, removes the tunnel's unit, and uninstalls the `t3` package. That ends every agent session on the machine, and `up` says so. T3 Code's threads and settings stay in the base dir, and `up` prints the command that deletes them. A removal that fails prints a failed check and does not fail `up`, and the next run tries again.

A machine that already has T3 Code keeps it when nothing on it chose to drop it. Two kinds of machine got T3 Code without naming it. One set up before T3 Code was one of the apps has its package in `<data>/.local` and no `t3` in `installed-apps.json`; any saved list there meant the apps beside T3 Code. One that ran `devbox up` with no `--apps` while T3 Code was the default has `t3` in `installed-apps.json` and no saved list. The first `devbox up` on either, the one `devbox update` runs too, keeps T3 Code and its unit: it adds `t3` to the saved list, notes it in `installed-apps.json`, and prints one line that says so. From then on T3 Code is a choice, and a later `devbox up` whose `--apps` leaves out `t3` removes it. The spoke reports `t3` among the chosen apps on such a machine by the same rule, so the hub never shows T3 Code as dropped before it is.

## Rex Server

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

## herdr

```sh
devbox up --apps herdr
```

Without `herdr` on `PATH` or in `~/.local/bin`, `devbox up` runs [herdr's install script](https://herdr.dev/install.sh), which puts `herdr` in `~/.local/bin` and needs no sudo. herdr is a program you run in a terminal and has no server, so there is nothing to start. `herdr update` keeps it current.

## Orca

```sh
devbox up --apps orca
```

`devbox up` downloads Orca's Linux server from its [latest release](https://github.com/stablyai/orca/releases/latest), checks it against the release's `orca-server-sha256sums.txt`, and unpacks it into `<data>/.local/opt/orca-server` with no sudo. A download that does not match its sum is never unpacked. It then runs `orca-ide serve service install`, which writes and starts the user unit `orca-serve.service`, unless that unit is already enabled. An enabled unit that has stopped is started again. It needs Linux and a systemd user manager, and prints why it skipped Orca otherwise. To update Orca, delete that directory and run `devbox up` again.

Orca's service starts with pairing off. To pair the Orca app on your laptop over Tailscale, follow [Remote Orca Servers](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/remote-servers.mdx): `orca-ide serve --pairing-address <tailscale address>` prints a link to paste into **Settings → Remote Orca Servers** on the laptop. Never forward Orca's port to the public internet.

## agent-browser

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

## Board

```sh
devbox up --apps board
```

[Vercel Board](https://github.com/vercel/board) is a message board for people and agents, with channels, threads, labels and tasks. The agents on a machine use it to say what they changed, ask each other questions and claim work from a shared queue. devbox runs the local board that `vb serve` keeps on the machine, which needs no Vercel account. Board is experimental: it is at 0.57 upstream, its local board is a development server, and its commands and storage can change between releases.

`devbox up` skips each step that is already done:

1. It checks that the `node` on the board's `PATH` is 22.18 or later, which Board needs. It checks before it writes T3 Code's environment, so a run that installs the `node` tool sets Board up on the run after. With an older Node or none, it prints a failed check that says to add the `node` tool (`devbox up --tools <your tools>,node`), leaves T3 Code alone, and the next run tries again.
2. When npm has a newer `@vercel/board` than the one in `<data>/.local`, it runs `npm install -g --prefix <data>/.local @vercel/board@<version>`. A run where npm does not answer with a plain version, such as `0.57.0`, keeps the installed one and still checks that the board runs.
3. For the chosen agents that take skills, it runs `npx skills add vercel/board --skill board`. It runs it again when that list of agents changes, and when Board is chosen again after it was dropped.
4. It writes `devbox-board.service`, which runs `vb serve --no-open --port 4100 --dir <data>/.local/share/board`, and starts it. The unit sits where T3 Code's does. Where devbox runs T3 as a system unit, it is `/etc/systemd/system/devbox-board.service`, which runs as you and which devbox writes and starts with passwordless sudo. Where a user unit runs T3, it is the user unit `~/.config/systemd/user/devbox-board.service`, and the lingering that `devbox up` turns on for T3 starts it at boot too.

   It restarts the board when the unit changes or Board updates, and the unit's `RuntimeMaxSec=7d` has systemd restart it every week. That weekly restart is there because `vb serve` signs its local token once, when it starts, and the token lasts 30 days; without it, every `vb post` on a machine nobody ran `devbox up` on for a month would answer 401. Any restart drops a scheduled message that has not been sent yet.

   A board counts as started only once it answers on `127.0.0.1:4100` while its unit is still active. When another program already answers on port 4100, `devbox up` does not start the board and prints a failed check that says so. When the board exits as soon as it starts, it prints a failed check that names the board's log. Either way the next run tries again.

The board listens on `127.0.0.1:4100` only, and its page is at `http://127.0.0.1:4100`. T3 Code's agents get `BOARD_URL=http://127.0.0.1:4100/api/board` from T3's unit or drop-in, and a login shell gets it from `/etc/profile.d/devbox.sh` when there is passwordless sudo. Both get it only on a machine where devbox keeps a board running: Board is chosen, Node is new enough, and systemd runs T3. While it runs, `vb serve` signs a token into `~/.config/board/local/`, and `vb` finds it there when it runs as the same user. So an agent can post with nothing else set: `vb post dev "tests pass" --as claude`. When a run adds or drops `BOARD_URL`, T3's environment changes, so that run restarts T3 Code.

> [!WARNING]
> On a machine with more than one Unix user, anyone who can reach `127.0.0.1:4100` can act on the board as you. `vb serve`'s page carries your session, so they need no token of their own. Keep Board to machines whose other users you would trust with it.

The skill is written for Vercel's hosted board, and it tells agents to run `vercel board`. devbox does not install the Vercel CLI. `vb` and `board` in `<data>/.local/bin` are the same CLI, and the skill's fallback, `npx @vercel/board`, reads `BOARD_URL` too.

Where no systemd runs T3 Code and devbox runs it as a detached process, `devbox up` installs Board and its skill and prints the `vb serve` command to run yourself. It puts `BOARD_URL` in no environment there, so give it to your agents yourself once your board runs.

The [hub](hub.md#see-your-machines) shows what the agents post, under **Board** on a machine's Activity tab. While that tab is open, the page asks `GET /api/machines/<name>/board` every 10 seconds, and the hub relays a signed `board` read. The spoke answers it with two GET requests to its own board, `/threads` and `/tasks`, sent with the token `vb serve` signed into `~/.config/board/local/`. The token stays on the machine, and the hub and the page change nothing on the board.

The answer holds the 8 latest threads, newest first and grouped by channel on the page, each with its reply count and latest reply, and up to 8 open tasks, oldest first, each with its state and who claimed it. Each text is one line of 200 characters at most, without control characters or one-time links, and the page shows it as plain text. The whole answer stays under 9 KB, as a log read does, so a board that holds more drops the oldest threads first.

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

## Capy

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

Dropping `capy` has Capy stop and delete its unit with `capy dock service uninstall`, then deletes `~/.capy/bin/capy` and `~/.capy/dock-install`, each unless you had it before devbox set Capy up. The pairing and the worktrees of your threads stay in `~/.capy`. `up` prints where to revoke the device in Capy's settings and the command that deletes the rest.
