# devbox docs

What do you want to do?

- **Put a site on a server you have.** [Run the hub on Cloudflare](cloudflare.md#run-the-hub-on-cloudflare-workers), then [deploy a project](projects.md).
- **Set up a machine to code on.** Run the [install command](../README.md#a-machine-you-code-on), then read [Set up a machine](machine.md).
- **Deploy on a hub someone else runs.** Read [what your role may do](hub.md#let-other-people-in), then [what a deploy does](projects.md#what-a-deploy-does).

## Run the hub

- [Use devbox with Cloudflare](cloudflare.md): the hub as a Worker, and public addresses for machines
- [Run the hub on a machine](hub.md): `devbox hub`, GitHub sign-in, people, agents and the API
- [Manage machines from the hub](manage-machines.md): update, change, add and remove machines, and get their disk space back
- [Get notices from the hub](notices.md): webhooks and their signatures
- [Share a setup between your machines](setups.md): agents, skills and accounts, changed in one place
- [Keep your dotfiles on the hub](dotfiles.md): your shell, Git and agent rules on every machine, with one line

## Run servers

- [Run the daemon as root](daemon.md): `devboxd`, and what a hub may ask it for
- [Deploy projects](projects.md): run a repo or an image behind its own domains
- [Run databases](databases.md): PostgreSQL on your own machine
- [Make a machine at a cloud provider](provision.md): `devbox provision`, with OpenTofu or Terraform

## Set up machines you code on

- [Set up a machine](machine.md): install, flags, updates and the shell
- [Agents, tools and skills](agents.md): what `devbox up` installs, and how to change it
- [Apps](apps.md): T3 Code, Rex Server, herdr, Orca, agent-browser, Board and Capy
- [Set up a hosted box](hosted-boxes.md): Upstash Box and instabox
- [Reach T3 Code from another device](remote-access.md): Tailscale, Cloudflare Tunnel, T3 Connect and links
- [Back up agent memory](backup.md): nightly restic backups of every machine, and how to restore one
- [Get disk space back](clean.md): `devbox clean` takes finished worktrees and package caches
- [Maintain T3 Code's state](t3-state.md): `devbox migrate`

## Change devbox

- [Develop](develop.md): packages, commands and the hub page
- [Design the hub page](design.md): what a row can do, and the parts, colours, motion and words it is made of
- [What devbox is and is not](direction.md): what sets it apart, and what it never does

## Words

The hub, the command line and these docs mean the same thing by each word.

| Word | What it is |
| --- | --- |
| hub | One page and one API for all your machines. |
| machine | A computer that a daemon reports from. `devboxd` runs only on Linux. `devbox up` runs on a Mac too, [with less](machine.md#what-a-mac-does-not-have). |
| daemon | What runs on a machine and answers the hub. [`devboxd`](daemon.md) runs as root, and [`devbox spoke`](manage-machines.md#vitals-updates-and-pairing) runs as you. |
| provider | Where a machine comes from: your own hardware, a VPS, a hosted box. |
| blueprint | A file that describes a machine to make: its provider, user, packages, dotfiles and hub. See [`devbox provision`](provision.md). |
| agent | A coding agent's CLI, such as Claude Code or Codex. See [Agent CLIs](agents.md#agent-clis). |
| app | A server or program that you and your agents work through, such as T3 Code or herdr. See [Apps](apps.md). |
| tool | A language or command-line tool that mise installs. See [Tools](agents.md#tools). |
| skill | Instructions on GitHub that an agent follows. See [Skills](agents.md#skills). |
| project | A repo or an image that runs on one machine behind its own domains. See [Deploy projects](projects.md). |
| release | One version of a project, built once. A rollback goes to the one before, which stays on the machine. |
| database | A PostgreSQL server that runs on one machine, with its data. See [Run databases](databases.md). |
| setup | What machines share under one name: agents, apps, tools, skills, accounts and files. See [Share a setup between your machines](setups.md). |
| run | One job the hub had a machine do, such as an update or an install. A machine does one at a time. See [Activity](manage-machines.md#activity). |
