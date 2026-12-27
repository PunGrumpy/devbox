<p align="center">
  <img src="./apps/site/app/icon.svg" width="80" height="80" alt="devbox logo" />
</p>

<h1 align="center">devbox</h1>

<p align="center">Run coding agents on machines you own.</p>

<p align="center">
  <a href="#install">Install</a> ·
  <a href="./docs/README.md">Docs</a> ·
  <a href="#security">Security</a> ·
  <a href="#develop">Develop</a>
</p>

devbox is an open-source platform for running coding agents on machines you own. Install it once on each machine, then run everything from one control plane.

A machine can be a VPS, a hosted box, a computer under your desk or a VM in your own cloud. You host all of it. No part of devbox is a service someone else runs for you.

## What you get

- **One page for every machine.** The hub shows each machine's load, disks, agents, apps and last runs. It can send a webhook when a machine goes offline.
- **Machines from a file.** [`devbox provision`](./docs/provision.md) makes one at Hetzner, DigitalOcean or an OpenStack cloud with OpenTofu or Terraform, and sets up your user, packages and dotfiles on its first boot.
- **Projects on your own domains.** Give a machine a repo or an image. devbox [builds it, checks it and moves visitors over](./docs/projects.md), with HTTPS, and a release that fails its check gets none.
- **Agents that ship.** An agent with a [deploy token](./docs/projects.md#let-an-agent-deploy) deploys, reads why it failed, fixes the code and deploys again. It can do nothing else to the machine.
- **The agents you choose.** `devbox up` installs [Claude Code, Codex, Devin, OpenCode, Antigravity CLI and Grok Build](./docs/agents.md#agent-clis). You sign in to each with your own account.
- **The apps they work through.** Pick from [T3 Code, Rex Server, herdr, Orca, agent-browser, Board and Capy](./docs/apps.md). A machine gets none until you name one.
- **Languages and skills.** mise installs [Node.js, Python, Go, Rust and seven more tools](./docs/agents.md#tools). [Skills](./docs/agents.md#skills) come from any GitHub repo you name.
- **Changes without ssh.** Tick an agent or an app on a machine's page and select **Apply**. The machine installs what you added and removes what you dropped.
- **Backups of agent memory.** A nightly run copies threads and memory to an [encrypted restic repository](./docs/backup.md) you own.

## Install

Run this on a Linux machine:

```sh
curl -fsSL https://raw.githubusercontent.com/PunGrumpy/devbox/main/install.sh | sh -s -- up
```

It installs Bun if it is missing, clones devbox into `~/.devbox`, and runs `devbox up`. It installs Claude Code, Codex, Go and Rust unless you name others. Run the command again to update.

`devbox up` leaves your Git name and email alone. To give every Claude Code home on the machine your own rules, write them in [`~/.config/devbox/AGENTS.md`](./docs/machine.md#your-own-agent-rules).

To name the machine and choose what it gets, pass flags:

```sh
devbox up --name edge-7 --agents claude,codex --apps t3 --tools node,python
```

[Set up a machine](./docs/machine.md) lists every flag. For Upstash Box and instabox, use the [start scripts](./docs/hosted-boxes.md).

## Run the hub

The hub runs on one of your machines or as a Cloudflare Worker in your own account.

1. Start it on a machine with [`devbox up --hub`](./docs/hub.md), or [deploy the Worker](./docs/cloudflare.md#run-the-hub-on-cloudflare-workers).
2. [Sign in with GitHub](./docs/hub.md#sign-in-with-github). Only the accounts you list get in.
3. Select **New machine** for each other machine. For a server that runs your projects, the hub writes the [command that joins it](./docs/daemon.md#install-the-daemon-as-root). For one you code on, it writes the install command, or [installs over ssh](./docs/manage-machines.md#add-a-machine-from-one-of-yours) from a machine you already have.
4. [Change what a machine has](./docs/manage-machines.md#change-what-a-machine-has) from its page.

## How it works

```text
you ─▶ hub ─ signed requests ─▶ daemon on each machine ─▶ agents, apps, tools, skills
```

Each machine runs a daemon that reports to the hub every minute. When you change something on the page, the hub signs a request, and the daemon does the work with devbox's own code. The docs define [the nine words](./docs/README.md#words) devbox uses, such as hub, daemon and run.

## Security

- **A machine obeys only the hubs you name.** It takes a request once, within a minute, and only with a signature from a key you passed to `--trust`.
- **A hub cannot send a command line.** It asks for one of a [fixed list of actions](./docs/manage-machines.md), such as update or change the apps.
- **A trusted hub can install software.** It can make a machine install devbox on another host over ssh, and add any GitHub skill, which an agent then follows with full access. Trust only a hub you run.

## Documentation

- [Set up a machine](./docs/machine.md)
- [Agents, tools and skills](./docs/agents.md)
- [Apps](./docs/apps.md)
- [Run the hub on a machine](./docs/hub.md) or [on Cloudflare](./docs/cloudflare.md)
- [Manage machines from the hub](./docs/manage-machines.md)
- [Reach T3 Code from another device](./docs/remote-access.md)
- [Back up agent memory](./docs/backup.md)

[All docs](./docs/README.md) has the full list.

## Develop

devbox is TypeScript on [Bun](https://bun.sh) and [Effect](https://effect.website), in one Turborepo workspace.

```sh
bun install
bun run dev    # the hub on port 3780, its page on 3790, the site on 3800
```

`bun run check`, `typecheck`, `test` and `build` must all pass before a change is done. [Develop](./docs/develop.md) describes the packages, and [AGENTS.md](./AGENTS.md) says what a coding agent must never do here.

## License

[MIT](./LICENSE)
