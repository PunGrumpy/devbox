# Run databases

A machine can run PostgreSQL for you. devboxd makes the server, keeps it running, brings it to the newest release of its version, connects your projects to it, and dumps it each night.

> The hub has a page for each, under Databases: make one there, connect a project to it, and restore a dump, also of one whose machine is gone. What follows is the same over the API. A project can also use a database that runs somewhere else: write its address as [a secret](projects.md#give-it-secrets).

## Before you start

The machine needs [devboxd](daemon.md) and Docker, and root there has to allow three ops:

```sh
sudo devboxd enroll --hub https://hub.example.com --trust=<hub key> --ops database,backup-database,remove-database
```

`--ops` replaces the list from before, so name the others you allow too.

> [!WARNING]
> Not every devboxd backs databases up, and the ones released so far do not. When `enroll` says that `backup-database` is not an op devboxd does, leave it out of `--ops`. The rest of this page works there, but nothing dumps your databases, so make your own dumps.

| Op | What it lets the hub do |
| --- | --- |
| `database` | Make a database, update one, and connect a project or disconnect it |
| `backup-database` | [Dump](#back-it-up) one now, and [restore](#bring-it-back) a dump into a new database |
| `remove-database` | Take one off the machine, and leave its volume |

A hub names an engine and a version, and never an image. devboxd holds the list: `postgresql` at `18` or `19`.

## Make one

`POST /api/machines/<name>/database` with `{"act": "make", "database": "main", "engine": "postgresql", "version": "18"}`, as someone signed in to the hub. It answers at once, and `host.databases` in `GET /api/machines` says how it goes: `last.outcome` is `settling`, then `settled` or `failed`, with the step it failed at and why.

A first start that fails leaves nothing of use, so the next try begins with an empty volume. Try again with an update.

## Connect a project

`{"act": "connect", "database": "main", "project": "web"}` gives the project a login of its own and a database that login owns, both named `project_web`. devboxd makes the password and writes the address to the project's env file as `DATABASE_URL`. The project gets it at its next deploy.

- **Another name.** Add `"env": "MAIN_URL"`.
- **A name the project already sets** is refused, and nothing changes. Add `"replace": true` to write over it. devboxd keeps no copy of the old value.
- **Several projects** can use one database server. None can open the data of another, and each may have 40 sessions open at once.
- **Several databases** can serve one project, each under a name of its own. A name that holds the address of one is refused for another, also with `replace`.

`host.databases` lists a database's `projects`. One with `connected: false` was cut off halfway, or is on its way. Ask for the same again to finish it.

## Disconnect it

`{"act": "disconnect", "database": "main", "project": "web"}` works at once: devboxd takes the database off the project's network, ends its open sessions and shuts its login. It then takes the address out of the env file, unless someone wrote another value there. **What the project stored stays**, and it finds it again when you connect it again, with a new password.

When the database does not run, or keeps exiting, devboxd takes its container down and starts a new one, which is on the networks of the other projects only.

A project or a database that is connected is not removed. Disconnect them first.

## Update it

`{"act": "update", "database": "main"}` brings it to the newest release of the same major version. devboxd pulls the new image first, then stops the old server and starts the new one, so the database is away for some seconds. When it runs the newest already, nothing stops.

When the new one does not start, or takes no connections for two minutes, devboxd starts the image from before again on the same data and says why.

A database never moves from 18 to 19, since PostgreSQL cannot open the files of another major version. [Restore a dump](#bring-it-back) into a new database of version 19 instead, then connect your projects to that one.

## Back it up

devboxd dumps every database each night to the encrypted [restic](https://restic.net) repository in `/etc/devbox/backup/env`, the one your projects' folders go to. [Set it up](projects.md#set-it-up) once, and there is nothing to turn on for a database.

- Each project is dumped on its own with `pg_dump`. A dump holds what was there when it began, and nobody has to stop reading or writing.
- When one project cannot be dumped, the others still are, and it keeps the dumps it has. The backup then counts as failed, and `journalctl -u devboxd` names each project it happened to and says why.
- It runs between 03:30 and 04:00 Asia/Bangkok, after an update that is on its way. A database that was never dumped gets its first one within minutes.
- devboxd keeps every dump of the last two days, then 7 daily, 4 weekly and 6 monthly ones of each project, under the tag `database-<name>`.
- `{"act": "dump", "database": "main"}` to `POST /api/machines/<name>/backup-database` makes one now. While it reads the database, an update and a removal are refused.
- `host.databases` has a `backup` for each: whether one runs, how the last one ended, and the `dumps` you can restore. It is `null` where nobody set backups up.
- A dump waits on the machine's disk while it is sent. devboxd starts none when the disk has less room than what the project keeps takes.
- A database no project was ever connected to has nothing to dump.

> [!WARNING]
> A dump each night can lose up to a day of changes. When you need less than that, run PostgreSQL somewhere that archives its log.

## Bring it back

`{"act": "restore", "database": "main-2", "from": "main", "engine": "postgresql", "version": "18"}` to `POST /api/machines/<name>/backup-database` makes a **new** database from the newest dump of `main`. Add `"dump": "1a2b3c4d"` to go back to an older one of `dumps`. Each project comes back as it was in its newest dump by then, which is an older one where its own could not be made. Nothing that runs is changed.

`last` says how it goes, as for one you make. When it is `settled`, look at the data, then connect your project to the new one. The project finds what it had, and gets a new password. `from` keeps saying which dump the new one was made from, and the projects it left out. When a restore fails, an update tries it again with the same dump.

- **The new name** has to be one that is not used, and has no volume left from a removed database.
- **The version** is the dump's or a newer one.
- **A project's own login reads its dump**, and not PostgreSQL's owner, since a dump holds functions the project wrote.
- **A dump that cannot be read fails the whole restore**, and `why` names each project it happened to. To get the others, [remove](#remove-it) the new database and restore again with `"without": ["web"]`. Then [bring that one back by hand](#by-hand), and [say so](#by-hand) with `--accept web`. Until you do, its dumps are left as they are, and each night's backup counts as failed though the others are dumped. It happens to a project with an extension that only a superuser may create, or with a `CHECK` or an index whose function names a table without its schema, since `pg_restore` reads a dump with an empty `search_path`.

On a new machine:

1. Write the same `/etc/devbox/backup/env` and password, with `RESTIC_HOST=<the old machine's name>`.
2. Restore `main` from `main`, before you make any other database of that name.
3. Set your projects up, and connect them.

Its nightly dumps then go on from there. If you make an empty `main` first, devboxd dumps no project there that the repository already has dumps of, and says that this machine did not make them. So an empty one never takes the place of your data. The same holds on the old machine, once you delete the volume of a removed `main` and make it again.

When a project does have what it should, or you want to go on without its old data, run `sudo devboxd backup database run main --accept web` once. It counts for the projects you name and no other.

### By hand

Root on the machine can dump one, say that a project has what it should, or leave a dump in a folder. None of it needs the hub:

```sh
sudo devboxd backup database run main
sudo devboxd backup database run main --accept web
sudo devboxd backup database fetch main /root/main-dump
```

The folder is a new or empty one, and gets a file for each project, in the custom format of `pg_dump`. `pg_restore --no-owner --dbname=<address>` reads one into any PostgreSQL. Without `--exit-on-error` it goes on past what it cannot read, and says what that was.

> [!WARNING]
> Read a dump as the project's own login, and never as a superuser such as `postgres`. It holds functions the project wrote, and they run with the rights of who reads them. Where a dump needs an extension only a superuser may create, create that one first.

### What a dump leaves out

- **The passwords.** A project gets a new one when you connect it.
- **Settings a project put on its login or its whole database**, with `ALTER ROLE ... SET` or `ALTER DATABASE ... SET`, and the rights it gave on its tables.
- **Databases you made yourself** on that server. devboxd dumps the ones it made for projects.

## Remove it

`DELETE /api/machines/<name>/database?database=main` takes the server, its image and its password off the machine. No new dump is made, and the ones in the repository stay. **The volume stays**, and a new database of the same name and version opens it again. Delete it on the machine once you are sure:

```sh
sudo docker volume rm devbox--db-main
```

A database that never worked leaves no volume.

## Who can reach it

- **Only the projects connected to it.** It has no port on the machine. Every database starts on one network, `devbox--databases`, which has no way out and lets none of them reach another. A connected one also joins the network of each of its projects, and from there it can reach the internet, as the project can.
- **A project's login** owns its own database, is no superuser, and opens no other.
- **The hub never sees a password.** The owner's stays where only root reads it. A project's is in its env file, as its secrets are, and in the containers that got it. PostgreSQL gets only what it needs to check one.
- **On the machine**, root gets in with `sudo docker exec --interactive --tty devbox--db-main psql --username postgres`.

The server runs with `no-new-privileges` and five of root's capabilities, the ones its image needs to take its files and leave root.

## When the machine or devboxd stops

Docker starts the server again at boot. devboxd goes on from where it was with a new database, a restore, an update or a removal, and makes a nightly dump that was cut short again. Ask again for one you asked for yourself. [`bun run verify`](develop.md#check-the-models) checks its rules in every order failures can fall in: two servers never share a volume, a volume that was in use is never emptied, a database whose first start was cut off is never taken for one that works, and neither is one whose dump was read in halfway.

## Where it keeps things

| Path | What it holds |
| --- | --- |
| `/var/lib/devbox/databases/<database>.json` | The database, the image it runs, its projects and how the last ask went, `0600` |
| `/var/lib/devbox/databases/<database>.password` | The password PostgreSQL's image asked for, `0600` |
| `/var/lib/devbox/backup/databases/<database>` | How its last backup went, and the dumps there are |
| The volume `devbox--db-<database>` | Its data, and the logins of its projects |
| `/etc/devbox/projects/<project>.env` | The address each connected project got |

`devboxd uninstall` leaves all of these, and your databases go on running.
