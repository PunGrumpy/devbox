---
"@devbox/daemon": patch
---

The workspace's side keeps reaching the hub when the machine's clock is set. Before, a clock set back an hour could hold what the agent sends for an hour, close the agent's connection for sending too soon, and show an agent that had stopped as one still sending.
