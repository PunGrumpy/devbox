---
"@devbox/daemon": patch
---

devboxd takes a signed request for the whole minute after it handed out its nonce, however many other nonces it handed out since and whether or not the machine's clock was set.
