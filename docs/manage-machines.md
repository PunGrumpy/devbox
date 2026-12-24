# Manage machines from the hub

The hub can update a machine, change what it has, install devbox on another one, and remove one. This page covers each, and what the hub and the machine send each other.

## Vitals, updates and pairing

`devbox spoke` runs on each machine and answers the hub at `/api/spoke` on port 3782: what the machine is (`vm`, `wsl`, `computer` or `mac`), how many cores it has, its load per core, its CPU, its memory, the disk that holds the home directory, its network, the fingerprints of the hub keys it trusts, and which devbox it runs: the version `devbox --version` prints and the short commit of the checkout it runs from, read when the spoke starts. A compiled devbox, or a checkout git cannot read, names no commit. A spoke from before these shows no core count and no devbox.

It is the only way the hub learns a machine's vitals, its own included, and its `kind` replaces the hub's guess, so a virtual machine on another computer shows as one. The hub asks each online machine in the same pass as T3 Code, on the Tailscale address and, for its own machine, on `127.0.0.1` too. `devbox machines` reads the same answers.

CPU and network are measured between one reading and the next, so a spoke's first reading has neither. CPU is the share of CPU time across all cores that was not idle, from `/proc/stat` on Linux, where waiting on disk counts as idle, and from the per-core ticks Node reads on macOS. Network is bytes received and sent a second over the machine's own interfaces, from `/proc/net/dev` on Linux. It leaves out loopback and the interfaces software makes, such as `docker0`, `br-*`, `veth*`, `virbr*`, `tailscale0` and `wg*`, since what crosses them also crosses a real interface or never leaves the machine. A macOS machine reports no network. A counter that goes back, as after an interface is reset, gives no network for that reading, and an interface that comes or goes counts from its second reading. A spoke from before CPU and network shows neither, and a hub from before them ignores them.

To keep it running, pass `--spoke` to `devbox up`. It listens where the hub does: on `--host` when that names one address, and on `127.0.0.1` otherwise. A later `devbox up` without `--spoke` removes the unit.

The hub can update devbox and T3 Code on a machine whose spoke trusts it, and [change its agents, apps, tools and skills](#change-what-a-machine-has). On first start the hub makes an Ed25519 key in `~/.local/state/devbox/hub-key`, readable by you alone and never logged. An older hub also made a login token in `~/.local/state/devbox/hub-token`. The hub no longer reads it, so you can delete it. On each machine, trust the hub's key:

```sh
devbox up --spoke --trust="$(ssh hub-machine devbox hub key)"
```

**Add a machine** fills in the key and Tailscale address for online machines whose spoke does not answer. It skips native Windows hosts. The form shows the machine's name at the top, then what it gets, with devbox's defaults ticked (Claude Code and Codex, Go and Rust, no app and no skill), the same ones `devbox up` picks when nothing says otherwise.

Tick T3 Code for the machine to run it. Each skill's chip says what its skills are for, and lists them when it adds more than one. Tick or untick any of them, and **Reset to defaults** ticks the defaults again.

The command always names `--agents`, `--apps`, `--tools` and `--skills`, so the machine gets what the page shows. Run it with the flags you set the machine up with, since `devbox up` keeps only the ones you pass. Once one of your machines trusts the hub, the form [installs from it](#add-a-machine-from-one-of-yours) instead, and the command is a link below **Install**: **or run this on the machine yourself**.

The page sends `POST /api/machines/<name>/update` or `POST /api/machines/<name>/pair` with its login. The hub refuses a request without a login, one from a page on another site, and one for a machine whose spoke does not trust it. It then asks the spoke for a challenge, a random nonce the spoke hands out at `GET /api/challenge` and takes for a minute, however many others it hands out meanwhile, and signs a request to `POST /api/do` that answers it with its key.

The body names what it asks for, `{"at": ..., "nonce": ..., "do": "update"}`, so a signature for one action cannot be used for another. The spoke takes a request only when the key is one it trusts, the signature matches the exact body, the time in it is within a minute of its clock, its nonce is one this spoke handed out and has not used, and it knows the action. So a request is taken once, and only by the spoke it was signed for. There is no shared secret, so a machine that is broken into holds nothing that asks the others for anything.

To update, the spoke runs [`devbox update`](machine.md#update-a-machine), which pulls devbox's new code, updates mise and its tools, and runs `devbox up` again with the flags this machine was last set up with, which `devbox up` records in `~/.config/devbox/machine.json`. That installs the newest T3 Code and restarts it. When the pull brought new code, `devbox up` also restarts the spoke itself. The run goes on through that restart, since the spoke's unit says `KillMode=process`, and the spoke that comes back reports how it ended. A spoke from before devbox could update itself runs only `devbox up` and pulls nothing, so such a machine needs `devbox update` at its terminal once. The hub answers 202 with `{"asked": true, "run": "<id>"}` once the spoke has taken the request. An older spoke names no run, so the page waits for its report as before.

To pair, the spoke runs `devbox pair --json --label hub` on its machine and answers with the pairing link, which the hub hands to the page with `cache-control: no-store`. The link signs a device in to T3 Code on that machine for 15 minutes, so neither the hub nor the spoke logs it or keeps it.

## Change what a machine has

A machine's page on the hub has a **Setup** section. It ticks the agents, apps, tools and skills the machine has, which the spoke reports as `chosen` each minute from what `devbox up` saved, or from devbox's defaults where it saved nothing. Tick others and select **Apply**. The machine sets itself up again, and the boxes follow within about a minute, once it reports the change. Dropping an agent, app, tool or skill takes it off the machine, as `devbox up` does.

Nothing on a machine says which skills it has, so Setup never marks one missing. The spoke reports every skill in `skillRefs`, as `owner/repo` or `owner/repo@skill`, and in `skills` the [ids](agents.md#skills) they stand for when they are exactly some of them, else `null`. Setup's **Skills** has one row per repo, with the owner's GitHub picture and a toggle for each skill, or **Every skill** for the whole repo, which covers the repo's single skills while it is on.

Above the rows, a field finds skills on skills.sh through the hub's `/api/skills`, below, once you stop typing, with each one's repo and installs, and offers a skill you type in full as `owner/repo` or `owner/repo@skill` first, so you can still add one while skills.sh is not answering. Picking one ticks it and adds its row. The rows are what the machine chose, what every machine in the fleet reports and what you found, and a skill you untick keeps its row until you reload the page.

**Add a machine** offers the same rows with none ticked. A machine whose spoke reports no `skillRefs`, from before skills were named by repo, gets a sentence to update it in place of the rows, and **Apply** names no skills, so it keeps the ones it has.

Unticking T3 Code says that Apply ends every agent session there. On a machine whose devbox is from before T3 Code was one of the apps, the hub sees T3 Code but the spoke's `chosen` leaves out `t3`, so Setup shows T3 Code ticked and locked, with a note to update devbox there first, and **Apply** sends the ticks without `t3`, which that devbox would refuse.

Only a hub the machine trusts with `--trust` can do this. A machine on an older devbox reports no `chosen`, so the page asks you to update it first, and the hub answers its request with 409 and `edge-7 runs an older devbox. Update it, then try again.`

The page sends `POST /api/machines/<name>/apply` with `{"agents": ["claude"], "apps": ["t3", "herdr"], "tools": [], "skills": ["tstack", "vercel/turborepo"]}`. The hub admits it as it does an update, reads 4 KB of the body at most, and answers 400 for anything but those lists, the first three naming only ids devbox knows. `skills` may be left out. Each skill is `owner/repo`, `owner/repo@skill` or one of the [ids](agents.md#skills) `--skills` took before, and one change names as many as make a comma list of 1760 characters.

It signs `{"do": "apply", "agents": "claude", "apps": "t3,herdr", "tools": "none", "skills": "tstack,vercel/turborepo"}` for the spoke, over Tailscale or over the spoke's socket on Workers, and answers 202 with `{"asked": true, "run": "<id>"}` once the spoke takes it. The spoke reads each field with the parser of the matching flag, refuses `pick` and anything else the parser rejects with 400, and builds the flags from what it read, so no word from the page reaches a command line.

It writes skills back as ids when they are exactly some of them, else as `owner/repo` and `owner/repo@skill`. It then runs `devbox up` with the flags this machine was last set up with, `--agents`, `--apps` and `--tools` replaced, and `--skills` added when the request names skills, under the same one-at-a-time rule as an update. Without them the machine keeps the skills it saved. An older spoke names no run, so Setup waits for its report as before. One from before skills were a choice ignores `skills`, and one from before it took repos refuses a skill that is not an id.

The hub searches [skills.sh](https://skills.sh) for the page, since skills.sh lets no page ask it directly. The page sends `GET /api/skills?q=turborepo`, which needs a login like the rest of `/api/` and answers 405 to any other method. The hub trims `q` and answers 400 unless it holds 2 to 64 characters. It asks `https://skills.sh/api/search` for that text and 20 results, with nothing else from the request, waits 5 seconds and reads 1 MB at most. It answers 200 with `{"skills": [{"ref": "vercel/turborepo@turborepo", "installs": 96303}]}`, each of the first 20 results that is a ref once, in skills.sh's order, with 0 installs where skills.sh gives no whole number, and 502 with a sentence when skills.sh fails, is slow or answers anything else. Nothing skills.sh says but the refs and their counts reaches the page.

## Add a machine from one of yours

When one of your machines has a spoke that trusts the hub and answers, **Add a machine** installs from it. Give the new machine's name, user, host, port and any jump hosts, choose what it gets, and select **Install**. Nothing is copied or pasted. **From**, beside **Install**, names the machine that installs: the hub's own machine when it can, else the first that can, and you can pick another. With none, the form gives the command to paste on the new machine, as above.

That machine runs `ssh -T -o BatchMode=yes -o StrictHostKeyChecking=accept-new` to the new one with its own keys and ssh agent, and there runs devbox's installer with the agents, apps, tools and skills you chose, `--spoke`, and `--trust=` the key that signed the request. ssh never asks for a password, so the new machine must already let that machine in with a key. A host it has not met goes into its `known_hosts` the first time.

The page sends `POST /api/machines/<installer>/install` with `{"name", "user", "host", "port", "jump", "agents", "apps", "tools", "skills"}`. `skills` may be left out, and the new machine then gets none. The hub checks each value against the patterns the page's command uses, which let no shell word or ssh option through, and skills as it does for an apply, and signs `{"do": "install", ...}` for the installer's spoke, which checks them again and answers 202 with `{"run": "<id>"}`. A hub on Cloudflare makes the new machine's one-time join code itself and puts it in the signed request, so the page never sees it. The spoke writes the script ssh runs to a file only you can read, feeds it to ssh on stdin, and deletes the file once ssh starts. The code reaches the new machine as `DEVBOX_JOIN`, and is on no command line, in no run record and in no log the hub reads.

The install is a run on the installer, listed under Activity as `Installed devbox on edge-8 at pun@edge-8.example.com` with what it installs, and it counts toward that machine's one run at a time. While it runs, the page asks `GET /api/machines/<installer>/log?run=<id>&from=<byte>` about once a second, and the hub relays a signed `log` read, which the spoke answers with up to 8 KB of whole lines from that byte, links hidden as in Activity. When the run ends, the page says why it failed, where exit code 255 is ssh that could not get in, or waits for the new machine's spoke to report and then links to it. After three reads in a row that fail, the page says that it cannot tell how the install goes and that the run is under Activity, and offers **Add another machine**. It keeps reading until you press that, and shows the rest of the log once a read works again. An installer on an older devbox gets 409 and `edge-1 runs an older devbox. Update it, then try again.`

> A hub a machine trusts can now make that machine ssh to a host the hub names and run devbox's installer there, and nothing else. Give `--trust` to a hub only on machines whose ssh keys you would let it use that way.

## Remove a machine from the hub

At the foot of a machine's **Setup** tab, **Remove from hub** takes the machine off the hub, after a confirm that says what happens. The machine stops trusting the hub's key at once, forgets its join token for a hub on Cloudflare, and runs `devbox up` again without that hub's `--trust` and `--hub-url`. Once no hub is left, that run removes the spoke's unit, as `devbox up` without `--spoke` does. T3 Code, the agents, apps, tools and skills, and every file stay. To add the machine again, give it a new install command.

The page sends `POST /api/machines/<name>/leave`, which the hub admits as it does an update and signs as `{"do": "leave"}` for the spoke, over Tailscale or over the spoke's socket. The spoke drops the key from what it trusts, and from the flags `devbox up` recorded in `~/.config/devbox/machine.json`, before it starts the run, so a later update from another hub does not bring the key back. A spoke that starts again before that run ends, or after it failed, does not take the key back from its unit. A leave that comes over the socket also deletes `~/.config/devbox/hub-join` and drops `--hub-url`. The hub answers 200 with `{"left": true, "run": "<id>"}`, or `"run": null` when the spoke had nothing to run. A spoke that already stopped trusting the key refuses it, and the hub answers that as the same 200, so asking twice is safe. While another run goes, the leave gets 409 and changes nothing.

A machine that is public is not removed: the hub answers 409 and `edge-7 is public at https://t3-edge-7.example.com. Unpublish it first, then remove it.`, so its address never outlives the hub's say over it.

A hub on Cloudflare then forgets the machine. It stops the machine's join token and any code made for it and not yet taken, closes its socket, and drops its history, its notices and its programs, so the machine leaves its page. A hub on a machine lists every machine on the tailnet, so the machine stays on its page, as one that does not trust the hub.

When the machine is offline or no longer takes the hub's requests, a hub on Cloudflare offers **Forget on the hub only**, which sends `DELETE /api/machines/<name>` and answers 204 whether or not it knew the machine. A tunnel the hub made for it stays up, and the hub goes on listing it until you [take it down at Cloudflare](cloudflare.md#publish-a-machine-from-the-hub), which does not need the machine. The machine is not told. It keeps the key and its join token, and its spoke keeps dialing and being refused, until you run, on the machine:

```sh
devbox leave --trust=<hub key> --hub-url https://hub.example.com
```

The page shows that command with the key and the address filled in. `devbox leave` does on the machine what a leave from the hub does, and says so when there is nothing left to do. While a run a hub asked for goes, it changes nothing and says to run it again when that run ends. After a run that failed it runs `devbox up` again. On a hub on a machine, leave out `--hub-url`.

## When a machine does not have what it chose

`chosen` is what a machine was told, written before anything installs, so the spoke also reports what is on the machine as `installed`, by the rules `devbox up` itself uses, each minute with the rest of the report. The page calls something missing only when a run of `devbox up` from the hub would install or start it.

- An agent is installed when its binary is in `<data>/.local/bin` or on the spoke's PATH, which is the PATH a run the hub asks for gets.
- A tool is installed when mise's global `config.toml`, the file devbox writes, names it and mise holds a version of it under `<data>`, or when one of your own `conf.d/*.toml` names it, since that tool is yours to install. Both live in `$MISE_CONFIG_DIR`, else `$XDG_CONFIG_HOME/mise`, else `~/.config/mise`. A version that a project's `.mise.toml` installed does not count, since `devbox up` installs the tool globally all the same.
- On a machine set up with `--no-setup`, devbox installs no tools, so the spoke does not judge them: it reports `tools` as `null`, and no tool is ever called missing there.
- T3 Code is never called missing or extra. The machine's state already says whether it answers, and a machine that chose none reads as online, set up without T3 Code.
- An app counts when the spoke reports it installed and, for Rex, Orca, Board and Capy, which devbox keeps running, running. The spoke asks the user's systemd whether Rex, Orca, Capy and a Board that runs as a user unit run, through `$XDG_RUNTIME_DIR` or, for a spoke that a system unit runs, `/run/user/<uid>`. When neither reaches it, the spoke reports the app with `"judged": false`, and the page does not call it missing, since a run from there could not start it either.

Something the machine chose and does not have is missing. Its chip in **Setup** says `not installed`, or `not running` for an app that is installed and stopped, and a sentence under the chips names what is missing, such as `edge-7 chose herdr and Node.js but does not have them.` **Apply** then reads **Try again** and sends the same choice once more, and `devbox up` installs or starts what it lacks. In the list of machines, the machine's name carries a small `2 missing`. A machine that does not trust this hub keeps that mark and that sentence, and Setup says Apply is off because the machine does not trust the hub.

Something the machine has and no longer chose is listed in a quiet line, `Still installed, no longer chosen: Go, Rust.`, and nothing more. The next `devbox up` removes it, so the line stays only until that run, after a removal that failed or had to wait for the setup, for Node.js that something chosen still runs on, or for a program devbox did not install.

Nothing is called missing while the machine is working on it: from **Apply** until its run ends, while its newest run goes, and while it still sets itself up after that. A run ends ok once T3 Code answers, but T3 Code's setup goes on installing the tools, browser libraries and skills.

`devbox serve`, or the `devbox up` that runs the setup itself, notes the process that does it in `<data>/.devbox-logs/setup.json`, by its id and its command line, and removes the note when it is done. Of processes that start at the same moment, the one that takes the lock on `setup.json.lock` first writes the note. The spoke reports `settingUp` while a process with that id and that command line still runs, so a note left behind by a crash, or one whose id another program took since, says nothing.

Meanwhile the list shows no mark, Setup says `edge-7 is still setting itself up.`, and Apply stays off until the ticks change. A `devbox up` that adds tools or skills meanwhile leaves them to that process, so two `mise use` or two `npx skills add` never run at once, and says to run it again if one is still missing once the setup is done. One that drops a tool or skill leaves it on, since that process may still be about to install it, and the next `devbox up` after the setup takes it off.

A machine on an older devbox reports no `installed`, and its page shows no difference at all. One that reports no `settingUp` counts as done once its run ends.

## Activity

Below **Setup**, a machine's page lists under **Activity** the last 5 runs the hub asked for: an update, a change of agents, apps, tools and skills, a publish, taking the machine off the internet, leaving the hub, or an install of devbox on another machine. A run you start in a terminal is not listed. Each shows when it started, whether it is running, done or failed, and the last lines it printed: 20 at most, each cut to 200 characters. A report carries fewer when they do not all fit in the report the machine sends each minute, which drops the oldest lines of the oldest runs first, or when the end of the log is mostly long or blank lines.

A sign-in or pairing link in those lines, such as the Tailscale link Rex Server asks for, shows as `[link kept in the log on the machine]`. Other secrets show as `[redacted]`, as far as [devboxd's rules for a journal](daemon.md#install-the-daemon-as-root) find them. A status this devbox does not know, from a newer machine, is quoted as the machine sent it.

Opening a run's **Log** on the page reads the whole log from the machine through the same signed `log` read an install uses, and follows it while the run goes. Its 20-line tail shows before the first read, and when the machine cannot be read because it is untrusted, offline or on an older devbox. Update and Apply name the run in their 202 answer, `{"asked": true, "run": "<id>"}`, so Update keeps its log under the machine's actions until you close it, while an Update from a Needs attention row shows none, and its log is under Activity. Apply shows its log under Setup at once; an older spoke names none, and Setup waits for its report as before.

After **Apply**, Setup says the machine is setting itself up until that run ends, even though the machine already reports the new choice when the run starts. If the run fails, Setup says `edge-7 could not set itself up. What it printed last is under Activity, and Try again sends the same change.`, keeps the ticks, and **Try again** sends them. A machine on a devbox too old to report runs counts as done once it reports the change.

Each run lives on the machine in `<data>/.devbox-logs/runs/`, where `<data>` is `--data`, `$HOME` by default: `<id>.json` says what the hub asked for and when, `<id>.log` holds everything `devbox update` or `devbox up` printed, and `<id>.exit` its exit code and when it ended. The spoke keeps the newest 20 runs, and never deletes the files of a run that is still going. A run is failed when it ended with a code other than 0, or when it ended without saying how: its process is gone and it wrote no exit code, as when the machine restarted or something killed it. The record holds no flags, so a `--join` code or a key never lands there.

One run goes at a time, `devbox update`, `devbox up` or an install on another machine. While one runs, the hub answers another update, apply or install with 409 and `edge-7 is already running something this hub asked for. Activity on its page shows how that run goes.`, even when the spoke restarted in the middle, and whatever the age of that run or the state of its record. A machine where `devbox up` never recorded its flags gets 409 and a line to run `devbox up` there once. A machine on an older devbox reports no runs, and its page has no Activity section.
