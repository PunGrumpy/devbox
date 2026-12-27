---
"@devbox/daemon": minor
---

A project can be connected to a database. devboxd gives it a login and a database of its own on that server, joins the server to the project's network, and writes the address to the project's env file as `DATABASE_URL`, or under a name you choose. The hub never sees the password. A name the project already sets is written over only when the hub says so.

A disconnected project loses the database at once, and what it stored stays. A project or a database that is connected cannot be removed until you disconnect them. This is part of the op `database`, so a machine that allows it already also allows this.
