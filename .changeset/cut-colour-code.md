---
"@devbox/daemon": patch
---

A private key printed in colour stays hidden in a run's log and a journal. Before, a read could show a line of it when the log ended just then in the middle of the code that turns the colour off, and could show the whole key when its lines held a rarer terminal code, such as the one that sets the cursor's shape.
