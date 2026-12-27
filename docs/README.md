# devbox docs

These pages hold every flag, path and request devbox uses. To install devbox, start with the [README](../README.md#install).

## Set up machines

- [Set up a machine](machine.md): install, flags, updates and the shell
- [Agents, tools and skills](agents.md): what `devbox up` installs, and how to change it
- [Apps](apps.md): T3 Code, Rex Server, herdr, Orca, agent-browser, Board and Capy
- [Make a machine at a cloud provider](provision.md): `devbox provision`, with OpenTofu or Terraform, cloud-init and dotfiles
- [Set up a hosted box](hosted-boxes.md): Upstash Box and instabox
- [Run the daemon as root](daemon.md): `devboxd`, and what a hub may ask it for

## Run the hub

- [Run the hub on a machine](hub.md): `devbox hub`, GitHub sign-in and MCP
- [Use devbox with Cloudflare](cloudflare.md): the hub as a Worker, and public addresses for machines
- [Manage machines from the hub](manage-machines.md): update, change, add and remove machines
- [Get notices from the hub](notices.md): webhooks and their signatures

## Work with what is on a machine

- [Deploy projects](projects.md): run a repo or an image behind its own domains, and let an agent ship it
- [Run databases](databases.md): PostgreSQL on your own machine
- [Reach T3 Code from another device](remote-access.md): Tailscale, Cloudflare Tunnel, T3 Connect and links
- [Back up agent memory](backup.md): nightly restic backups, and how to restore one
- [Maintain T3 Code's state](t3-state.md): `devbox migrate`

## Change devbox

- [Develop](develop.md): packages, commands and the hub page
- [Design the hub page](design.md): what a row can do, and the parts, colours, motion and words it is made of
- [Where devbox is going](direction.md): what comes next, and the shapes it is built against

## Words

devbox uses thirteen words, and the hub, the command line and these docs mean the same thing by each.

| Word | What it is |
| --- | --- |
| hub | The control plane. One page and one API for all your machines. |
| machine | A computer with devbox installed. [`devbox up`](machine.md) sets up Linux. |
| daemon | What runs on a machine and answers the hub. Today that is one of two programs: [`devbox spoke`](manage-machines.md#vitals-updates-and-pairing), which runs as you, and [`devboxd`](daemon.md#install-the-daemon-as-root), which runs as root. |
| provider | Where a machine comes from: your own hardware, a VPS, a hosted box. devbox has a start script for [Upstash Box](hosted-boxes.md#upstash-box) and one for [instabox](hosted-boxes.md#instabox), and the install command works on any other Linux machine. |
| blueprint | A file that describes a machine that is not there yet: its provider, user, packages, dotfiles and hub. [`devbox provision`](provision.md) makes the machine from it. |
| agent | A coding agent's CLI, such as Claude Code or Codex. See [Agent CLIs](agents.md#agent-clis). |
| app | A server or program that you and your agents work through, such as T3 Code, herdr or Board. See [Apps](apps.md). |
| tool | A language or command-line tool that mise installs. See [Tools](agents.md#tools). |
| skill | Instructions on GitHub that an agent follows. See [Skills](agents.md#skills). |
| project | A repo or an image that runs on one machine behind its own domains. Not an app, which is what you and your agents work through. See [Deploy projects](projects.md). |
| release | One version of a project, built once. A rollback goes to the one before, which stays on the machine. |
| database | A PostgreSQL server that runs on one machine, with its data. See [Run databases](databases.md). |
| run | One job the hub had a machine do, such as an update or an install. [Activity](manage-machines.md#activity) lists them, and a machine does one at a time. |
