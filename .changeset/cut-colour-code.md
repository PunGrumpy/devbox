---
"@devbox/daemon": patch
---

A line of a private key printed in colour stays hidden while it is still being written. Before, a read of a run's log could show the line when the log ended just then in the middle of the code that turns the colour off.
