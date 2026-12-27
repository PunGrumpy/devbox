# Back up agent memory

Agents keep their memory and threads in files under `~`. `devbox backup` copies them every night to an encrypted [restic](https://restic.net) repository you own, such as a Cloudflare R2 bucket. The folders of a [project](projects.md#back-up-its-data) and [databases](databases.md#back-it-up) have a backup of their own.

```sh
devbox backup run      # snapshot SQLite files, back up, prune old snapshots
devbox backup verify   # restore the latest SQLite snapshots and open each one
devbox backup restore <target-dir> [--snapshot <id>]   # restore everything into a folder
devbox backup sources  # list the sources that exist on this machine
```

> [!WARNING]
> It backs up what agents remember, not your work. Repositories, worktrees, `~/.config` and `~/.ssh` are not in it, so a change you have not pushed is lost with the machine.

## Set it up

1. In the Cloudflare dashboard, open R2 and create a bucket, for example `agent-backup`.
2. Under **Manage API tokens**, create a token with **Object Read & Write**, limited to that bucket. Copy the **Access Key ID** and **Secret Access Key**, which is shown once. Your account ID is the first part of the S3 endpoint.
3. On the machine, run `devbox backup sources`. It writes `sources`, `excludes` and `env` in `~/.config/devbox/backup/`, and never overwrites a file that exists.
4. Fill in `env`:

   ```sh
   RESTIC_REPOSITORY=s3:https://<account id>.r2.cloudflarestorage.com/agent-backup/<machine name>
   RESTIC_PASSWORD_FILE=/home/<you>/.config/devbox/backup/restic-password
   AWS_ACCESS_KEY_ID=<access key id>
   AWS_SECRET_ACCESS_KEY=<secret access key>
   AWS_DEFAULT_REGION=auto
   ```

5. Create the password:

   ```sh
   (umask 077; openssl rand -base64 32 > ~/.config/devbox/backup/restic-password)
   ```

6. Put a copy of the password in your password manager now. Without it no backup opens, and the copy here is lost with the machine.
7. Run `devbox up` with your flags. It installs `restic` and `sqlite3` with apt when they are missing, and a timer that backs up every day at 03:30 Asia/Bangkok, up to 20 minutes late. The timer catches up after downtime. Without systemd, run `devbox backup run` from cron.
8. Run `devbox backup run`, then `devbox backup verify`. The first run creates the repository.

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

The machine's page on the hub shows when the last backup that worked ended. When a run fails, or none has worked for 48 hours, the hub says so under **Needs a look** and sends a [notice](notices.md#what-the-hub-sends). Run `devbox backup run` on the machine to see why one fails. Only when the last run ended and whether it worked leaves the machine, with no path, repository or restic output.

## Restore

On a new machine:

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
