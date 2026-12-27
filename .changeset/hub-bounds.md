---
"@devbox/daemon": patch
---

A hub can no longer fill a server's disk or keep it busy without end. devboxd keeps the log of what a hub asked for to five files of 16 MiB, does at most 120 things a minute for one hub, and works on at most 64 requests at once. A hub that asks for more is told to wait. Writing secrets has a limit of its own, 1,000 a minute, so a long `.env` still goes through. Reading a log and letting a server go have none.
