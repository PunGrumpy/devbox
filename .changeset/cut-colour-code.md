---
"@devbox/daemon": patch
---

A line of a private key printed in colour stays hidden in a run's log while it is still being written. Before, a read could show the line when the log ended just then in the middle of the code that turns the colour off. A run's lines also keep their first letter after the code that puts the cursor back, which apt prints beside its progress bar. A secret was shown when that letter was part of its name.
