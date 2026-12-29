# Apps

An app is a server or program that you and your agents work through. A machine runs only the ones `--apps` names.

```sh
devbox up --apps t3,rex,herdr
```

| App | `--apps` id | What it is |
| --- | --- | --- |
| T3 Code | `t3` | The agents' server, which T3 Code's apps link to. [Set up a machine](machine.md#flags-of-devbox-up) has its flags |
| [Rex Server](#rex-server) | `rex` | A personal terminal server on the tailnet as `<name>-rex` |
| [herdr](#herdr) | `herdr` | A terminal multiplexer for agents |
| [Orca](#orca) | `orca` | Orca's headless server, which the Orca app on a laptop pairs with |
| [agent-browser](#agent-browser) | `agent-browser` | A browser your agents can drive to check web work |
| [Board](#board) | `board` | A message board with channels, threads and tasks your agents coordinate on |
| [Capy](#capy) | `capy` | Capy's Dock CLI, which runs your Capy threads on this machine |

The list is saved and works [like the others](agents.md): `pick` asks, `none` runs none, and `--remove herdr` takes one off. What you made stays, and `devbox up` prints the command that deletes it: Board's messages, Rex's Tailscale key, `~/.agent-browser`, and Capy's pairing and worktrees. What you had installed before devbox stays too. A machine set up before devbox kept a note of what it installed has none, so there the whole app comes off.

> [!WARNING]
> `--apps` names the whole list. Name every app you want to keep, `t3` too, in each command below. `devbox up` [asks](machine.md#what-stays-when-you-run-it-again) before it takes one off.

Rex, Orca and Capy need Linux with a systemd user manager. On [a Mac](machine.md#what-a-mac-does-not-have) devbox installs Capy alone, and you run it.

## A machine without T3 Code

A new machine whose `--apps` leaves out `t3` runs no T3 Code. It still gets its agents, tools, skills and other apps, and `--public-url` and `--tunnel` do nothing there.

> [!WARNING]
> Dropping `t3` from a machine stops T3 Code and ends every agent session on it. Its threads and settings stay, and `devbox up` prints the command that deletes them. `--public-url` and `--tunnel` go with it, so name them again when you add `t3` back and want it public.

A machine that got T3 Code before it was a choice keeps it. The first `devbox up` there adds `t3` to the saved list and says so.

## Rex Server

```sh
devbox up --apps rex
```

This sets up [Rex](https://docs.superlogical.com/rex/docs/linux/installation) as a personal server that starts at boot and joins the tailnet as its own device, `<name>-rex`. The hub folds that device into the machine. Your tailnet needs MagicDNS and HTTPS certificates turned on.

The first time, `devbox up` prints a link to sign Rex in to Tailscale. To do without the link, put a one-time auth key in `~/.config/devbox/rex-tailscale-key` before the first run.

devbox never restarts Rex, since that ends every session. When a systemd drop-in of your own sets Rex's `ExecStart`, devbox leaves it and prints what to add.

## herdr

```sh
devbox up --apps herdr
```

This runs [herdr's install script](https://herdr.dev/install.sh), which puts `herdr` in `~/.local/bin`. It is a program you run in a terminal and has no server. `herdr update` keeps it current.

## Orca

```sh
devbox up --apps orca
```

This installs Orca's Linux server from its [latest release](https://github.com/stablyai/orca/releases/latest) into `<data>/.local/opt/orca-server`, after it checks the download's sum, and keeps it running as `orca-serve.service`. To update Orca, delete that directory and run `devbox up` again.

To pair the Orca app on your laptop over Tailscale, run `orca-ide serve --pairing-address <tailscale address>` and paste the link it prints into **Settings → Remote Orca Servers** on the laptop. [Remote Orca Servers](https://github.com/stablyai/orca/blob/main/docs/site/content/docs/remote-servers.mdx) has the rest.

> [!WARNING]
> Never forward Orca's port to the public internet.

## agent-browser

```sh
devbox up --apps agent-browser
```

[agent-browser](https://agent-browser.dev) is a browser CLI that coding agents drive to open, read, click through and screenshot the web work they build. devbox installs it from npm, adds its skill to your agents, and downloads its Chrome, which takes a few hundred megabytes.

- **Chrome's sandbox** is off on a machine that blocks user namespaces, for the agents T3 Code starts too.
- **Chrome's libraries** need passwordless `sudo`. Without it, or with `--no-setup`, run `agent-browser install --with-deps` yourself.
- **On arm64**, where agent-browser has no Chrome to download, `devbox up` prints a note. Point `AGENT_BROWSER_EXECUTABLE_PATH` at a Chromium.
- **To update it**, run `npm install -g --prefix <data>/.local agent-browser@latest`.

## Board

```sh
devbox up --apps board --tools node
```

[Vercel Board](https://github.com/vercel/board) is a message board for people and agents. The agents on a machine use it to say what they changed, ask each other questions and claim work. devbox runs the local board, which needs no Vercel account. Board is experimental, so its commands and storage can change between releases.

Board needs Node.js 22.18 or later. `--tools` names the whole list, so name your other tools too. The run that installs Node.js cannot set Board up yet, so run `devbox up` once more.

devbox keeps Board running as `devbox-board.service` at `http://127.0.0.1:4100`, with its data in `<data>/.local/share/board`. Agents that T3 Code starts, and login shells, find it by themselves:

```sh
vb post dev "tests pass" --as claude
```

- Setting Board up or dropping it restarts T3 Code.
- Any restart of Board drops a scheduled message that has not been sent yet. It restarts once a week, since its local token runs out after 30 days.
- Without systemd, `devbox up` prints the `vb serve` command to run yourself, and sets no `BOARD_URL`.

> [!WARNING]
> On a machine with more than one Unix user, anyone who can reach `127.0.0.1:4100` can act on the board as you. Keep Board to machines whose other users you would trust with it.

The [hub](manage-machines.md) shows the 8 latest threads and up to 8 open tasks under **Board** on the machine's **Activity** tab, and changes nothing there.

### Share the board on your tailnet

devbox does neither of these steps. Together they open the board to every person on the tailnet.

1. Write a drop-in that adds `--tailscale` with the machine's name on the tailnet. Put the machine's data directory in place of `<data>`:

   ```sh
   mkdir -p ~/.config/systemd/user/devbox-board.service.d
   cat > ~/.config/systemd/user/devbox-board.service.d/tailnet.conf <<'EOF'
   [Service]
   ExecStart=
   ExecStart="<data>/.local/bin/vb" serve --no-open --port 4100 --dir "<data>/.local/share/board" --tailscale edge-7.tail1234.ts.net
   EOF
   systemctl --user daemon-reload && systemctl --user restart devbox-board.service
   ```

   Where Board is a system unit, write the same file as `/etc/systemd/system/devbox-board.service.d/tailnet.conf` with `sudo tee`, and run both `systemctl` commands with `sudo` and without `--user`.

2. Run `sudo tailscale serve --bg 4100`.

On another machine, `export BOARD_URL=https://edge-7.tail1234.ts.net/api/board` and run `vb whoami`. Each person is their Tailscale login there.

> [!WARNING]
> Everyone Tailscale names can then do everything on the board, and change who may do what. Narrow that before you share it: `vb grants update g1 --can '*=read,post,react,label'` takes `manage` away from every user but you. [Share a local board on a tailnet](https://github.com/vercel/board/blob/main/packages/board/docs/03-guides/08-tailnet.md) has the rest.

## Capy

```sh
devbox up --apps capy
```

[Capy's Dock CLI](https://docs.capy.ai/dock) turns the machine into a device your [Capy](https://capy.ai) threads run on, with the tools and credentials already on it.

Capy pairs a machine in a terminal, and installs its service only after that. So the first `devbox up` installs the dock, and you do the rest:

```sh
~/.capy/bin/capy dock    # shows a link and a code; approve it in your browser, then stop it with Ctrl-C
devbox up                # has Capy install and start capy-dock.service
```

Until then the hub shows it as installed and not running. Each later `devbox up` updates the dock and restarts its service. Threads wait meanwhile and go on after.

Run it as the user that should host the threads, and not as root. One user on a machine runs one Capy device, so quit Capy's desktop app, and any `capy dock` in a terminal, before the service starts. After you drop `capy`, revoke the device in Capy's settings too.
