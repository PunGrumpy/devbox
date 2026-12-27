---
"@devbox/daemon": minor
---

Databases are backed up each night, once root names a repository in `/etc/devbox/backup/env`, as the folders of projects are. devboxd dumps what each project keeps in a database with `pg_dump`, which blocks nobody who uses it. A project that cannot be dumped takes nothing from the others. devboxd keeps every dump of the last two days, then 7 daily, 4 weekly and 6 monthly ones of each project.

A dump is restored into a new database, and nothing that runs is changed. The new one may be of a newer major version, so this is also how a database moves from PostgreSQL 18 to 19.

The new op `backup-database` lets a hub ask for a dump now and for a restore. Add it to `--ops` to allow it. The nightly dumps need no op. Root can also run `devboxd backup database run <name>` and `devboxd backup database fetch <name> <folder>`. Where the repository has dumps of a project that this database never held, `run <name> --accept <project>` says to go on from what it has now.
