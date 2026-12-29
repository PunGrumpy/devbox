---
"@devbox/daemon": patch
---

A project whose env file has a line devboxd cannot read, such as one with `export` before the name, now says on the hub's page and in the failed deploy which line it is and what is wrong with it, and the page still lists the names it could read instead of "None set."
