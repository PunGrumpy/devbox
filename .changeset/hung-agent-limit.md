---
"@devbox/daemon": patch
---

devboxd closes the workspace agent's connection when 100 requests on it have no answer and one more comes, and says so where the hub shows what is missing. Before, it kept every request for an agent that had stopped reading, with no limit on the memory they took.
