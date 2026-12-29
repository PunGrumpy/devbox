# Deploy projects

A project is a repo or an image that runs on one of your machines behind its own domains. You set it up once. After that you, or a coding agent, ask for a deploy, and `devboxd` builds it, checks that it answers, and moves its visitors over. Visitors stay on the old release until the new one passes.

## Get a machine ready

You need a [hub on Cloudflare](cloudflare.md) and a server with these:

- **[`devboxd`](daemon.md#install-the-daemon-as-root)**, joined with the command the hub's **New machine** page makes. That command already allows the [ops](daemon.md#root-ops-a-hub-can-ask-for) a project needs.
- **Docker and `git`.** On Ubuntu, or Debian 13 and newer, run `sudo apt-get install -y docker.io docker-buildx git`. Debian 12 has no `docker-buildx`, so [install Docker from its own packages](https://docs.docker.com/engine/install/debian/) there.
- **Ports 80 and 443** free, and open to visitors. Point each domain at the server first.

> [!IMPORTANT]
> A hub that may set up projects can run code it chooses on the machine, in a container. The container gets no port and no privilege of the machine's, and no folder but the project's [own](#keep-data). It can still reach the network the machine is on, and so can each command in a Dockerfile while it builds.

### Open the ports on t3os

[t3os](machine.md#a-machine-with-t3os) has a firewall that lets the internet reach only SSH, also for ports Docker publishes. In `/etc/t3os/firewall.nft`, add 80 and 443 to `public_tcp`:

```
set public_tcp { type inet_service; flags interval; elements = { 22, 80, 443 } }
```

Then load it with `sudo systemctl reload t3os-firewall`. An update of t3os can bring its own copy of that file, so look again after one.

## Set up a project

1. On the hub, open **New project** and paste the address of a repo. It needs a `Dockerfile` at its root.
2. Check what the page found. For a public repo on GitHub it reads the branch, the port, and the names in `.env.example` or `.env.sample`. For any other it starts with `main`, port 3000 and `/`.
3. Fill in the values under **Secrets**, and add a domain.
4. Press **Deploy**.

The secrets reach the machine while the first release builds. A project that is up before they arrive runs without them, so deploy it again.

These are a project's settings, on the page and in the [API](hub.md#ask-for-a-projects-changes):

| Field | What it is |
| --- | --- |
| `name` | 1 to 32 lowercase letters, digits and `-` |
| `source` | A repo with its branch, or an image such as `ghcr.io/example/web:1` |
| `port` | The port the container listens on. It gets the same number in `PORT` |
| `health` | The path that answers 200 to 399 once the project is up, such as `/healthz` |
| `domains` | 1 to 5 domains |
| `https` | `true` for certificates from Let's Encrypt, which Caddy gets and renews. `false` serves plain HTTP, for a machine behind another proxy |
| `data` | Up to 5 folders in the container that [outlive a release](#keep-data), such as `/app/data` |

A change to any of them is a release too, so going back brings back the port and the domains it had.

### Use a private repo

1. Name the repo by ssh, as `git@github.com:example/web.git`, and deploy. The first deploy fails, since the repo does not know the machine yet.
2. Copy the deploy key the project now shows, and add it to the repo as a read-only deploy key.
3. Deploy again. A project that [deploys each push](#deploy-each-push) does that by itself within a few minutes.

The key is for this project alone, and its private half never leaves the machine. Images from a private registry do not work, and submodules stay empty.

### Deploy each push

Under **More settings**, set **Deploys** to **On each push**. In the API that is `follow`. The machine then asks the repo every 20 seconds where the branch is, and deploys a commit it has not deployed. A machine with more than 16 such projects asks less often, down to once a minute. The repo needs no webhook.

- A repo the machine cannot read is asked less and less often, down to every four minutes. Ask for a deploy to have it read at once.
- A commit that failed is not tried again by itself. Push a fix, or ask for a deploy.
- A rollback stays until the next commit.
- Commits pushed while a deploy runs become one release, of the newest.

> [!WARNING]
> Whoever can push to the branch puts code live on your domains. Protect the branch as you would the machine.

### Keep data

A container's files are gone with it, except in the folders `data` names. Each is a Docker volume on that one machine, which the project's next release gets too. [Back it up](#back-up-its-data) to keep it when the machine is gone.

During a deploy the old and the new release both have the folders, for about a minute at most. SQLite and most file stores take that. A database server does not, so [run that one as a database](databases.md) instead.

A volume stays when you take its folder out of `data`, and when you remove the project, so a project of the same name finds it again. Delete it on the machine once you are sure:

```sh
sudo docker volume ls --filter label=devbox.project=web
sudo docker volume rm <volume>
```

### Give it secrets

Write a value on the project's page, then deploy again, since a container gets its secrets when it starts. A value is one line of 2500 bytes at most, and the page never shows it again. The page takes secrets only over HTTPS.

The browser seals the value to a key only that machine holds, so the hub passes on what it cannot open. The hub and its agents see the names. They also read the project's log, where devboxd hides only what it can tell is a secret, so do not print one.

> [!IMPORTANT]
> Sealing does not protect you from a hub someone has taken over. That hub serves the page you type in, and can run an image that reads every secret the project has. It can also point the [backups of what agents remember](backup.md#on-the-hubs-page) at storage of its own.

On the machine, the values are in `/etc/devbox/projects/<project>.env`, one `NAME=value` to a line, with empty lines and `#` comments between. To write the file yourself:

```sh
sudo install -d -m 700 /etc/devbox/projects
sudo install -m 600 /dev/stdin /etc/devbox/projects/web.env
```

Docker reads the file, not a shell, so a line has no `export` before its name. A name is letters, digits and `_`, with no digit first and no space before the `=`. All after the `=` is the value, quotes and spaces too, up to the end of the line. The file is UTF-8 text. A name set twice shows once on the page, so set it once.

One wrong line fails every deploy. The project's page and the failed deploy give its number and what is wrong with it, and never show it. The page may then leave out some names, since what follows a wrong line can be the rest of a pasted key. Correct the file on the machine, then deploy again.

Removing the project leaves the file for the next project of that name, so delete it if none should have it.

## Back up its data

devboxd copies the folders of each project to an encrypted [restic](https://restic.net) repository every night, once you name one on the machine. It does the same for [databases](databases.md#back-it-up).

### Set it up

1. Install the tools: `sudo apt-get install restic sqlite3`.
2. Make a bucket and a token that reaches only it, as in [Back up agent memory](backup.md#set-it-up). All your machines can share a repository.
3. Make a password, and put a copy in your password manager now. Without it no backup opens.

   ```sh
   sudo install -d -m 700 /etc/devbox/backup
   sudo sh -c 'umask 077; openssl rand -base64 32 > /etc/devbox/backup/password'
   ```

4. Write `/etc/devbox/backup/env` with `sudoedit`, then run `sudo chmod 600` on it. devboxd refuses both files while anyone but root may open them.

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

The repository can be on `s3:`, `b2:`, `azure:`, `swift:` or `rest:`, or a full path on the machine. devboxd refuses `sftp:`, `rclone:` and `gs:`, whose keys are in files of their own.

### What a backup does

- It runs each night between 03:30 and 04:00 Asia/Bangkok. One that was missed is made once the machine is back. **Back up now** on the hub starts one at once.
- It keeps 7 daily, 4 weekly and 6 monthly backups of each project, told apart by the machine's name. Set `RESTIC_HOST` in `env` to choose that name.
- It snapshots each SQLite file, live or not, and checks the copy. It copies other files as they are.
- When one fails, the hub sends a [notice](notices.md#what-the-hub-sends), and the machine tries again the next night. `sudo journalctl -u devboxd` says why.
- When restic cannot read a file, or a file disappears meanwhile, the backup counts as failed. A restore then takes the last whole one, unless you name a snapshot.
- An upload gets 6 hours. The next one goes on from there.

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
3. Set the project up with the same name and `data`, which gives its volumes the same names. Write its secrets again.
4. Put the folder back in the volume, as above.
5. Run `sudo devboxd backup run <project>`.

Step 5 starts the nightly backups. Until then each one fails and says that the repository has backups this machine did not make, so the empty folders of a new project never take the place of your data.

### What a backup leaves out

- **Everything outside `data`.** That is the project's settings, its secrets, its deploy key, its images and Caddy's certificates.
- **A consistent copy of any other database.** PostgreSQL, MySQL and the like are copied while they write, and such a copy may not open. Use a [database](databases.md) of devboxd's, or have the project dump its own to a file in the folder.
- **A folder marked as a cache** with a `CACHEDIR.TAG` file, and any `*.sqlite-wal`, `*.sqlite-shm`, `*.db-wal` or `*.db-shm` file.
- **A project you removed.** Its volumes and its old backups stay, but no new one is made.

## What a deploy does

1. **Build.** devboxd notes the commit the branch is at, or the digest of the image, and builds that.
2. **Start.** The new container starts beside the live one.
3. **Check.** devboxd asks for the health path each second, for up to 60 seconds.
4. **Switch.** Caddy sends the domains to the new container.
5. **Settle.** The new release is live. The old container stops, and its image stays for a rollback.

A step that fails ends the deploy, and visitors stay where they were. The release says why, and its log ends with the container's last lines.

A rollback is a release too, made from the image, port and domains of the one it goes back to. It takes steps 2 to 5. The next deploy starts from what the rollback brought back.

If `devboxd` or the machine stops halfway, devboxd goes on from where it was. Your projects keep serving while devboxd is down.

## Know when it is down

About once a minute, devboxd asks the live release for its health path. After two failed checks in a row the project is down, and one good check brings it back. The hub shows how each of the last 30 days went, and sends a [notice](notices.md#what-the-hub-sends) when a project stops answering, when it answers again, and when a release fails.

> [!NOTE]
> The check never leaves the machine, so it says nothing of your domain, its DNS or its certificate.

The hub page loads each project's own icon from its domain, so your site's log can show the address of whoever has the page open.

## Let an agent deploy

An agent can ship a fix by itself: deploy, read the log, fix the code, push, deploy again. A deploy that fails reaches no visitor.

Give the agent [a token of its own](hub.md#give-an-agent-a-token-of-its-own), which names the projects it may deploy. It can read every project's log, and deploy or roll back only those. It cannot set up, change or remove a project, or read a secret's value.

> [!WARNING]
> An agent that reads a log reads text your visitors may have written. Treat what it decides from a log as you would a pull request from a stranger.

## What it does not do

- **Private images, and Compose files.**
- **Run a project on more than one machine.**
- **Share ports 80 and 443** with another web server on the machine. The deploy fails at `switch` and says so.

Docker gives a machine about 30 networks by default, and each project uses one.

## Where it keeps things

| Path | What it holds |
| --- | --- |
| `/etc/devbox/projects/<project>.env` | The project's secrets, and the address of each [database](databases.md#connect-a-project) it is connected to |
| `/etc/devbox/backup` | The repository, password and keys of [backups](#back-up-its-data), which you write |
| `/var/lib/devbox/projects/<project>.json` | The project and its last 20 releases |
| `/var/lib/devbox/projects/<project>/<release>.log` | What each deploy said |
| `/var/lib/devbox/keys` | Each private repo's deploy key, and the git hosts' own keys, in a directory only root opens |
| `/var/lib/devbox/seal.json` | The key that opens secrets sealed for this machine, `0600` |
| `/var/lib/devbox/backup` | When each project's last backup ended, and restic's cache |
| `/var/lib/devbox/pulled` | There only while an image is pulled, or until a name it was pulled as is off the machine: those names |
| `/var/lib/devbox/build` | A private repo while it builds, and nothing after |
| `/var/lib/devbox/watch/<project>.json` | What the checks found in the last 30 days |
| `/var/lib/devbox/proxy` | Caddy's configuration, a file for each project |

The containers are `devbox-<project>-<release>`, and Caddy's is `devbox-proxy`. Its certificates are in the volume `devbox-proxy-data`, and a project's folders in `devbox-<project>-data-<hash>`. `devboxd uninstall` leaves all of these, and your projects go on serving.
