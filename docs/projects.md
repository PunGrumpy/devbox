# Deploy projects

A project is a repo or an image that runs on one of your machines behind its own domains. You set it up once. After that you, or a coding agent, ask for a deploy, and `devboxd` builds it, checks that it answers, and moves its visitors over. Visitors stay on the old release until the new one passes.

## Get a machine ready

The machine needs [`devboxd`](daemon.md), `git` and Docker. It needs ports 80 and 443 free, and open to visitors. On Ubuntu, or Debian 13 and newer, a [blueprint](provision.md#write-a-blueprint) can bring Docker from the first boot:

```json
"packages": ["docker.io", "docker-buildx"]
```

Debian 12 has no `docker-buildx`, so [install Docker from its own packages](https://docs.docker.com/engine/install/debian/) there.

A machine does only what its own settings allow. Run `enroll` again with the ops this page needs beside those it has:

```sh
sudo devboxd enroll --hub https://hub.example.com --trust=<hub key> --ops project,remove-project,deploy,project-log,project-secret,backup-project
```

| Op | What it lets the hub do |
| --- | --- |
| `project` | Set up a project, or change it, and deploy it |
| `remove-project` | Take a project off the machine |
| `deploy` | Deploy the newest version of a project that is there, or go back to the release before |
| `project-log` | Read what a deploy said, and what the project's container says |
| `project-secret` | Write or remove one of a project's secrets, and never read one |
| `backup-project` | Back up a project's folders [now](#back-up-its-data), and nothing about where to |

> [!IMPORTANT]
> `project` lets a hub run code it chooses on the machine, in a container. The container gets no port and no privilege of the machine's, and no folder but the project's [own](#keep-data). It can still reach the network the machine is on, and so can each command in a Dockerfile while it builds.

### Open the ports on t3os

[t3os](machine.md#a-machine-with-t3os) has a firewall that lets the internet reach only SSH, also for ports Docker publishes. A domain on such a machine waits for its certificate, and nobody outside your network reaches it, until you open ports 80 and 443. In `/etc/t3os/firewall.nft`, add them to `public_tcp`:

```
set public_tcp { type inet_service; flags interval; elements = { 22, 80, 443 } }
```

Then load it with `sudo systemctl reload t3os-firewall`. An update of t3os can bring its own copy of that file, so look again after one.

## Set up a project

On the hub, open **New project** and paste the address of a repo. For a public repo on GitHub, the hub reads its branch, whether it has a Dockerfile, the port in it, and the names in its `.env.example` or `.env.sample`. The page shows what it found, and each part can be changed there. Add a domain and press **Deploy**. For any other repo you check the rest yourself. The page starts with `main`, port 3000 and `/`.

A value you type under **Secrets** goes to the machine right after the project does, [sealed to it](#give-it-secrets), while the first release is still being built. One that starts sooner than that comes up without it, so deploy again. The page offers this over HTTPS, on a machine that allows `project-secret`.

A project is made of these:

| Field | What it is |
| --- | --- |
| `name` | 1 to 32 lowercase letters, digits and `-` |
| `source` | `{"kind": "repo", "url": "https://github.com/example/web", "branch": "main", "follow": false}`, or `{"kind": "image", "image": "ghcr.io/example/web:1"}` |
| `port` | The port the container listens on. It gets the same number in `PORT` |
| `health` | The path that answers 200 to 399 once the project is up, such as `/healthz` |
| `domains` | 1 to 5 domains. Point each at the machine first |
| `https` | `true` for a certificate for each domain, which Caddy gets from Let's Encrypt and renews. `false` serves plain HTTP, for a machine behind another proxy |
| `data` | Up to 5 folders in the container that [outlive a release](#keep-data), such as `/app/data`. `[]` for none |

Send these to the hub as JSON. [Ask for a project's changes](hub.md#ask-for-a-projects-changes) has the requests and an example. The first one deploys the project, and the same request with other values changes it. A change is a release too, so going back brings back the port and the domains it had.

### Use a private repo

Name the repo by ssh, as `git@github.com:example/web.git`. The machine makes an ssh key for this project alone, and the first deploy fails, since the repo does not know the key yet. The project then shows its deploy key. Add it to the repo as a read-only deploy key, and deploy again. With `follow` on, the machine does that by itself within a minute.

The private half of the key stays on the machine, and no request reads it. devboxd takes the git host's own key the first time it connects and refuses another one after that. An image from a private registry does not work yet, and neither do submodules, whose folders stay empty.

### Deploy each push

With `"follow": true`, the machine asks the repo once a minute where the branch is, and deploys a commit it has not deployed. The release says `a push` asked for it. The repo needs no webhook, and the machine opens no port for one.

- A commit that failed is not tried again by itself. Push a fix, or ask for a deploy.
- A rollback stays until the next commit. It brings back the branch it was built from, and leaves `follow` as you last set it.
- Commits pushed while a deploy runs become one release, of the newest.

> [!WARNING]
> With `follow` on, whoever can push to the branch puts code live on your domains. Protect the branch as you would the machine.

### Keep data

A container's files are gone with it, except in the folders `data` names. Each is a docker volume that the project's next release gets too.

The old and the new release both have the folders for a moment during a deploy, from the start of the new container until the old one stops, about a minute at most. SQLite and most file stores take that. A database server that wants its folder to itself does not, so [run that one as a database](databases.md) instead.

A volume stays when you take its folder out of `data`, and when you remove the project, so a project of the same name finds it again. Delete it on the machine once you are sure. The project lists the name of each:

```sh
sudo docker volume ls --filter label=devbox.project=web
sudo docker volume rm <volume>
```

A volume is on that one machine. [Back up its data](#back-up-its-data) to keep it when the machine is gone.

### Give it secrets

Write a value on the hub's page. The browser seals it to a key only that machine holds, for that project and that name, and the machine writes it in the project's env file. The hub passes on what it cannot open, and its storage and its logs hold nothing that can. [Ask for a project's changes](hub.md#ask-for-a-projects-changes) has the request.

> [!IMPORTANT]
> Sealing keeps a value from whoever reads the hub's storage, its logs or its traffic. It does not protect you from a hub someone has taken over. That hub serves the page you type in, can send an old value again, and with `project` can run an image that reads every secret the project has, those you wrote on the machine too.

The file is `/etc/devbox/projects/<project>.env`, one `NAME=value` to a line:

```sh
sudo install -d -m 700 /etc/devbox/projects
sudo install -m 600 /dev/stdin /etc/devbox/projects/web.env
```

Each other line must be empty or a `#` comment. A wrong one fails the deploy, which gives its number and never shows it. The container gets the values when it next starts, so deploy again after a change. The hub and its agents see the names. devboxd gives them no value, but a log shows what the project itself prints, and devboxd hides only what it can tell is a secret. A value from the page is one line, 2500 bytes at most. Removing the project leaves the file there, for the next project of that name, so delete it if none should have it.

## Back up its data

devboxd copies the folders of each project to an encrypted [restic](https://restic.net) repository every night, once you name one on the machine. The hub shows when the last backup ended and whether it worked. It cannot read or change where backups go.

### Set it up

1. Install the tools: `sudo apt-get install restic sqlite3`.
2. Make a bucket and a token that reaches only it, as in [Back up agent memory](backup.md#set-it-up). Every project of the machine, and other machines too, can share a repository.
3. Make a password, and put a copy in your password manager now. Without it no backup opens.

```sh
sudo install -d -m 700 /etc/devbox/backup
sudo sh -c 'umask 077; openssl rand -base64 32 > /etc/devbox/backup/password'
```

4. Write `/etc/devbox/backup/env` with `sudoedit`, then run `sudo chmod 600` on it. devboxd refuses it, and the password, while anyone but root may open them.

```sh
RESTIC_REPOSITORY=s3:https://<account id>.r2.cloudflarestorage.com/<bucket>/projects
RESTIC_PASSWORD_FILE=/etc/devbox/backup/password
AWS_ACCESS_KEY_ID=<access key id>
AWS_SECRET_ACCESS_KEY=<secret access key>
AWS_DEFAULT_REGION=auto
```

5. Back one project up and check it:

```sh
sudo devboxd backup run web
sudo devboxd backup verify web
```

devboxd needs no restart. It takes repositories on `s3:`, `b2:`, `azure:`, `swift:`, `rest:` and a full path on the machine. It refuses `sftp:`, `rclone:` and `gs:`, whose keys are in files of their own. It has to be the installed binary, not one run from a checkout.

### What a backup does

- It runs each night between 03:30 and 04:00 Asia/Bangkok, one project at a time. A machine that was off then makes it up once it is back, and a project that was never backed up gets its first within minutes.
- `POST /api/machines/<name>/backup-project` starts one [at once](hub.md#ask-for-a-projects-changes).
- It snapshots each SQLite file first, live or not, and checks the copy. It copies the other files as they are.
- It keeps 7 daily, 4 weekly and 6 monthly backups of each project, told apart by the tag `project-<name>` and the machine's name. Set `RESTIC_HOST` in `env` to choose that name.
- One that fails is tried again the next night. The hub on Cloudflare sends a [notice](notices.md#what-the-hub-sends) of it, and when none has worked for two days. `sudo journalctl -u devboxd` says why, without the repository or a key.
- One cut short by a restart, an update or a reboot is made again once devboxd is back.
- While another machine holds the repository, it waits up to 30 minutes. Pruning needs the repository to itself, so it can fall to the next night.
- An upload gets 6 hours, so one project cannot hold up the others for longer. What it sent stays, and the next one goes on from there.
- When restic cannot read a file, the backup fails, and what it did read is kept apart under the tag `project-<name>.partial`. A restore takes the last whole one, unless you name a snapshot.

A container chooses what is in its folders, so devboxd never opens them as root on the machine itself. It does so in a sandbox that holds the folders, the system's programs, its public certificates and what restic writes, and nothing else of the machine's. A link is saved as a link, and none can lead to a key or to another project.

### Bring it back

Restore into a new folder. This changes no volume and stops nothing:

```sh
sudo devboxd backup restore web /root/web-restore
sudo devboxd backup restore web /root/web-restore --snapshot 1a2b3c4d
```

It prints which restored folder belongs to which volume. Keep the folder root's alone, since its files have the owners and modes the container gave them.

To put one back in a live volume, visitors have to go without the project for a moment. Stop devboxd first, or it starts the container again:

```sh
sudo systemctl stop devboxd
sudo docker ps --filter label=devbox.project=web --format '{{.Names}}'
sudo docker stop <container>

sudo mv /var/lib/docker/volumes/<volume>/_data /var/lib/docker/volumes/<volume>/_data.before
sudo cp -a /root/web-restore/var/lib/docker/volumes/<volume>/_data /var/lib/docker/volumes/<volume>/_data

sudo docker start <container>
sudo systemctl start devboxd
```

> [!WARNING]
> Move the old folder away, as above, and do not copy over it. A link the container left there would send root's copy anywhere on the machine, and an old `-wal` file would change the restored database.

Once the project is right, delete `_data.before` and the restore folder.

On a new machine, in this order:

1. Write the same `/etc/devbox/backup/env` and password, with `RESTIC_HOST=<the old machine's name>`.
2. Restore into a folder, as above. It needs no project there yet.
3. Set the project up with the same name and `data`, which gives its volumes the same names. Its own secrets are not in the backup, so write them again.
4. Put the folder back in the volume, as above.
5. Run `sudo devboxd backup run <project>`.

The last step is what starts the nightly backups. Until then each one fails and says that the repository has backups this machine did not make, so the empty folders of a new project never take the place of your data.

### What a backup leaves out

- **A consistent copy of any other database.** PostgreSQL, MySQL and the like are copied while they write, and such a copy may not open. devboxd dumps the [databases it runs](databases.md#back-it-up) itself. Have the project dump any other to a file in the folder.
- **Everything outside `data`.** That is the project's settings, its secrets, its deploy key, its images and Caddy's certificates.
- **A folder marked as a cache** with a `CACHEDIR.TAG` file, and any `*.sqlite-wal`, `*.sqlite-shm`, `*.db-wal` or `*.db-shm` file.
- **A project you removed.** Its volumes stay on the machine and its backups in the repository, but no new one is made.

A file that disappears while restic reads the folder makes that backup count as failed.

## What a deploy does

1. **Build.** devboxd notes the commit the branch is at, or the digest of the image, and builds that. The repo needs a `Dockerfile` at its root.
2. **Start.** The new container starts beside the live one.
3. **Check.** devboxd asks for the health path each second, for up to 60 seconds.
4. **Switch.** Caddy sends the domains to the new container.
5. **Settle.** The new release is live. The old container stops, and its image stays for a rollback.

A step that fails ends the deploy. The release is marked failed with the reason, its container's last lines go in the deploy's log, and visitors stay where they were. A container that exits before it passes its check fails the deploy.

A rollback is a release too, with a number of its own, made from the image, port and domains of the one it goes back to. It takes steps 2 to 5, and the history of the other releases stays as it was. The next deploy starts from what the rollback brought back.

If `devboxd` or the machine stops halfway, devboxd goes on from where it was, with a deploy or a removal. Your projects keep serving while devboxd is down. [`bun run verify`](develop.md#check-the-models) checks the rules behind this in every order failures can fall in.

## Know when it is down

About once a minute, devboxd asks the live release for its health path, from beside the container. After two failed checks in a row the project is down, and one good check brings it back. A stopped container and a Docker that does not answer are failed checks too. No check runs while a deploy is on its way or the machine is off, so neither counts against the project. The machine keeps how each of the last 30 days went.

The hub on Cloudflare sends a [notice](notices.md#what-the-hub-sends) when a project stops answering, when it answers again, and when a release fails. A hub on a machine is sent no projects, so it has nothing to say about them.

> [!NOTE]
> The check never leaves the machine, so it says nothing of your domain, its DNS or its certificate.

The hub's page shows each live project by its site's own icon, so your site's log may show whoever has the page open asking for `/favicon.ico`, then `/favicon.svg` if there is none, with no referrer.

## Let an agent deploy

An agent can ship a fix by itself: deploy, read the log, fix the code, push, deploy again. A deploy that fails reaches no visitor.

Give the agent [a token of its own](hub.md#give-an-agent-a-token-of-its-own), which names the projects it may deploy. The hub's [deploy token](hub.md#let-an-agent-deploy) works too, for every project. It can list projects, read their logs, deploy one you set up, and go back to the release before. It cannot set up, change or remove a project, read a secret's value, restart a service or reboot. Each release says who asked for it, and an agent's says `agent` and the name of its token, or `agent over MCP` for the deploy token.

> [!WARNING]
> An agent that reads a log reads text your visitors may have written. Treat what it decides from a log as you would a pull request from a stranger, and keep `HUB_DEPLOY_TOKEN` from agents that work on code you do not trust.

## What it does not do yet

- **Private images, and Compose files.**
- **Run a project on more than one machine.**
- **Share ports 80 and 443** with another web server on the machine. The deploy fails at `switch` and says so.

Docker gives a machine about 30 networks by default, and each project uses one.

## Where it keeps things

| Path | What it holds |
| --- | --- |
| `/etc/devbox/projects/<project>.env` | The project's secrets, and the address of each [database](databases.md#connect-a-project) it is connected to |
| `/var/lib/devbox/projects/<project>.json` | The project and its last 20 releases, `0600` |
| `/var/lib/devbox/projects/<project>/<release>.log` | What each deploy said, `0600` |
| `/var/lib/devbox/keys` | Each private repo's deploy key, and the git hosts' own keys, in a directory only root opens |
| `/var/lib/devbox/seal.json` | The key that opens secrets sealed for this machine, `0600` |
| `/etc/devbox/backup` | The repository, password and keys of [backups](#back-up-its-data), which you write |
| `/var/lib/devbox/backup` | When each project's last backup ended, and restic's cache, in a directory only root opens |
| `/var/lib/devbox/build` | A private repo while it builds, and nothing after |
| `/var/lib/devbox/watch/<project>.json` | What the checks of the project found in the last 30 days, `0600` |
| `/var/lib/devbox/proxy` | Caddy's configuration, a file for each project |

The containers are `devbox-<project>-<release>`, and Caddy's is `devbox-proxy`. Its certificates are in the volume `devbox-proxy-data`, and a project's folders in `devbox-<project>-data-<hash>`. `devboxd uninstall` leaves all of these, and your projects go on serving.
