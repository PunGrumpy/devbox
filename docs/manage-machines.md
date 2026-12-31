# Manage machines from the hub

The hub can update a machine you code on, change what it has, install devbox on another one, and remove one. For a server that runs your projects, see [Run the daemon as root](daemon.md).

## Vitals, updates and pairing

`devbox spoke` runs on a machine you code on, as you, and answers the hub on port 3782. It reports what the machine is and has, and how it does: CPU, load, memory, disk and network. `devbox machines` reads the same.

It sees and does only what your user may. On Linux, a hub on Cloudflare can have [`devboxd`](machine.md#what-runs-as-root) in its place, which runs as root. The machine's page warns while it has the spoke alone, and has a button that makes the command to add devboxd.

It also reports what your coding agents are at, for the **Factory** page:

- From T3 Code, up to 50 threads that are not settled, archived or deleted, those that wait for you, run or failed first. Each has its title, project name, status, model, account, last change, the number and state of its pull request, and which thread started it.
- The agent accounts set up in T3 Code: the id, name and color of each, its agent, its plan, whether it is signed in, and how much of its limits it has used. Of the folder it signs in to only a word leaves: the agent's own, one that [a setup](setups.md) brought, or another. Of an account that is turned off, only its id leaves. Of the accounts after the first 32, only the id, the name, the agent and whether each is signed in. Of a Claude Code account that is signed in, also [a mark](#which-accounts-are-the-same) that tells the hub which machines have the same one.
- From Rex, each session's name and the programs in it.
- Of [every other coding agent](agents.md#see-every-agent) that runs as the same user, up to 50, those that wait for you first: which agent it is, the app it runs in and where in it, the title of its session, the last part of its folder, its status and when that changed. An agent in a Claude home of your own, such as `~/.claude-work`, also has the name in that folder, `work`.

> [!IMPORTANT]
> The titles of T3 Code's threads and of the other agents' sessions leave the machine, and T3 Code or an agent may name one after the start of its prompt. So do the names you gave a herdr workspace, an Orca worktree, a tmux session or a Rex session. devbox hides emails and the secrets it can tell in all of them. No message, whole path, command line, repository owner or account email leaves. Whoever opens the hub's page or reaches port 3782 on the machine can read the titles and the names. An [agent that reads the hub](hub.md#let-an-agent-read-the-hub) gets only how many threads and agents are at each status, and of the agents outside T3 Code which each is and the app it runs in.

On Linux it also reports who can log in, for the [**Users** tab](#who-can-log-in-to-a-machine). A Mac [sends nothing of its users](machine.md#what-a-mac-does-not-have).

It counts the skills in `~/.agents/skills` and in every Claude home, for the same tab, and sends the counts and a hash of them all. When the hash changes, a hub the machine trusts asks for [the list](#the-list-of-its-skills), and keeps each skill's name and description, also of your private skills. Counting them changes nothing.

`devbox up --spoke` keeps it running, but [on a Mac you start it yourself](machine.md#what-a-mac-does-not-have). `devbox up --no-spoke` removes it.

To let the hub change a machine, the machine has to trust the hub's key:

```sh
devbox up --spoke --trust="$(ssh hub-machine devbox hub key)"
```

You rarely type that yourself. **New machine**, **A machine I code on** writes the whole command, with the hub's key and what the machine gets. On a hub on Cloudflare the command also carries [a one-time code](cloudflare.md#join-a-machine-you-code-on), and what the hub may ask root for. On a machine you set up before, the flags it does not name stay as they are.

> [!WARNING]
> The command names all four lists, and [each names the whole one](agents.md). On a machine you set up before, add everything it should keep, T3 Code too. It [asks](machine.md#what-stays-when-you-run-it-again) before it takes off what you left out.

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

**Marketplace** has the agents, apps and tools on devbox's own list, and what else you can add from the hub: a [database](databases.md), [backups](backup.md#on-the-hubs-page), [places for notices](notices.md#send-notices-to-more-places), [Cloudflare](cloudflare.md#sign-the-hub-in-to-cloudflare) and [the hub itself, for your agents](hub.md#let-an-agent-read-the-hub). The page of each says what you get, what it runs as and what removing it does.

1. Open one, and choose **Install**.
2. Pick the machine. One that cannot take it says why.
3. Read what the machine will run, then choose **Install**. You can close the dialog. The machine goes on, and the page of what you add says how it goes.

It installs that one thing. What the machine has stays. **Remove**, in the menu of a machine on the same page, takes it off there and says first what stops and what stays. **Installed** lists what your machines have, with what needs you first.

## Change what a machine has

The **Users** tab says in four rows what is on the machine, under the user devbox runs as: its agents, apps, tools and skills. A row opens in place and lists what it counts. What the machine does not have is not there.

- **Add** starts with what your other machines have and this one lacks, and says where each thing is. Type to find more: the agents, apps and tools on devbox's own list, the tools [mise knows](agents.md#tools), such as ripgrep, and the skills on [skills.sh](https://skills.sh). Tick as many as you want, then select **Add**. The machine sets itself up again, and the rows follow within about a minute.
- What you tick stays under the list while you type other words, and the button beside a name takes it out again. The words you type go to skills.sh and nowhere else: the list of the tools mise knows is in the page. When that list does not load, **Add** says so and the rest of it works. A skill you type as `owner/repo` or `owner/repo@skill` works when skills.sh is down.
- A skill devbox knows no repo for stays where it is, and **Add** says on which machine. A skill with the name of one this machine has, from another repo, says so before you tick it: only one of them can be there.
- A new skill is there for the account devbox installs it for. Once it is on the machine, the page says which other accounts do not see it, with **Link** beside it.
- The menu beside a thing takes it off, as [`devbox up`](agents.md) does it. The page asks first, and says when that ends the agent sessions there. A skill you changed by hand is not deleted when you drop it, or a repo it is from: it stands for 30 days under the line that counts what was taken off, with **Put back**.
- You can change more while a change is on its way. It waits in the page and goes once the first has ended well, so stay on the machine's page until then. **Drop what waits** takes it back. After a failed run nothing goes by itself: **Try again** sends all of it.
- What says **not by devbox** was on the machine already or came another way. devbox does not take it off.
- A [tool without a name of devbox's own](agents.md#tools) stands among the tools by the name mise has for it, and its menu takes it off. It runs as you. mise gets it from where its makers publish it, and what it checks of the download depends on the tool. Only a machine whose devbox takes such tools gets one. On an older one **Add** shows it in grey and says to update devbox there first.
- **Skills** counts the skills the machine really has, whoever put them there, and says where they come from, as in "46 from 9 repos and 78 without a source." A skill has a source when the `skills` command wrote down its repo. A broken one has no `SKILL.md` an agent can read, or is a link to nothing. An account that does not see every skill is named with how many it misses. A machine on an older devbox counts the skills you chose alone.
- The **Skills** row opens to every skill, by the repo it came from, then by the first word of its name. Each says what it is for, which accounts do not see it, and when another machine has another text under that name. Search looks in names, repos and descriptions, and nothing you type there leaves the page. **Show them** beside a line, or a tab of the bar, shows only the skills it counts.
- Select a skill to read all it says it is for, its repo, which accounts see it, and which other machines have it, with the same text or another.
- **Take it off**, there and in the menu of its row, takes any skill off the machine, whoever put it there. It asks first, and says which accounts lose it and which other machine has it. The skill and every link to it move to `~/.config/devbox/skills-aside` on the machine, so nothing is deleted. For 30 days **Put it back**, or **Put back** under the line that counts what was taken off, brings it back to where it was. Then the machine deletes it for good. devbox and `npx skills` stop updating a skill that is off, and one you put back may get no updates. Only an owner of the hub can do either.
- **Link all** beside the accounts that miss skills puts a link to each of those skills in the skills folder of each account, and **Link** beside one account does it for that one. Claude Code [sees them in a session that is open](https://code.claude.com/docs/en/skills#edit-a-skill-during-a-session), and `/reload-skills` there brings one that does not show. **Take back** takes off only links made this way. Only an owner of the hub has these, and a skill that is only in one account's own folder has none.
- [Setups](setups.md#how-the-page-tells-which-skills-a-machine-has) go by the same list: a machine has a skill of its setup when its folder has it.
- For a machine that is off, the row shows the list the hub read last and says how old it is. A devbox or devboxd too old to list its skills says what to update.
- A machine on an older devbox, one that does not trust the hub, or one you may only read says why it has no **Add**.

## Start a new machine from one you have

**New machine**, **A machine I code on** first asks which of your machines the new one starts out like, once one of them has said what it has. Pick one, and the command brings its agents, apps, tools and skills. The page lists them. The button beside a name takes it out, **Add** finds more, from your other machines first, and **Reset** goes back to what the machine you picked has. **Start with nothing** lists none: the machine gets devbox and its shell, and you can add the rest from the hub at any time.

Its agent accounts come once the new machine has joined and T3 Code runs there. Keep the page open until it says so, or [share a setup](setups.md) with it later. **See what is left** then lists the accounts to [sign in to](#sign-in-to-an-agent-account).

A new machine by the name of the one you pick takes its place on the hub, and its accounts do not come.

## Sign in to an agent account

An owner can sign the Claude Code and Codex accounts of a machine in from the page: one after the other [from their setup](setups.md#sign-in-to-every-account), and on the **Factory** page at any time. The machine runs the agent's own sign-in, and the login stays there.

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

The page marks what a machine chose and does not have, or an app that is installed and does not run. The machine's row says `2 missing`, and the **Users** tab names what. **Try again** there sends the same choice once more, and the menu beside it stops asking for a thing.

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

## The list of its skills

The hub keeps which skills each machine has, so it can say so while the machine is off. Of each skill the list has:

- its name, and the repo it came from when the `skills` command wrote that down
- a short hash of its text, or more than one where copies differ
- which Claude accounts see it, whether it can be linked for the others, and for which a press on the hub linked it
- why no agent can read it, when it is broken
- its description, up to 1,000 letters, without the emails and secrets devbox can tell
- whether it is only in one account's own folder or a link, and which accounts have another of its name

Of each skill that was taken off it has the name, the repo and the day it goes for good.

> [!IMPORTANT]
> This holds for every skill on the machine, also one you wrote yourself and keep in a private repo. Its name and description can tell who you work for. The hub gets them once the machine trusts it. To keep a skill off the hub, keep it off the machine.

The list never has the rest of a skill's text. No name and no description goes in a log or in the hub's activity. Whoever can open the machine's page can read the list, and an [agent that reads the hub](hub.md#let-an-agent-read-the-hub) cannot.

The list holds the first 1,000 skills by name and says how many are left out. When it would take more than 500 KB, every description is cut at the same shorter length. The list says at how many letters, and which descriptions were cut. The hub asks for it only when the skills changed. A machine that gives no list is asked again after 1, 5 and 15 minutes, and then once an hour. The list goes from the hub with the machine. On a hub machine it is in `~/.local/state/devbox/hub.sqlite`, which only you can read.

A machine with `devboxd` gives its list when `--ops` has [`workspace`](daemon.md#root-ops-a-hub-can-ask-for), or when its devboxd is new enough to let a hub read it without. An older devbox counts its skills or says nothing, and gives no list until it is updated.

## Ask for a machine's changes

The page sends these, and you can too, with a session of [someone who may](hub.md#let-other-people-in). The hub takes no change that comes from a page on another site.

| Request | What it does | Answer |
| --- | --- | --- |
| `GET /api/machines` | Lists every machine, and the hub's public key in `key`. With `?since=<history.mark>` of an answer you hold, `history` has only the samples after it, and says so in `history.since` | 200 |
| `POST /api/machines/<name>/update` | Runs `devbox update` | 202 `{"asked": true, "run": "<id>"}` |
| `POST /api/machines/<name>/pair` | Makes a pairing link | 200 with the link |
| `POST /api/machines/<name>/apply` with `{"agents": ["claude"], "apps": ["t3"], "tools": [], "skills": ["vercel/turborepo"]}` | Changes what the machine has. Without `skills` it keeps those it has. A tool may have any name mise knows where `chosen.anyTool` is true in the answer of `GET /api/machines`, and the machine keeps those outside [devbox's own list](agents.md#tools) unless you send `"anyTool": true` | 202 `{"asked": true, "run": "<id>"}` |
| `POST /api/machines/<name>/copy` with `{"agents": ["codex"], "apps": [], "tools": [], "skills": [], "accounts": [{"driver": "codex", "id": "codex_1", "name": "Work", "color": "#2563eb"}], "restart": false}` | Adds these to the machine, and takes nothing off. `color` can be left out. `restart` lets it end open agent sessions | 202 `{"asked": true, "run": "<id>"}` |
| `POST /api/machines/<name>/link` with `{"act": "link", "list": "<rev>", "skills": "all", "accounts": [1]}` | Links skills for accounts, or takes such links back with `"act": "unlink"`. Both name places in [the list](#the-list-of-its-skills) with that `rev`, or `"all"`. It leaves each other thing with the name of a skill as it is. `~/.config/devbox/skill-links.json` on the machine says which links it made | 200 `{"act", "skills", "accounts": [{"at", "count"}], "left"}`, where `left` counts what it left as it is by why. 412 when the machine has another list now, and then it does nothing |
| `POST /api/machines/<name>/aside` with `{"act": "off", "list": "<rev>", "at": 3}` | Takes one skill off, or puts one back with `"act": "back"`. `at` is its place among the skills of [the list](#the-list-of-its-skills) with that `rev`, or among those that were taken off, counted from 0 | 200 `{"act", "links", "left"}`, where `links` counts the links that went or came back with it, and `left` those that did not come back because something else has their place. 409 when something else has the skill's name now. 412 when the machine has another list now. Both do nothing |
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
| `GET /api/machines/<name>/skills` | Reads [the list of its skills](#the-list-of-its-skills) that the hub keeps, and those of the other machines without the descriptions. It asks no machine | 200 `{"machine", "state", "list", "others"}`. `state` is `current` for the list the machine last said it has, and else says why it may be another. `list` is null where the hub has none. Its `cutAt` is the most letters of a description in it, and `isCut` marks a skill that says more |
| `POST /api/machines/<name>/leave` | Has the machine leave this hub | 200 `{"left": true, "run": "<id>"}` |
| `DELETE /api/machines/<name>` | Has a hub on Cloudflare forget the machine, without telling it | 204 |
| `POST /api/enroll` with `{"name": "edge-7"}` | Makes a one-time code on a hub on Cloudflare | 200 with the code |
| `GET /api/skills?q=turborepo` | Searches skills.sh for 2 to 64 characters | 200 `{"skills": [{"ref", "installs"}]}` |

A 409 says why the machine cannot do it now, such as `edge-7 runs an older devbox. Update it, then try again.` A 404 for a log says the machine no longer keeps that run. A 502 says what the machine refused, and a 504 that it did not answer in time, so it may still have done it.

### How a machine knows the hub

The hub signs each request with an Ed25519 key, which on a hub machine is `~/.local/state/devbox/hub-key`. It first asks the machine for a nonce, which works once and for a minute. The signature covers the action, the nonce and the time, so a copy of a request does nothing, and one for another machine or action does not fit. No secret is shared, so a machine that is broken into holds nothing that asks the others for anything.

A request names an action and values, never a command line. The machine checks each value again before it builds the flags of `devbox up` from them.
