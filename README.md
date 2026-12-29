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

A machine can be a VPS, a hosted box, a computer under your desk or a VM in your own cloud. The control plane is one page, the hub. You host that too, and no part of devbox is a service someone else runs for you.

## Install

Choose what the machine is for. One machine can be both.

### A server for your projects

1. [Run the hub on Cloudflare](./docs/cloudflare.md#run-the-hub-on-cloudflare-workers), once for all your machines.
2. On the hub, select **New machine**, then **A server I have**. Type a name, and run the command it makes on the server. When the server has no Docker, the page says how to install it.
3. Select **New project**, paste the address of a repo with a `Dockerfile`, add a domain that points at the server, and press **Deploy**.

[Deploy projects](./docs/projects.md) says what the server and the repo need.

### A machine you code on

Run this on Linux or a Mac, as the user your agents will run as. [A Mac gets less](./docs/machine.md#what-a-mac-does-not-have).

```sh
curl -fsSL https://raw.githubusercontent.com/PunGrumpy/devbox/main/install.sh | sh -s -- up --agents claude,codex --apps t3
```

It installs Claude Code, Codex and T3 Code, because the command names them. Name [others](./docs/agents.md), or none: devbox installs only what you ask for, and you can add more at any time. Sign in to each agent with your own account. To update, run `devbox update`. It keeps what the machine has.

To see and run the machine from a hub on Cloudflare, select **New machine**, then **A machine I code on** there, and run the command it makes. It asks before it installs [`devboxd` as root](./docs/machine.md#what-runs-as-root). T3 Code and the agents run as you.

[Set up a machine](./docs/machine.md) lists every flag. For Upstash Box and instabox, use the [start scripts](./docs/hosted-boxes.md). To see such machines on a page without Cloudflare, [run the hub on one of them](./docs/hub.md).

## What you get

- **One page for every machine.** The hub shows each machine's load, disks, agents, apps and last runs, and [sends a notice](./docs/notices.md) when one goes offline.
- **Projects on your own domains.** devbox [builds a repo, checks it and moves visitors over](./docs/projects.md), with HTTPS. Visitors never get a release that fails its check.
- **Databases.** A server can run [PostgreSQL](./docs/databases.md) for your projects.
- **Agents that ship.** An agent with [a token of its own](./docs/hub.md#give-an-agent-a-token-of-its-own) deploys, reads why it failed, fixes the code and deploys again. It can do nothing else to the machine.
- **The agents you choose.** `devbox up` installs [Claude Code, Codex, Devin, OpenCode, Antigravity CLI and Grok Build](./docs/agents.md#agent-clis).
- **Apps, languages and skills.** Pick [apps](./docs/apps.md) such as T3 Code and Rex Server, [languages](./docs/agents.md#tools), and [skills](./docs/agents.md#skills) from any GitHub repo.
- **Changes without ssh.** Tick an agent or an app on a machine's page and select **Apply**.
- **Machines from a file.** [`devbox provision`](./docs/provision.md) makes one at Hetzner, DigitalOcean or an OpenStack cloud.
- **Backups of agent memory.** A nightly run copies threads and memory to an [encrypted restic repository](./docs/backup.md) you own. You turn it on for every machine at once on the hub's page.
- **Disk space back.** [`devbox clean`](./docs/clean.md) takes worktrees whose work is in the default branch, and package caches. It asks first.

## How it works

```text
you ─▶ hub ─ signed requests ─▶ daemon on each machine ─▶ projects, databases, agents, apps
```

Each machine runs a daemon that reports to the hub every minute. When you change something on the page, the hub signs a request, and the daemon does the work with devbox's own code. The docs say [what each word means](./docs/README.md#words).

## Security

- **A machine obeys only the hubs you name.** It takes a request once, within a minute, and only with a signature from a key you passed to `--trust`.
- **A hub cannot send a command line.** It asks for one of a fixed list of [actions](./docs/manage-machines.md) and, on a server, only for the [ops](./docs/daemon.md#root-ops-a-hub-can-ask-for) root allowed there.
- **A trusted hub is still powerful.** It can deploy code it chooses in a container, make a machine install devbox on another host over ssh, and add any GitHub skill, which an agent then follows with full access. Trust only a hub you run.

## Develop

devbox is TypeScript on [Bun](https://bun.sh) and [Effect](https://effect.website), in one Turborepo workspace.

```sh
bun install
bun run dev    # the hub on port 3780, its page on 3790, the site on 3800
```

[Develop](./docs/develop.md) describes the packages and the checks a change must pass. [AGENTS.md](./AGENTS.md) says what a coding agent must never do here.

## License

[MIT](./LICENSE)
