# Run databases

A machine can run PostgreSQL 18 or 19 for you. devboxd makes the server, keeps it running, connects your projects to it, and dumps it each night. A project can also use a database that runs somewhere else: write its address as [a secret](projects.md#give-it-secrets).

The hub has a page for each, under **Databases**. This page shows the same as [requests](hub.md#ask-for-a-database).

## Before you start

The machine needs [devboxd](daemon.md#install-the-daemon-as-root), joined with the command the hub's **New machine** page makes, and [Docker](projects.md#get-a-machine-ready). That command allows `database` and `remove-database`.

> [!WARNING]
> devboxd 0.2.0 and older do not back databases up, and `enroll` there refuses `backup-database`. The rest of this page works, but nothing dumps your databases, so make your own dumps. On a newer devboxd, [add `backup-database`](daemon.md#update-it-or-change-what-it-allows) to `--ops`.

## Make one

`POST /api/machines/<name>/database` with `{"act": "make", "database": "main", "engine": "postgresql", "version": "18"}`. It answers at once, and `host.databases` in `GET /api/machines` says how it goes: `last.outcome` is `settling`, then `settled` or `failed`, with the step it failed at and why.

When the first start fails, try again with an update, which begins with an empty volume.

## Connect a project

`{"act": "connect", "database": "main", "project": "web"}` gives the project a login and a database of its own, both named `project_web`. devboxd makes the password and writes the address to the project's env file as `DATABASE_URL`. **Deploy the project to give it the address.**

- **Another name.** Add `"env": "MAIN_URL"`.
- **A name the project already sets** is refused. Add `"replace": true` to write over it. devboxd keeps no copy of the old value.
- **Several projects** can use one server. None can open the data of another, and each may have 40 sessions open at once.
- **Several databases** can serve one project, each under a name of its own.

One listed with `connected: false` was cut off halfway, or is on its way. Ask for the same again to finish it.

## Disconnect it

`{"act": "disconnect", "database": "main", "project": "web"}` works at once. devboxd ends the project's open sessions, shuts its login, and takes the address out of the env file, unless someone wrote another value there. The project's data stays, and it finds it again when you connect it again, with a new password.

Disconnect the projects of a database before you remove it, and a project before you remove that.

## Update it

`{"act": "update", "database": "main"}` brings it to the newest release of the same major version. The database is away for some seconds. When the new one takes no connections for two minutes, devboxd starts the old one again on the same data and says why.

A database never moves from 18 to 19, since PostgreSQL cannot open the files of another major version. [Restore a dump](#bring-it-back) into a new database of version 19 instead, then connect your projects to that one.

## Back it up

devboxd dumps every database each night to the repository your projects' folders go to. [Set that up](projects.md#set-it-up) once, and there is nothing more to turn on.

- Each project is dumped on its own with `pg_dump`, while it goes on reading and writing.
- When one project cannot be dumped, the others still are. The backup then counts as failed, and `journalctl -u devboxd` says which one and why.
- It runs between 03:30 and 04:00 Asia/Bangkok.
- devboxd keeps every dump of the last two days, then 7 daily, 4 weekly and 6 monthly ones of each project.
- `{"act": "dump", "database": "main"}` to `POST /api/machines/<name>/backup-database` makes one now.
- A dump waits on the machine's disk while it is sent. devboxd starts none when the disk has less room than the project's data takes.

> [!WARNING]
> A dump each night can lose up to a day of changes. When you need less than that, run PostgreSQL somewhere that archives its log.

## Bring it back

`{"act": "restore", "database": "main-2", "from": "main", "engine": "postgresql", "version": "18"}` to `POST /api/machines/<name>/backup-database` makes a **new** database from the newest dump of `main`. Nothing that runs is changed. A project that could not be dumped that time comes back from its last dump, which is older. Add `"dump": "1a2b3c4d"` for an older one of the `dumps` that `host.databases` lists.

When `last` says `settled`, look at the data, then connect your project to the new one. When a restore fails, an update tries it again with the same dump.

- **The new name** must not be used, and must have no volume left from a removed database.
- **The version** is the dump's or a newer one.
- **A dump that cannot be read fails the whole restore**, and `why` names the project. This happens with an extension that only a superuser may create, or with a `CHECK` or an index whose function names a table without its schema. To get the others, [remove](#remove-it) the new database and restore again with `"without": ["web"]`. Then [bring that one back by hand](#by-hand). Until you say `--accept web`, its old dumps are kept and each night's backup counts as failed.

On a new machine:

1. Write the same `/etc/devbox/backup/env` and password, with `RESTIC_HOST=<the old machine's name>`.
2. Restore `main` from `main`, before you make any other database of that name.
3. Set your projects up, and connect them.

If you make an empty `main` first, devboxd dumps no project there that the repository already has dumps of, so an empty one never takes the place of your data. When the project does have what it should, or you want to go on without its old data, run `sudo devboxd backup database run main --accept web` once.

### By hand

```sh
sudo devboxd backup database run main                     # dump it now
sudo devboxd backup database run main --accept web        # say that web has what it should
sudo devboxd backup database fetch main /root/main-dump   # leave the dump in a new or empty folder
```

The folder gets a file for each project, in the custom format of `pg_dump`. `pg_restore --no-owner --dbname=<address>` reads one into any PostgreSQL. Without `--exit-on-error` it goes on past what it cannot read, and says what that was.

> [!WARNING]
> Read a dump as the project's own login, and never as a superuser such as `postgres`. It holds functions the project wrote, and they run with the rights of who reads them. Where a dump needs an extension only a superuser may create, create that one first.

### What a dump leaves out

- **The passwords.** A project gets a new one when you connect it.
- **Settings and rights.** What a project set with `ALTER ROLE ... SET` or `ALTER DATABASE ... SET`, and the rights it gave on its tables.
- **Databases you made yourself** on that server. devboxd dumps the ones it made for projects.

## Remove it

`DELETE /api/machines/<name>/database?database=main` takes the server, its image and its password off the machine. No new dump is made, and the old ones stay. The volume stays too, and a new database of the same name and version opens it again. Delete it on the machine once you are sure:

```sh
sudo docker volume rm devbox--db-main
```

## Who can reach it

- **Only the projects connected to it.** It has no port on the machine. It joins the network of each of its projects, and from there it can reach the internet, as the project can.
- **A project's login** opens its own database and no other, and is no superuser.
- **The hub never sees a password.** A project's is in its env file on the machine, as its secrets are.
- **Root on the machine** gets in with `sudo docker exec --interactive --tty devbox--db-main psql --username postgres`.

## When the machine or devboxd stops

Docker starts the server again at boot. devboxd goes on from where it was with a new database, a restore, an update or a removal, and makes a nightly dump that was cut short again. Ask again for a dump you asked for yourself.

## Where it keeps things

| Path | What it holds |
| --- | --- |
| `/var/lib/devbox/databases/<database>.json` | The database, its image, its projects and how the last request went, `0600` |
| `/var/lib/devbox/databases/<database>.password` | The password of its owner, `0600` |
| `/var/lib/devbox/backup/databases/<database>` | How its last backup went, and the dumps there are |
| The volume `devbox--db-<database>` | Its data, and the logins of its projects |
| `/etc/devbox/projects/<project>.env` | The address each connected project got |

`devboxd uninstall` leaves all of these, and your databases go on running.
