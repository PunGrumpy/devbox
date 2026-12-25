---
"@devbox/daemon": patch
---

devboxd notices within 10 s when the workspace's agent has sent nothing for three minutes, and tells the hub then and as soon as the agent is back. Before, an agent that hung with its connection open still counted as connected when `enroll` looked, and the hub took up to a minute to show it was back.
