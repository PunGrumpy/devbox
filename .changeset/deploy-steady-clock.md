---
"@devbox/daemon": patch
---

A deploy, or a database on its way, ends in time when the clock of the machine is set back while devboxd waits for it to answer. It used to wait for as long as the clock went back.
