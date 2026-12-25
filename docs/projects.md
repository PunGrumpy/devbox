# Deploy projects

A project is a repo or an image that runs on one of your machines behind its own domains. You set it up once. After that you, or a coding agent, ask for a deploy, and `devboxd` builds it, checks that it answers, and moves its visitors over. Visitors stay on the old release until the new one passes.

## Get a machine ready

The machine needs [`devboxd`](daemon.md), `git` and Docker. It needs ports 80 and 443 free, and open to visitors. On Ubuntu or Debian, a [blueprint](provision.md#write-a-blueprint) can bring Docker from the first boot:

```json
"packages": ["docker.io", "docker-buildx"]
```

A machine does only what its own settings allow. Run `enroll` again with the ops this page needs beside those it has:

```sh
sudo devboxd enroll --hub https://hub.example.com --trust=<hub key> --ops project,remove-project,deploy,project-log
```

| Op | What it lets the hub do |
| --- | --- |
| `project` | Set up a project, or change it, and deploy it |
| `remove-project` | Take a project off the machine |
| `deploy` | Deploy the newest version of a project that is there, or go back to the release before |
| `project-log` | Read what a deploy said, and what the project's container says |

> [!IMPORTANT]
> `project` lets a hub run code it chooses on the machine, in a container. The container gets no directory, no port and no privilege of the machine's. It can still reach the network the machine is on, and so can each command in a Dockerfile while it builds.

## Set up a project

| Field | What it is |
| --- | --- |
| `name` | 1 to 32 lowercase letters, digits and `-` |
| `source` | `{"kind": "repo", "url": "https://github.com/example/web", "branch": "main"}`, or `{"kind": "image", "image": "ghcr.io/example/web:1"}` |
| `port` | The port the container listens on. It gets the same number in `PORT` |
| `health` | The path that answers 200 to 399 once the project is up, such as `/healthz` |
| `domains` | 1 to 5 domains. Point each at the machine first |
| `https` | `true` for a certificate for each domain, which Caddy gets from Let's Encrypt and renews. `false` serves plain HTTP, for a machine behind another proxy |

Send these to the hub as JSON. [Ask for a project's changes](hub.md#ask-for-a-projects-changes) has the requests and an example. The first one deploys the project, and the same request with other values changes it. A change is a release too, so going back brings back the port and the domains it had.

### Give it secrets

Write them on the machine, in `/etc/devbox/projects/<project>.env`, one `NAME=value` to a line:

```sh
sudo install -d -m 700 /etc/devbox/projects
sudo install -m 600 /dev/stdin /etc/devbox/projects/web.env
```

Each other line must be empty or a `#` comment. A wrong one fails the deploy, which gives its number and never shows it. The container gets the values when it next starts, so deploy again after a change. The hub and its agents see the names, never the values. No request can write the file, and removing the project leaves it there.

## What a deploy does

1. **Build.** devboxd notes the commit the branch is at, or the digest of the image, and builds that. The repo needs a `Dockerfile` at its root.
2. **Start.** The new container starts beside the live one.
3. **Check.** devboxd asks for the health path each second, for up to 60 seconds.
4. **Switch.** Caddy sends the domains to the new container.
5. **Settle.** The new release is live. The old container stops, and its image stays for a rollback.

A step that fails ends the deploy. The release is marked failed with the reason, its container's last lines go in the deploy's log, and visitors stay where they were. A container that exits before it passes its check fails the deploy.

A rollback is a release too, with a number of its own, made from the image, port and domains of the one it goes back to. It takes steps 2 to 5, and the history of the other releases stays as it was. The next deploy starts from what the rollback brought back.

If `devboxd` or the machine stops halfway, devboxd goes on from where it was, with a deploy or a removal. Your projects keep serving while devboxd is down. [`bun run verify`](develop.md#check-the-models) checks the rules behind this in every order failures can fall in.

## Let an agent deploy

An agent can ship a fix by itself: deploy, read the log, fix the code, push, deploy again. A deploy that fails reaches no visitor.

Give the agent the hub's deploy token, which [Let an agent deploy](hub.md#let-an-agent-deploy) says how to make. It can list projects, read their logs, deploy one you set up, and go back to the release before. It cannot set up, change or remove a project, read a secret's value, restart a service or reboot. Each release says who asked for it, and an agent's says `agent over MCP`.

> [!WARNING]
> An agent that reads a log reads text your visitors may have written. Treat what it decides from a log as you would a pull request from a stranger, and keep `HUB_DEPLOY_TOKEN` from agents that work on code you do not trust.

## What it does not do yet

- **Keep data.** A container's files are gone with it. Use a database somewhere else.
- **Private repos and images, and Compose files.**
- **Run a project on more than one machine.**
- **Share ports 80 and 443** with another web server on the machine. The deploy fails at `switch` and says so.

Docker gives a machine about 30 networks by default, and each project uses one.

## Where it keeps things

| Path | What it holds |
| --- | --- |
| `/etc/devbox/projects/<project>.env` | The project's secrets, which only you write |
| `/var/lib/devbox/projects/<project>.json` | The project and its last 20 releases, `0600` |
| `/var/lib/devbox/projects/<project>/<release>.log` | What each deploy said, `0600` |
| `/var/lib/devbox/proxy` | Caddy's configuration, a file for each project |

The containers are `devbox-<project>-<release>`, and Caddy's is `devbox-proxy`. Its certificates are in the volume `devbox-proxy-data`. `devboxd uninstall` leaves all of these, and your projects go on serving.
