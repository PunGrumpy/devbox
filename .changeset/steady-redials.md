---
"@devbox/daemon": patch
---

A connection that held for a minute is dialed again within a second when it drops, also when the machine's clock was set back while it was open. Before, devboxd could wait up to five minutes to dial the hub again, and the workspace's agent up to 15 s to dial devboxd.
