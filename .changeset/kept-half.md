---
"@devbox/daemon": patch
---

When devboxd reaches the hub again, it sends the latest of what the workspace's agent said, also when the agent came and went while the hub could not be reached. Before, that could be lost, and the hub showed the workspace as it was before.
