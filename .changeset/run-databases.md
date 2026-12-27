---
"@devbox/daemon": minor
---

devboxd runs PostgreSQL databases, 18 or 19, each in one container with a volume of its own. The new ops `database` and `remove-database` make one, bring it to the newest image of its version, and take it off again. A machine does neither until you name them in `devboxd enroll --ops`.

An update that does not work starts the image from before again, on the same data. A removed database leaves its volume, and a new one of the same name and version opens it again.

A project cannot be connected to a database yet, and no backup is made of one.
