# Back up agent memory

Agents keep their memory and threads in files under `~`. `devbox backup` copies them every night to an encrypted [restic](https://restic.net) repository. The repository can be a Cloudflare R2 bucket. The folders a project keeps are apart from this: `devboxd` [backs those up](projects.md#back-up-its-data), as root, with settings of its own.

```sh
devbox backup run      # snapshot SQLite files, back up, prune old snapshots
devbox backup verify   # restore the latest SQLite snapshots and open each one
devbox backup restore <target-dir> [--snapshot <id>]   # restore everything into a folder
devbox backup sources  # list the sources that exist on this machine
```

It backs up what agents remember, not your work. Repositories, worktrees, `~/.config` and `~/.ssh` are not in it, so a change you have not pushed is lost with the machine. To add a folder, give it a line in `~/.config/devbox/backup/sources`:

```text
code       ~/Developments
worktrees  $DATA/.t3/worktrees
```

The `excludes` file already leaves `node_modules` and `.cache` out of these. Add `.venv`, `.next` and `dist` if you have them. `~/.ssh` holds private keys. Make new ones on a new machine instead.

## Set it up

1. In the Cloudflare dashboard, open R2 and create a bucket, for example `agent-backup`.
2. Open R2, then **Manage API tokens**, then create an API token. Pick **Object Read & Write** and limit it to that bucket. Prune needs the delete permission, which this one includes.
3. Copy the **Access Key ID** and **Secret Access Key**. The secret is shown once. Your account ID is the first part of the S3 endpoint, `https://<account id>.r2.cloudflarestorage.com`.
4. On the machine, run `devbox backup sources`. It writes `~/.config/devbox/backup/` with `sources`, `excludes` and an `env` file that only you can read. It never overwrites a file that exists.
5. Fill in `env`:

```sh
RESTIC_REPOSITORY=s3:https://<account id>.r2.cloudflarestorage.com/agent-backup/<machine name>
RESTIC_PASSWORD_FILE=/home/<you>/.config/devbox/backup/restic-password
AWS_ACCESS_KEY_ID=<access key id>
AWS_SECRET_ACCESS_KEY=<secret access key>
AWS_DEFAULT_REGION=auto
```

6. Create the password and put a copy in your password manager now:

```sh
(umask 077; openssl rand -base64 32 > ~/.config/devbox/backup/restic-password)
```

7. Run `devbox backup run`, then `devbox backup verify`. The first run creates the repository.
8. Run `devbox up` again. With systemd it installs `devbox-backup.service` and `devbox-backup.timer`, which run `devbox backup run` every day at 03:30 Asia/Bangkok, up to 20 minutes late. The timer catches up after downtime. It lives in the same scope as the T3 unit, so a system unit runs as your user and a user unit uses lingering. Without systemd, run `devbox backup run` from cron.

## Keep the password off the VPS

The repository is useless without the password. If the only copy sits on the machine that dies, every backup is lost. Keep the master copy in a password manager. The copy in `env` is there so the timer can run. Use a token that reaches only this bucket.

## What a run does

- Reads `sources`: one `<name> <path>` per line, `~` allowed. Add an agent by adding a line. A path that does not exist is skipped with a note. A line that is not `<name> <path>` stops the run.
- Adds every Claude home that T3 Code's settings name, such as `~/.claude-work`, unless a source already holds it. It looks them up at each run, so an account you add later is in the next backup. Their `plugins/cache` and `plugins/.trash` stay out. To leave a home out, add its path to `excludes`. When the settings cannot be read, it backs up the rest and then fails, so the hub tells you.
- Finds every SQLite file under a source by its first 16 bytes, not by its extension. Gemini uses `.db` and Codex uses `.sqlite`, and a file with those names may not be a database. It skips files and folders that `excludes` names, and its own `~/.local/state/devbox/backup`, so a source may hold that folder, as `home ~` does.
- Snapshots each one with `sqlite3 .backup` into `~/.local/state/devbox/backup/sqlite/<name>/`, checks it with `pragma quick_check`, and leaves the live file and its `-wal`, `-shm` and `-journal` out of restic. Any `*.sqlite-wal`, `*.sqlite-shm`, `*.db-wal` and `*.db-shm` file in a source is left out too. Copying a live WAL database can capture a torn state.
- Writes `.manifest.json` next to the snapshots. It lists each snapshot's source name, source path and path inside the source, so a restore does not depend on the current `sources` file.
- If `.backup` does not finish in two minutes, because the database is written too often, it uses `VACUUM INTO` instead.
- Runs `restic backup --tag agent-backup --exclude-caches` with those exclusions and your `excludes` file, then `restic forget --prune` to keep 7 daily, 4 weekly and 6 monthly snapshots. `forget` and `restore` only look at snapshots of this machine. The machine name is the host name. Set `RESTIC_HOST` in `env` to change it. While another machine holds the repository, it waits up to 30 minutes, and leaves a prune that finds it locked for longer than 5 to the next run.
- Runs `restic unlock` first, as `devbox backup verify` does. It takes away the lock of a restic that was killed, which would stop every later run, and leaves the lock of one still running.
- Creates the repository only when restic says it does not exist.
- Takes a lock, so two runs never overlap. A lock counts only while its process is a `devbox backup` run. The lock is a folder that names the run's process, and a stale one gives way to the next run. A lock file from an older devbox still counts: one that is empty or unreadable for 10 seconds, then it is stale.

`excludes` is a restic exclude file. restic expands `$HOME` in it. `env` is read by `devbox` and its values are never printed.

## Know that it worked

Each run ends by writing when it ended and whether it worked to `~/.local/state/devbox/backup/last.json`. The file holds nothing else, so no path, repository or restic output leaves the machine. The machine's report carries it to the hub, and its page shows when the last backup that worked ended. The hub says so under **Needs attention**, and to its webhook, when a run fails or none has worked for 48 hours. A run refused because another holds the lock does not count as a failure, and a run killed part way records nothing. Run `devbox backup run` on the machine to see why one fails.

## Restore

On a new machine, install `restic`, fill in `~/.config/devbox/backup/env` with the same repository and password, then run:

```sh
devbox backup restore ~/restore            # latest snapshot of this machine
devbox backup restore ~/restore --snapshot 1a2b3c4d
```

It runs `restic restore` into the folder. Files land at `<folder>/<original path>`, for example `~/restore/home/<you>/.claude`. Then it puts each SQLite snapshot at its live path inside the folder, for example `~/restore/home/<you>/.t3/userdata/statev2.sqlite`. It never writes outside the folder.

It prints the folders to move into place. Stop the agents first. Delete any `-wal` or `-shm` file next to a database you replace, or SQLite may replay old changes into the restored file. Then move the files:

```sh
cp -a ~/restore/home/<you>/.t3/userdata/. ~/.t3/userdata/
```

`restore` reads `.manifest.json` from the snapshot. If the snapshot has none, it maps each staged folder to a path with the `sources` file.

To look around by hand, use restic directly:

```sh
set -a; . ~/.config/devbox/backup/env; set +a
restic snapshots
```
