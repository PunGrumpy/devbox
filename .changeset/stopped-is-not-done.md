---
"@devbox/daemon": patch
---

A command devboxd stops because it took too long now counts as one that failed. `docker run` and `docker exec` exit with 0 when they are stopped, so devboxd took them for commands that had finished.
