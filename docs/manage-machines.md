# Manage machines from the hub

The hub can update a machine you code on, change what it has, install devbox on another one, and remove one. For a server that runs your projects, see [Run the daemon as root](daemon.md).

## Vitals, updates and pairing

`devbox spoke` runs on a machine you code on, as you, and answers the hub on port 3782. It reports what the machine is and has, and how it does: CPU, load, memory, disk and network. `devbox machines` reads the same.

It sees and does only what your user may. On Linux, a hub on Cloudflare can have [`devboxd`](machine.md#what-runs-as-root) in its place, which runs as root. The machine's page warns while it has the spoke alone, and has a button that makes the command to add devboxd.

It also reports what your coding agents are at, for the **Factory** page:

- From T3 Code, up to 50 threads that are not settled, archived or deleted, those that wait for you, run or failed first. Each has its title, project name, status, model, account, last change, the number and state of its pull request, and which thread started it.
- The agent accounts set up in T3 Code: the id, name and color of each, its agent, its plan, whether it is signed in, and how much of its limits it has used. Of the folder it signs in to only a word leaves: the agent's own, one [a copy](#copy-a-setup) made, or another. Of an account that is turned off, only its id leaves. Of the accounts after the first 32, only the id, the name, the agent and whether each is signed in. Of a Claude Code account that is signed in, also [a mark](#which-accounts-are-the-same) that tells the hub which machines have the same one.
- From Rex, each session's name and the programs in it.
- Of [every other coding agent](agents.md#see-every-agent) that runs as the same user, up to 50, those that wait for you first: which agent it is, the app it runs in and where in it, the title of its session, the last part of its folder, its status and when that changed. An agent in a Claude home of your own, such as `~/.claude-work`, also has the name in that folder, `work`.

> [!IMPORTANT]
> The titles of T3 Code's threads and of the other agents' sessions leave the machine, and T3 Code or an agent may name one after the start of its prompt. So do the names you gave a herdr workspace, an Orca worktree, a tmux session or a Rex session. devbox hides emails and the secrets it can tell in all of them. No message, whole path, command line, repository owner or account email leaves. Whoever opens the hub's page or reaches port 3782 on the machine can read the titles and the names. An [agent that reads the hub](hub.md#let-an-agent-read-the-hub) gets only how many threads and agents are at each status, and of the agents outside T3 Code which each is and the app it runs in.

On Linux it also reports who can log in, for the [**Users** tab](#who-can-log-in-to-a-machine). A Mac [sends nothing of its users](machine.md#what-a-mac-does-not-have).

`devbox up --spoke` keeps it running, but [on a Mac you start it yourself](machine.md#what-a-mac-does-not-have). `devbox up --no-spoke` removes it.

To let the hub change a machine, the machine has to trust the hub's key:

```sh
devbox up --spoke --trust="$(ssh hub-machine devbox hub key)"
```

You rarely type that yourself. **New machine**, **A machine I code on** writes the whole command, with the hub's key and what the machine gets. On a hub on Cloudflare the command also carries [a one-time code](cloudflare.md#join-a-machine-you-code-on), and what the hub may ask root for. On a machine you set up before, the flags it does not name stay as they are.

> [!WARNING]
> The command names all four lists, and [each names the whole one](agents.md). On a machine you set up before, tick everything it should keep, T3 Code too. It [asks](machine.md#what-stays-when-you-run-it-again) before it takes off what you left out.

> [!IMPORTANT]
> A trusted hub can install software on the machine, make it ssh to a host the hub names to install devbox there, and add any GitHub skill, which an agent then follows with full access. Trust only a hub you run, on machines whose ssh keys you would let it use that way.

On the machine's page:

- **Update** runs [`devbox update`](machine.md#update-a-machine) there, with the flags the machine was last set up with. It restarts T3 Code when T3 Code has a new version, which ends every agent session.
- **Pair this device** signs the device you hold in to T3 Code there. The link works for 15 minutes, and the hub keeps no copy.

### When a machine has more to say than fits

A report has a size it never goes over. With very many accounts the machine first names as many as leave a quarter of that room to threads. Then come the plan and the fullest limit of each, and then the other limits. The counts of threads by status are always whole, and the hub is told how many accounts went unnamed.

### Which accounts are the same

Two machines may have one Claude Code account under two names. So the machine sends a mark with each one that is signed in: 8 characters made from the hub's key, the email and the id of the organization. The email and the id themselves never leave, and no log has them.

- A mark says only that two accounts are one. Another hub gets other marks for the same account.
- The hub takes the marks out before it answers anybody. The page gets a number instead, which is good for that one answer. An agent's token gets neither.
- The machine looks after a sign-in and once an hour, so an account that changed hands outside devbox keeps its old mark for up to an hour.
- Of Codex, and of an account whose organization Claude Code does not say, no mark leaves. There the name decides.

Whoever reaches port 3782 on the machine can read the marks, as they can read the names. With the hub's public key, somebody who guesses both the email and the id can check that guess.

## A machine with t3os on the hub

The page of a machine with [t3os](machine.md#a-machine-with-t3os) says which version it runs, whether a newer one is out, and which checks of `t3os doctor` did not pass. A check that did not pass is not in **Needs a look**, since some are normal on a machine set up another way.

- The hub asks GitHub for the newest t3os once an hour. It updates none: the page gives the sentence to tell an agent on the machine.
- The machine runs `t3os doctor --share` two minutes after devbox starts and once an hour from then. `--share` masks names, users, addresses and keys before they leave the machine. The hub can still see the name of a storage pool, of a mounted folder or of a program that ran out of memory.
- A machine set up by an older devbox tells none of this. Run `devbox update` there. devboxd stays as it is.

## Who can log in to a machine

The **Users** tab of a machine's page lists the people who can log in to it, with the user devbox runs as first. `#/machines/box-1/users?user=mint` opens it at one of them.

- Of the user devbox runs as it shows their agent accounts, what is installed for them, whether they are an administrator, when they last logged in, and the SSH keys in `~/.ssh/authorized_keys`.
- Of anyone else it shows whether they are an administrator and when they last logged in. devbox does not run as them, so it cannot see their agents or keys.
- An administrator is a user in the group `sudo`, `wheel` or `admin`. A sudoers rule can allow sudo too, and only root can read those, so the page says so.
- The page never lists `root`, unless devbox runs as root.

Of a key only its type, its fingerprint and the comment at its end leave the machine, never the key. devbox hides an email in a comment. The machine sends at most 50 other users and 20 keys, and the page says how many more there are.

A machine on an older devbox shows only the user the hub knows it runs as. Run `devbox update` there to see the others.

## Get disk space back

**Storage** says what fills each machine you code on: what can go, what stays and why. An owner gets it back in one press.

1. Open **Storage**. All that can go is ticked. The button says how much comes back.
2. Untick a machine, a group or one worktree to keep it. The number follows.
3. Choose **Clear**. You can leave the page while it runs. It says how much came back, and what stayed after all.

What can go is what the machine can tell nobody misses:

- **Finished worktrees.** Every commit is in the default branch, and nothing else is in them. The branch stays.
- **Package caches.** The next install downloads what it needs.

Projects, databases, backups, Docker volumes, the sessions of your agents and their logins are never on the list. What the machine cannot tell apart from work stays, with the reason. [`devbox clean`](clean.md) goes by the same rules on the machine itself, and its page names them.

- The size is what the disk gets back, not what the folders add up to. Files that worktrees share come back only when the last of those worktrees goes, so the parts can add up to less than the whole.
- A machine looks once a day. **Look again** has it look now, at most once in 10 minutes. It looks at each thing again right before it goes, and leaves one that changed.
- A disk that is nearly full, or will be soon, has **Clear space** under **Needs a look** when 1 GB or more can come back, or less when that ends the warning. The machine's own page has it too. There it asks first.
- A viewer and a member see all of it and cannot clear.
- A machine that does not let the hub act, or runs an older devbox, says so and what to do. To let it, allow [`--ops workspace`](daemon.md#root-ops-a-hub-can-ask-for).

The [record](hub.md#see-who-asked-for-what) says who cleared which machine, how many things of each kind went, how much came back and how many stayed. It holds no name of a worktree and no path.

## Add one thing from the Marketplace

**Marketplace** has every agent, app and tool devbox can install, and what else you can add from the hub: a [database](databases.md), [backups](backup.md#on-the-hubs-page), [places for notices](notices.md#send-notices-to-more-places), [Cloudflare](cloudflare.md#sign-the-hub-in-to-cloudflare) and [the hub itself, for your agents](hub.md#let-an-agent-read-the-hub). The page of each says what you get, what it runs as and what removing it does.

1. Open one, and choose **Install**.
2. Pick the machine. One that cannot take it says why.
3. Read what the machine will run, then choose **Install**. You can close the dialog. The machine goes on, and the page of what you add says how it goes.

It installs that one thing. What the machine has stays. **Remove**, in the menu of a machine on the same page, takes it off there and says first what stops and what stays. **Installed** lists what your machines have, with what needs you first.

## Change what a machine has

The **Users** tab ticks the agents, apps, tools and skills the machine has, under the user devbox runs as. Tick others and select **Apply**. The machine sets itself up again, and the ticks follow within about a minute. What you untick comes off the machine, as [`devbox up`](agents.md) does it.

- Unticking T3 Code ends every agent session there. The page says so first.
- **Skills** has a row for each repo, with a toggle for each skill, or **Every skill** for the whole repo. The field above finds skills on [skills.sh](https://skills.sh). A skill you type as `owner/repo` or `owner/repo@skill` works when skills.sh is down.
- A machine on an older devbox, or one that does not trust the hub, says why **Apply** is off.

## Start a new machine from one you have

**New machine**, **A machine I code on** first asks which of your machines the new one starts out like, once one of them has said what it has. Pick one, and the command brings its agents, apps, tools and skills. **Change** still ticks others. **devbox's defaults** starts from none.

Its agent accounts come once the new machine has joined and T3 Code runs there. Keep the page open until it says so, or [copy them later](#copy-a-setup). **See what is left** then lists the accounts to [sign in to](#sign-in-to-an-agent-account).

A new machine by the name of the one you pick takes its place on the hub, and its accounts do not come.

## Copy a setup

**Copy a setup to it**, in the **More actions** menu of a machine, gives it what another one has. `#/copy?from=desk-1&to=box-2` opens it at two machines.

1. Pick the machine to copy **From** and the one to copy **To**. The page lists what the second lacks.
2. Untick what it should not get, then start the copy with the button at the top. You can leave the page while it runs, unless the page asks you to keep it open: a copy of very many accounts or skills goes in parts, and the page asks for each in turn.
3. Sign in to each account under **Left for you**. [**Sign in**](#sign-in-to-an-agent-account) gets you a link and a code, and you open no terminal.

A copy only adds. What that machine has stays, and it changes no account there. When a copy stops halfway, what it added stays, and **Try again** goes on with the rest.

A copy brings the agents, apps, tools and skills chosen for devbox, and the Claude Code and Codex accounts in T3 Code, each with its id, name and color.

It leaves out:

- Every login, accounts of other agents, and accounts that are turned off.
- What you installed yourself.
- T3 Code's other settings, agent rules, MCP servers and repositories.
- The system. [t3os](machine.md#a-machine-with-t3os) has an installer of its own, which erases the whole disk.

How it goes:

- Each account it adds signs in to a folder of its own, `~/.agent-accounts/<id>`. The page only names an account. The machine makes the folder.
- When that machine has another account by the same id, the page says so and copies the rest.
- Installing an agent or Board restarts T3 Code, which ends the agent sessions open there. The page names what does so before you start. For any other restart, the copy stops while sessions are open and asks first.
- A copy runs `devbox up`. Something you dropped there earlier that devbox could not remove yet [comes off then](machine.md#what-stays-when-you-run-it-again), as in any run.
- The machine has to trust the hub and run a devbox that can copy. The page says which of the two is missing.

## Sign in to an agent account

An owner can sign the Claude Code and Codex accounts of a machine in from the page: under **Left for you** once a setup is copied, and on the **Factory** page at any time. The machine runs the agent's own sign-in, and the login stays there.

1. Select **Sign in** next to an account that is not signed in.
2. Sign out at claude.ai or chatgpt.com when your browser is still signed in to the account before this one, or open the link in a private window. Otherwise you sign in to that one again.
3. For Claude Code, open the link, agree, and paste the code it gives you. For Codex, copy the code the page shows, open the link and enter the code there.

The row says so once the machine has checked it. A sign-in waits 15 minutes and **Cancel** ends it sooner. When it did not work, the page says why, and what to do next.

- When the account is one that another account on that machine is signed in to already, the page names that one, and **Sign in again** starts over. It finds this out for Claude Code alone.
- The machine signs nobody out. It starts no sign-in for an account that is signed in, unless this page has just signed it in to the wrong one.
- **Command** shows what to run in a terminal there instead. It is all the page has for a machine on an older devbox, until you run `devbox update` there.

> [!WARNING]
> You trust the hub with this. A hub that somebody took over could show you the link of a sign-in of its own, and what you agree to there would sign them in to your account. It could also sign an account that waits here in as somebody else, and read what your agents do with it. Sign in on the machine, with its command or in its T3 Code, to keep the hub out of it.

What leaves the machine is the link, Codex's code, and how it ended. The hub passes on the code you paste and keeps none of it: no log, record or address holds it. The code works once, and only with the sign-in that waits on that machine. The [record](hub.md#see-who-asked-for-what) says who signed which account in, and how it ended.

## Add a machine from one of yours

When one of your machines trusts the hub, it can install devbox on another over ssh, and you paste nothing.

1. Open **New machine**, **A machine I code on**, and choose **Over SSH**.
2. Give the new machine's name, user, host, port and any jump hosts. Choose what it gets.
3. Select **Install**. **From** names the machine that installs.

The new machine must already let that machine in with an ssh key, since ssh never asks for a password here. A host it has not met goes into its `known_hosts` the first time. The page follows the install, and says why when it fails. Exit code 255 is ssh that could not get in.

Nobody can answer a question over ssh here. So on a hub on Cloudflare, a new Linux machine where sudo asks for no password gets [`devboxd` as root](machine.md#what-runs-as-root), with `workspace` as its only op. One where sudo asks for a password gets the spoke.

## Remove a machine from the hub

**Remove from hub**, last in the **More actions** menu of a machine's page, takes the machine off the hub, after a question that says what happens. The machine stops trusting the hub and forgets its join token. Once no hub is left, its spoke goes too. T3 Code, the agents, apps, tools, skills and every file stay.

- A machine that is public is not removed. [Unpublish it](cloudflare.md#publish-a-machine-from-the-hub) first.
- A hub on Cloudflare forgets the machine and its history. A hub on a machine goes on listing it while it is on the tailnet.

When the machine is offline or takes nothing from this hub, a hub on Cloudflare offers **Forget on the hub only**. The machine is not told, so it keeps the hub's key and goes on dialing until you run this on it. The page shows the command filled in:

```sh
devbox leave --trust=<hub key> --hub-url https://hub.example.com
```

A public address the hub made for it stays up until you [take it down at Cloudflare](cloudflare.md#publish-a-machine-from-the-hub).

On a hub on a machine, leave out `--hub-url`.

## When a machine does not have what it chose

The page marks what a machine chose and does not have, or an app that is installed and does not run. The machine's row says `2 missing`, and the **Users** tab names what. **Apply** there reads **Try again**, and sends the same choice once more.

The page counts something as missing only when `devbox up` would install or start it:

- An agent counts as installed when its binary is in `<data>/.local/bin` or on the spoke's `PATH`.
- A tool counts when [mise's global settings](agents.md#tools) name it and mise holds a version. On a machine set up with `--no-setup`, no tool is called missing.
- Rex, Orca, Board and Capy have to run too.
- T3 Code is never called missing. The machine's state says whether it answers.

What a machine has and no longer chose shows as `Still installed, no longer chosen: Go, Rust.` The next `devbox up` removes it.

While a machine is still setting itself up, the page marks nothing and says so. Two setups never run at once. A `devbox up` that adds a tool or skill meanwhile leaves it to the setup that runs, and says to run it again if one is still missing after.

## Activity

The **Activity** tab of a machine's page lists the last 5 runs the hub asked for: an update, a change, a publish, an install, a clear, a leave, or turning on or restoring a backup. A run you start in a terminal is not listed. Each shows when it started, how it went and the last lines it printed. Open one to read its whole log.

A machine does one run at a time. While one goes, the hub answers another with 409. A machine where `devbox up` was never run gets 409 too.

In a log, a sign-in or pairing link shows as `[link kept in the log on the machine]`, and other secrets as `[redacted]`, as far as [devboxd can tell](daemon.md#root-ops-a-hub-can-ask-for).

The logs are on the machine in `<data>/.devbox-logs/runs/`, where `<data>` is `--data`, `$HOME` by default. The machine keeps the newest 20 runs: `<id>.json` says what was asked, `<id>.log` what was printed, and `<id>.exit` how it ended.

## Ask for a machine's changes

The page sends these, and you can too, with a session of [someone who may](hub.md#let-other-people-in). The hub takes no change that comes from a page on another site.

| Request | What it does | Answer |
| --- | --- | --- |
| `GET /api/machines` | Lists every machine, and the hub's public key in `key`. With `?since=<history.mark>` of an answer you hold, `history` has only the samples after it, and says so in `history.since` | 200 |
| `POST /api/machines/<name>/update` | Runs `devbox update` | 202 `{"asked": true, "run": "<id>"}` |
| `POST /api/machines/<name>/pair` | Makes a pairing link | 200 with the link |
| `POST /api/machines/<name>/apply` with `{"agents": ["claude"], "apps": ["t3"], "tools": [], "skills": ["vercel/turborepo"]}` | Changes what the machine has. Without `skills` it keeps those it has | 202 `{"asked": true, "run": "<id>"}` |
| `POST /api/machines/<name>/copy` with `{"agents": ["codex"], "apps": [], "tools": [], "skills": [], "accounts": [{"driver": "codex", "id": "codex_1", "name": "Work", "color": "#2563eb"}], "restart": false}` | Adds these to the machine, and takes nothing off. `color` can be left out. `restart` lets it end open agent sessions | 202 `{"asked": true, "run": "<id>"}` |
| `POST /api/machines/<name>/sign-in` with `{"act": "start", "account": "claudeAgent_2"}` | Starts the [sign-in of an agent account](#sign-in-to-an-agent-account). `look` says how it goes, `stop` ends it, and `code` with `"code"` gives it the code claude.ai showed | 202 `{"at": "waiting", "driver": "claudeAgent", "link": "https://claude.ai/…", "secondsLeft": 899}`, with a `code` for Codex. 200 `{"at": "signed-in"}`. 409 `{"at": "failed", "why": "wrong-code"}` |
| `POST /api/machines/<installer>/install` with `{"name", "user", "host", "port", "jump", "agents", "apps", "tools", "skills"}` | Has `<installer>` install devbox on another machine | 202 `{"run": "<id>"}` |
| `POST /api/machines/<name>/clean` with `{"act": "look"}` | Has the machine look at [what can go](#get-disk-space-back) | 202 `{"looking": true}`, or 200 `{"looked": "<time>"}` when it looked in the last 10 minutes |
| `POST /api/machines/<name>/clean` with `{"act": "list", "from": 0}` | Reads its newest list, a page at a time. `next` is where the next page starts, or null | 200 `{"list": "<id>", "at": "<time>", "total": 65, "next": 50, "lines": [...]}` |
| `POST /api/machines/<name>/clean` with `{"act": "clear", "list": "<id>", "lines": ["worktrees", 63]}` | Clears what those lines name, a whole kind or one line by its number. 412 when it has a newer list, and nothing goes | 202 `{"run": "<id>"}` |
| `POST /api/machines/<name>/backup-memory` with `{"act": "turn-on", "settings": "<sealed settings>"}` | Turns on the nightly [backups](backup.md) of what agents remember. Without `settings` it uses the ones the machine kept | 202 `{"asked": true, "run": "<id>"}` |
| `POST /api/machines/<name>/backup-memory` with `{"act": "run"}` | Starts a backup now | 202 `{"asked": true}` |
| `POST /api/machines/<name>/backup-memory` with `{"act": "restore", "snapshot": "<id>"}` | Restores one into a new folder, `~/restored-<run>` | 202 `{"asked": true, "run": "<id>"}` |
| `POST /api/machines/<name>/backup-memory` with `{"act": "turn-off"}` | Turns the nightly backups off, and leaves every backup and the settings | 200 `{"asked": true}` |
| `GET /api/machines/<name>/log?run=<id>&from=<byte>` | Reads up to 8 KB of a run's log | 200 |
| `POST /api/machines/<name>/leave` | Has the machine leave this hub | 200 `{"left": true, "run": "<id>"}` |
| `DELETE /api/machines/<name>` | Has a hub on Cloudflare forget the machine, without telling it | 204 |
| `POST /api/enroll` with `{"name": "edge-7"}` | Makes a one-time code on a hub on Cloudflare | 200 with the code |
| `GET /api/skills?q=turborepo` | Searches skills.sh for 2 to 64 characters | 200 `{"skills": [{"ref", "installs"}]}` |

A 409 says why the machine cannot do it now, such as `edge-7 runs an older devbox. Update it, then try again.` A 404 for a log says the machine no longer keeps that run. A 502 says what the machine refused, and a 504 that it did not answer in time, so it may still have done it.

### How a machine knows the hub

The hub signs each request with an Ed25519 key, which on a hub machine is `~/.local/state/devbox/hub-key`. It first asks the machine for a nonce, which works once and for a minute. The signature covers the action, the nonce and the time, so a copy of a request does nothing, and one for another machine or action does not fit. No secret is shared, so a machine that is broken into holds nothing that asks the others for anything.

A request names an action and values, never a command line. The machine checks each value again before it builds the flags of `devbox up` from them.
