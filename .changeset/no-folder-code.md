---
"@devbox/daemon": patch
---

`sudo devboxd` no longer runs code from the folder you are in. Before, a `bunfig.toml` there could name a file to load first, and devboxd ran it as root. It read that folder's `.env` too.
