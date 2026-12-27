# Run databases

A machine can run PostgreSQL for you. devboxd makes the server, keeps it running, brings it to the newest release of its version, and connects your projects to it.

> No backup is made of a database yet, and the hub has no page for them. A project can also use a database that runs somewhere else: write its address as [a secret](projects.md#give-it-secrets).

## Before you start

The machine needs [devboxd](daemon.md) and Docker, and root there has to allow two ops:

```sh
sudo devboxd enroll --hub https://hub.example.com --trust=<hub key> --ops database,remove-database
```

`--ops` replaces the list from before, so name the others you allow too.

| Op | What it lets the hub do |
| --- | --- |
| `database` | Make a database, update one, and connect a project or disconnect it |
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

A database never moves from 18 to 19. PostgreSQL cannot open the files of another major version.

## Remove it

`DELETE /api/machines/<name>/database?database=main` takes the server, its image and its password off the machine. **The volume stays**, and a new database of the same name and version opens it again. Delete it on the machine once you are sure:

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

Docker starts the server again at boot. devboxd goes on from where it was with a new database, an update or a removal. [`bun run verify`](develop.md#check-the-models) checks its rules in every order failures can fall in: two servers never share a volume, a volume that was in use is never emptied, and a database whose first start was cut off is never taken for one that works.

## Where it keeps things

| Path | What it holds |
| --- | --- |
| `/var/lib/devbox/databases/<database>.json` | The database, the image it runs, its projects and how the last ask went, `0600` |
| `/var/lib/devbox/databases/<database>.password` | The password PostgreSQL's image asked for, `0600` |
| The volume `devbox--db-<database>` | Its data, and the logins of its projects |
| `/etc/devbox/projects/<project>.env` | The address each connected project got |

`devboxd uninstall` leaves all of these, and your databases go on running.
