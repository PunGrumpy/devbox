# Run databases

A machine can run PostgreSQL for you. devboxd makes the server, keeps it running and brings it to the newest release of its version.

> This is the first part. You cannot connect a project to a database yet, no backup is made of one, and the hub has no page for them. Until then, a project can use a database that runs somewhere else: write its address as [a secret](projects.md#give-it-secrets).

## Before you start

The machine needs [devboxd](daemon.md) and Docker, and root there has to allow two ops:

```sh
sudo devboxd enroll --hub https://hub.example.com --trust=<hub key> --ops database,remove-database
```

`--ops` replaces the list from before, so name the others you allow too.

| Op                | What it lets the hub do                        |
| ----------------- | ---------------------------------------------- |
| `database`        | Make a database, and update one                |
| `remove-database` | Take one off the machine, and leave its volume |

A hub names an engine and a version, and never an image. devboxd holds the list: `postgresql` at `18` or `19`.

## Make one

`POST /api/machines/<name>/database` with `{"act": "make", "database": "main", "engine": "postgresql", "version": "18"}`, as someone signed in to the hub. It answers at once, and `host.databases` in `GET /api/machines` says how it goes: `last.outcome` is `settling`, then `settled` or `failed`, with the step it failed at and why.

A first start that fails leaves nothing of use, so the next try begins with an empty volume. Try again with an update.

## Update it

`{"act": "update", "database": "main"}` brings it to the newest release of the same major version. devboxd pulls the new image first, then stops the old server and starts the new one, so the database is away for some seconds. When it runs the newest already, nothing stops.

When the new one does not start, or takes no connections for two minutes, devboxd starts the image from before again on the same data and says why.

A database never moves from 18 to 19. PostgreSQL cannot open the files of another major version.

## Remove it

`DELETE /api/machines/<name>/database?database=main` takes the server, its image and its password off the machine. **The volume stays**, and a new database of the same name and version opens it again. Delete it on the machine once you are sure:

```sh
sudo docker volume rm devbox--db-main
```

A database that never worked leaves no volume.

## Who can reach it

- **Nothing outside its container, for now.** It has no port on the machine. Every database is on one network, `devbox--databases`, which has no way out and lets none of them reach another.
- **Nobody is told its password.** devboxd makes one, since PostgreSQL's image asks for it, and keeps it where only root reads it. The hub never sees it.
- **On the machine**, root gets in with `sudo docker exec --interactive --tty devbox--db-main psql --username postgres`.

The server runs with `no-new-privileges` and five of root's capabilities, the ones its image needs to take its files and leave root.

## When the machine or devboxd stops

Docker starts the server again at boot. devboxd goes on from where it was with a new database, an update or a removal. [`bun run verify`](develop.md#check-the-models) checks its rules in every order failures can fall in: two servers never share a volume, a volume that was in use is never emptied, and a database whose first start was cut off is never taken for one that works.

## Where it keeps things

| Path | What it holds |
| --- | --- |
| `/var/lib/devbox/databases/<database>.json` | The database, the image it runs and how the last ask went, `0600` |
| `/var/lib/devbox/databases/<database>.password` | The password PostgreSQL's image asked for, `0600` |
| The volume `devbox--db-<database>` | Its data |

`devboxd uninstall` leaves all of these, and your databases go on running.
