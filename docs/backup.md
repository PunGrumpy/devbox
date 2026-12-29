# Back up agent memory

Agents keep their memory and threads in files under `~`. devbox copies them every night to an encrypted [restic](https://restic.net) repository you own, such as a Cloudflare R2 bucket. You turn that on for every machine at once on the hub's page, or on one machine by hand. The folders of a [project](projects.md#back-up-its-data) and [databases](databases.md#back-it-up) have a backup of their own.

> [!WARNING]
> It backs up what agents remember, not your work. Repositories, worktrees, `~/.config` and `~/.ssh` are not in it, so a change you have not pushed is lost with the machine.

## Set it up

You need a bucket that holds nothing else, and keys that reach only that bucket. For Cloudflare R2:

1. In the Cloudflare dashboard, open R2 and create a bucket, for example `agent-backup`.
2. Under **Manage API tokens**, create a token with **Object Read & Write**, limited to that bucket. Copy the **Access Key ID** and **Secret Access Key**, which is shown once. Your account ID is the first part of the S3 endpoint.

Any other storage that speaks S3 over https works too.

### On the hub's page

Only an [owner](hub.md#let-other-people-in) can do this, and the page has to be open over https.

1. Open **Backups** and choose **Set up backups**.
2. Say where the backups go: the bucket and its keys.
3. Pick the machines. Those with no backup yet are picked already. Each one gets a folder of its own in the bucket, by its name.
4. Copy the password to your password manager. Without it no backup opens, and the page does not show it again. If the bucket holds backups already, choose **I have one already** and give the password they were made with.
5. Choose **Turn on**.

Each machine then tries the storage before it keeps anything. It installs `restic` and `sqlite3` with apt when they are missing, puts the nightly timer in place and makes its first backup. Its row on the page shows how far it is. When something is wrong, the row says what and what to do next, and the machine keeps the settings it had. You can leave the page meanwhile.

The keys and the password are sealed in your browser to each machine, as a [project's secrets](projects.md#give-it-secrets) are, so the hub passes on what it cannot open. They are in no address, and in nothing the hub or the browser keeps. The machine holds them in `~/.config/devbox/backup/`, which only your user can read.

> [!IMPORTANT]
> Sealing does not protect you from a hub someone has taken over. That hub serves the page you type in, and can point a machine's backups at storage of its own. After you take a hub back, look at `RESTIC_REPOSITORY` in `~/.config/devbox/backup/env` on each machine.

The page can do this for a Linux machine with systemd that [trusts the hub](manage-machines.md#how-a-machine-knows-the-hub). A machine that is connected through devboxd needs [`workspace` in its `--ops`](daemon.md#root-ops-a-hub-can-ask-for) too. Set up any other by hand, [a Mac](machine.md#what-a-mac-does-not-have) too.

### By hand

A machine set up this way shows on the page like any other, and the page can do the same with it.

1. On the machine, run `devbox backup sources`. It writes `sources`, `excludes` and `env` in `~/.config/devbox/backup/`, and never overwrites a file that exists.
2. Fill in `env`:

   ```sh
   RESTIC_REPOSITORY=s3:https://<account id>.r2.cloudflarestorage.com/agent-backup/<machine name>
   RESTIC_PASSWORD_FILE=/home/<you>/.config/devbox/backup/restic-password
   AWS_ACCESS_KEY_ID=<access key id>
   AWS_SECRET_ACCESS_KEY=<secret access key>
   AWS_DEFAULT_REGION=auto
   ```

3. Create the password:

   ```sh
   (umask 077; openssl rand -base64 32 > ~/.config/devbox/backup/restic-password)
   ```

4. Put a copy of the password in your password manager now. Without it no backup opens, and the copy here is lost with the machine.
5. Run `devbox up`. It installs `restic` and `sqlite3` with apt when they are missing, and a timer that backs up every day at 03:30 Asia/Bangkok, up to 20 minutes late. The timer catches up after downtime. Without systemd, run `devbox backup run` from cron.
6. Run `devbox backup run`, then `devbox backup verify`. The first run creates the repository.

```sh
devbox backup run      # snapshot SQLite files, back up, prune old snapshots
devbox backup verify   # restore the latest SQLite snapshots and open each one
devbox backup restore <target-dir> [--snapshot <id>]   # restore everything into a folder
devbox backup sources  # list the sources that exist on this machine
```

## Change it or turn it off

On **Backups**, the menu at the end of a machine's row has what else the page can do with it.

- **Back up now** starts one at once. A member may do this too.
- **Change where they go** opens the setup for that machine. The machine tries the new storage first, and goes on as before when it does not open. The older backups stay where they are, and the settings and the password that open them stay beside the new ones in `~/.config/devbox/backup/`.
- **Turn off** stops the nightly backups. Every backup, the password and the settings stay, and **Turn on** starts them again with those.

## Choose what it backs up

`sources` has one `<name> <path>` per line. A path that does not exist is skipped, and the run still counts as one that worked, so check yours with `devbox backup sources`. To add a folder, give it a line:

```text
code       ~/Developments
worktrees  $DATA/.t3/worktrees
```

`excludes` is a restic exclude file. It leaves `node_modules` and `.cache` out. Add `.venv`, `.next` and `dist` if you have them. Do not add `~/.ssh`, which holds private keys. Make new ones on a new machine instead.

A run also takes every Claude home that T3 Code's settings name. To leave one out, add its path to `excludes`.

## What a run does

- It snapshots every SQLite file, live or not, and checks the copy. It copies the other files as they are.
- It keeps 7 daily, 4 weekly and 6 monthly snapshots of this machine, told apart by its host name. Set `RESTIC_HOST` in `env` to choose that name.
- While another machine holds the repository, it waits up to 30 minutes.
- Two runs on one machine never overlap.

## Know that it worked

**Backups** on the hub shows when each machine's last backup ended, how big it is, and why the last one failed. When a run fails, or none has worked for 48 hours, the hub says so under **Needs a look** and sends a [notice](notices.md#what-the-hub-sends). When the page does not say enough, run `devbox backup run` on the machine.

The machine tells the hub this much, and nothing else about its backups:

- when the last run and the last one that worked ended
- the time, size and id of the newest 7
- whether they go to R2, to other S3 storage or elsewhere, and whether the nightly timer is on
- the names in `sources` that it takes
- why the last run failed, with every path, address and key it can tell taken out

It never sends the bucket's name, a key or the password.

## Restore

To bring something back on the machine it came from:

1. On **Backups**, open the menu at the end of the machine's row and choose **Restore**. Only an owner can.
2. Pick one of the newest 7 and choose **Restore** again. The machine puts it in a new folder in its home folder, and the page says which. Nothing that is there now changes.
3. Stop the agents and T3 Code, then do steps 4 and 5 [below](#on-a-new-machine) with that folder in place of `~/restore`.

### On a new machine

A lost machine's backups open with the bucket's keys and the password, from any machine:

1. Install `restic`, and fill in `~/.config/devbox/backup/env` with the same repository and password. Add `RESTIC_HOST=<the old machine's name>` if the new one has another name.
2. Restore into a folder. Nothing outside it is written:

   ```sh
   devbox backup restore ~/restore
   devbox backup restore ~/restore --snapshot 1a2b3c4d
   ```

3. Stop the agents and T3 Code.
4. Delete any `-wal` or `-shm` file next to a database you replace, or SQLite may replay old changes into the restored file.
5. Move the folders the command printed into place, such as:

   ```sh
   cp -a ~/restore/home/<you>/.t3/userdata/. ~/.t3/userdata/
   ```

To look around by hand, use restic directly:

```sh
set -a; . ~/.config/devbox/backup/env; set +a
restic snapshots
```

A backup of a project or a database begins under a tag that ends in `.partial`, such as `project-web.partial`, and gets its own tag, `project-web`, once restic has read every file. A snapshot that still ends in `.partial` was cut off before that or missed a file. No restore of devbox's takes one, and you can still open it with restic. After each good backup, only the newest 3 of the last 30 days stay.
