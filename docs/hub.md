# Run the hub on a machine

The hub shows every machine on one page. This page starts it on one of your machines, signs you in with GitHub, and lets an agent read it. To run it with no machine of your own, see [Run the hub on Cloudflare Workers](cloudflare.md#run-the-hub-on-cloudflare-workers).

## See your machines

`devbox machines` lists every machine on your tailnet and every T3 environment linked here. For each it shows where the machine is, whether T3 Code answers there, and whether agents here have a link to it. Phones and TVs are left out. `--json` prints the same list on stdout for scripts and agents.

It reads `tailscale status --json`, or `tailscale.exe` under WSL, and asks each online machine for T3's `/.well-known/t3/environment` on port 3773 (`--t3-port`). Links come from `t3 environment list --json`, run for the T3 Code that `devbox up` set up here if there is one. A look-up never downloads T3 Code. `--t3` picks the `t3` binary, which is otherwise `t3` on PATH or the T3 server that is running. Without Tailscale it lists only this machine and its links.

Each machine has a `kind`: `mac`, `windows`, `wsl`, `vm`, `computer` or `remote`. Tailscale tells a peer only a machine's name and system, so `vm` shows only for the machine the command runs on, from `systemd-detect-virt`. `wsl` is a Windows machine whose T3 Code says it runs on Linux, and `remote` is a linked machine that is not on the tailnet.

On the hub, **Machines** lists every machine. **Home** puts devices known only through Tailscale under **Tailscale only** and leaves them out of its counts. A machine the hub remembers stays on Home when it goes offline. Windows and WSL can report separately. The hub does not merge devices by similar names.

`devbox hub` serves the same data as JSON at `/api/machines`, and the page in [`apps/hub`](../apps/hub) at `/`. It checks every minute and keeps the last 24 hours in memory, and a month of each machine's usage hour by hour. A request never starts a check. To open the page from your other devices, listen on the Tailscale address:

```sh
devbox hub --host "$(tailscale ip -4)"
```

Everything under `/api/` needs a login, and the page's static files, which hold no data, do not. The only login is [GitHub](#sign-in-with-github), for the accounts you name and the people [you let in](#let-other-people-in). No token, cookie or bearer gets around it. A hub without its GitHub settings still starts and serves the page, but nobody can sign in until they are set.

The hub refuses any request but a GET that comes from a page on another site. Keep the hub on `127.0.0.1` or a Tailscale address all the same.

To keep the hub running without a terminal, pass `--hub` to `devbox up`:

```sh
devbox up --host "$(tailscale ip -4)" --hub
```

It writes a `devbox-hub.service` unit beside the one for T3, builds the page in `apps/hub` when it has changed since the last build, and listens on port 3780. The hub listens on `--host` only when that names one address, and on `127.0.0.1` otherwise. A later `devbox up` without `--hub` stops the hub and removes the unit. The unit reads `~/.config/devbox/hub/env` when it exists, which is where `DEVBOX_HUB_NOTIFY` goes. Without systemd, run `devbox hub` yourself.

## Sign in with GitHub

The page signs in with GitHub alone, through [Better Auth](https://www.better-auth.com). The hub keeps who may use it in its own list, and the accounts you name here are its first owners. You name them by numeric user id, which stays with the account when its login changes. From then on you [let people in, change them and take them out](#let-other-people-in) on the page. The hub is never open to any GitHub account.

1. On GitHub, open **Settings** > **Developer settings** > **OAuth Apps** > **New OAuth App**. Set **Homepage URL** to the address you open the hub at, and **Authorization callback URL** to that address followed by `/api/auth/callback/github`: `https://hub.example.com/api/auth/callback/github` for the Worker, or `http://edge-7.tail1234.ts.net:3780/api/auth/callback/github` for a hub machine. An OAuth app takes one callback URL, so each hub needs its own app.
2. Select **Generate a new client secret**.
3. Find the id of each account that is to own the hub first, with `gh api user --jq .id` while signed in as it, or `gh api users/<login> --jq .id`.
4. Give the hub these settings. On a hub machine, add them to `~/.config/devbox/hub/env`, run `chmod 600` on that file so only you can read it, and restart `devbox-hub.service`. On the Worker, set each one as a secret, as in [Run the hub on Cloudflare Workers](cloudflare.md#run-the-hub-on-cloudflare-workers).

```sh
HUB_URL=https://hub.example.com
GITHUB_CLIENT_ID=<client id>
GITHUB_CLIENT_SECRET=<client secret>
HUB_GITHUB_USERS=1234567,7654321
```

`HUB_URL` is the address the browser opens the hub at, the start of the callback URL. `HUB_GITHUB_URL` and `HUB_GITHUB_API_URL` point the hub at a GitHub that is not github.com, such as GitHub Enterprise Server, by its web address and its API's: set both or neither, each `https`, or `http` only to `localhost` or `127.0.0.1`. Whoever answers at `HUB_GITHUB_API_URL` says which account signed in, so name only a GitHub you trust as you trust github.com.

`HUB_GITHUB_USERS` lists the ids, separated by commas. When the hub starts, it makes each one an owner in its own list. What an owner changes on the page holds from then on:

- An owner who is taken out, or given a smaller role, stays so when the hub restarts, whether or not the setting names them. The hub writes that down, so an older version of the hub run in between does not bring them back.
- Taking an id out of the setting takes nobody out of the hub. Do that on the page.
- A hub that has an owner needs no `HUB_GITHUB_USERS`, so you can remove it once you have signed in. An id you add to it later becomes an owner at the next start, unless it was an owner before and lost that on the page.
- A hub whose list holds no owner makes every id in the setting an owner again, so the setting is also the way back in if that list is lost.

When a setting is missing or wrong, or the hub has no owner and `HUB_GITHUB_USERS` names none, the hub still starts, and says why nobody can sign in to the page until it is fixed: once on a hub machine, and in the Worker's logs each time its Durable Object starts. The reason never holds the client secret. Until then the page says GitHub sign-in is not set up, the sign-in answers 503, and every request under `/api/` that needs a login answers 401. Machines still join and report, on the Worker too. A hub that has an owner only logs a wrong `HUB_GITHUB_USERS`, and people go on signing in.

The page shows **Sign in with GitHub**, and the account's login beside **Sign out**. An account that may not use the hub, and that no open [invite](#invite-somebody-by-a-link) is for, comes back to the page with "That GitHub account may not use this hub." and no session. The session lives in two cookies, encrypted with a key the hub derives from `GITHUB_CLIENT_SECRET` and the address of its GitHub, so the hub keeps no list of sessions and a restart signs nobody out. They last 7 days and are `HttpOnly`, `SameSite=Strict`, and `Secure` when `HUB_URL` starts with `https`. The cookie that holds the sign-in's state while GitHub asks is `SameSite=Lax` and lasts 10 minutes, because it has to come back on the redirect from GitHub's site.

Treat `GITHUB_CLIENT_SECRET` as the key to the hub. Anyone who holds it can make a session for any account that may use the hub without GitHub, and so do everything the page can. Keep it where only the hub reads it.

To sign everyone out, select **Generate a new client secret** on the OAuth app, give the hub the new `GITHUB_CLIENT_SECRET`, and restart it. Every session made with the old secret ends. To shut out one account, [take it out on the page](#let-other-people-in). The hub checks who may use it on every request, so that account is out at its next one.

`GET /api/login` needs no login and says whether the page can sign in, as in `{"signIn": "ready", "user": {"id": "1234567", "login": "octocat", "role": "owner", ...}}`, with `user` null until you sign in and `signIn` `"not-set-up"` while the settings are missing. `guest` names a GitHub account that is signed in and has no role on the hub, and is null otherwise. It takes GET only, so `POST /api/login` answers 405. `POST /api/logout` clears the session's cookies in that browser. The hub keeps no list of sessions to end, so a copy of the cookies taken before then works until its 7 days are up, the client secret changes, or its account may no longer use the hub.

## See how the hub is set up

**Settings** on the page holds what is yours, such as the theme, and shows how the hub is set up: its address, which agent tokens are set and where notices go. You change those where the hub runs, so the page only reads them. Under **Integrations**, an owner can [send notices to more places](notices.md#send-notices-to-more-places) without a change there. An owner also lets [people](#let-other-people-in) in there, and gives [agents tokens of their own](#give-an-agent-a-token-of-its-own). It asks `GET /api/settings`, which needs a sign-in and never holds a secret: a token is only set or not set, and of the webhook it names the host.

```json
{
  "address": "https://hub.example.com",
  "notices": { "host": "ntfy.sh", "programs": true, "signed": false },
  "problems": { "notices": [], "tokens": [] },
  "runsOn": "cloudflare",
  "tokens": { "deploy": false, "read": true }
}
```

`problems` says why the hub cannot use a token or the webhook it was given, in the words of its log.

## Let other people in

The People page, under Settings, shows who may use the hub and what each of them may do. There an owner [invites somebody by a link](#invite-somebody-by-a-link), changes a role and takes a person out. A request can also add a person by their GitHub login, without a link. The hub keeps the numeric id GitHub gives for a login, so a login that changes hands lets nobody in. The page follows the role: it leaves out what yours does not reach, and says so where you would look for it. These requests need the session of an owner signed in to the page, too.

| Role | May |
| --- | --- |
| `viewer` | See the machines, projects, databases, the record, who may use the hub, where notices go and which agents have a [token](#give-an-agent-a-token-of-its-own) |
| `member` | Also read logs, journals and the Rex Board, deploy, roll back, back up now and restart a service. T3 Code prints its pairing link to its journal, so only an owner reads that one, or the one of `user@<uid>.service`, which holds it too |
| `owner` | Also everything else: add and remove machines, set up projects and databases, write secrets, restore, reboot, update, pair, publish, connect Cloudflare, let people in, give agents tokens and choose where notices go |

| Request | What it does |
| --- | --- |
| `GET /api/people` | Lists the people. `login` is `null` for an owner from `HUB_GITHUB_USERS` until GitHub has said it |
| `POST /api/people` with `{"login": "octocat", "role": "member"}` | Adds a person |
| `PUT /api/people/<id>` with `{"role": "viewer"}` | Changes what a person may do |
| `DELETE /api/people/<id>` | Takes a person out |

The settings know an owner by id alone, so the hub asks GitHub for the login when somebody opens the list, and shows the id while GitHub does not say it within 2 seconds.

The hub reads the role on every request, so a change counts at the person's next one. A hub always keeps an owner: taking out the last one, or giving them a smaller role, answers 409, also when two owners do it to each other at once. A request the role does not allow answers 403 before the hub asks a machine or changes anything.

A machine trusts the hub, not the person, so a role is only as safe as the hub. What root allowed on the machine with `--ops` holds for every role. Taking a person out does not undo what they already took: a one-time code works until its 10 minutes are up, and a device they paired with T3 Code stays paired until you remove it there. The tokens for [agents](#let-an-agent-read-the-hub) have no role: each may do what it is for. One an owner made goes on working when that owner is taken out, so remove those too.

## Invite somebody by a link

An owner lets somebody in with a link. On the People page, under Settings, type their GitHub login or their email, choose a role and press **Copy invite link**. The hub sends no email, so you pass the link on yourself. When the browser copies nothing, the page says so and selects the link. The page shows it until you press **Done** or load the page again. After that nobody can read it, and **New link** on their row makes another in its place, after a question, since the link before stops working. The row also says how long the invite is open, and **Withdraw** ends it. Once they take the invite, the page lists them among the people within 15 seconds.

Whoever opens the link sees what they may do on this hub and signs in with GitHub. The page then takes the invite and opens the hub. Somebody signed in as another account than the one it names can switch there.

The page asks for these. Making, listing and withdrawing need an owner's session.

| Request | What it does |
| --- | --- |
| `GET /api/invites` | Lists the open invites: `id`, `for`, `role` and `expiresAt`, and never the link |
| `POST /api/invites` with `{"for": "friend@example.com", "role": "member"}` | Makes an invite. `for` is a GitHub login or an email, and the answer's `link` is the only time the hub gives it |
| `DELETE /api/invites/<id>` | Withdraws one |
| `POST /api/invites/look` with `{"token": "<token>"}` | Says what a link is for. Needs no session |
| `POST /api/invites/take` with `{"token": "<token>"}` | Takes one, for the GitHub account that is signed in. Answers with its `role` |

- A link works once, for 3 days. Making an invite for the same login or email again replaces the link before it.
- An invite that names a login is for that account only, by its numeric id. One that names an email is a note of who it is for: whoever opens the link first takes it, and the record names the account that did. An invite to be an owner has to name a login.
- When an owner is taken out or given a smaller role, the invites they made are deleted, so none works again if they come back. Taking a person out also ends an invite made for their account, but not one for an email whose link they hold.
- An invite the hub finds past its 3 days is deleted, so a clock that goes back does not open it again.
- Somebody who has a role already keeps it, and the invite stays open.
- The hub holds 50 open invites at most.

The link is `https://hub.example.com/#/invite/<token>`. The token is 32 random bytes, and the hub keeps only its SHA-256. A browser sends no server the part after `#` and leaves it out of the referrer, so the page reads the token there and posts it. The page also takes it off the address at once. The GitHub sign-in comes back to an address without it, so the page keeps the token in the tab until the invite is used or cannot be.

A look answers with `login`, `role`, `expiresAt` and `by`, and changes and records nothing. `login` is the account the invite is for. It is `null` when the invite names an email, which the hub does not show to whoever holds the link. `by` is the login of the owner who made it, or `null` while the hub does not know it.

**While an invite for an email is open, anybody with a GitHub account can sign in to the hub as a guest**, whether they hold the link or not, since the hub cannot tell whose email it is. An invite for a login lets only that account in as a guest. A guest can ask `GET /api/login` who they are, look at an invite, take it and sign out. Every other request answers 401. With no invite open that an account may take, its sign-in is refused, so a hub that has invited nobody keeps no session of a stranger. A person who was taken out is a guest too, until their session ends.

An invite that is used, withdrawn, replaced, expired or unknown answers 404 in the same words. One for another account answers 403. The record holds each invite made, withdrawn and taken. Everybody with a role reads it, so of an email it holds the first letter and the domain, as in `f…@example.com`, and of a request it refused no name. It does not hold a look, or a try with a token that opens nothing, and the hub does not count those: nobody can guess 32 random bytes, and a try costs one read.

## See who asked for what

The hub writes down each change someone asks for: when, who, what, on which machine, and how it ended. It writes the row before it asks the machine, and when it cannot, it answers 503 and asks nothing. So a change is never made that the record does not hold. Reads, such as a journal, are not in it, and nor is what a machine does by itself, such as a deploy after a push. The Activity page shows every row, and on the same row the setup run a change started, with its log.

`GET /api/record` needs a sign-in and gives the newest 100 rows. When `next` is not null, `GET /api/record?before=<next>` gives the ones before them.

```json
{
  "rows": [
    {
      "id": 42,
      "at": "2026-11-30T12:00:30.000Z",
      "by": { "kind": "person", "id": "1234567", "login": "octocat" },
      "action": "deploy",
      "machine": "edge-7",
      "about": { "project": "web" },
      "outcome": "started"
    }
  ],
  "next": null
}
```

- **`by`** is a person, an agent with [a token of its own](#give-an-agent-a-token-of-its-own) as `{"kind": "agent", "id": "3", "name": "Codex on edge-7"}`, or `{"kind": "agent"}` for whoever holds `HUB_DEPLOY_TOKEN`.
- **`about`** names a project, a database, a service, a secret or what else the change was for. It never holds a secret's value, a project's source, a one-time code or a pairing link.
- **`outcome`** is `under-way` until the hub has an answer, `done`, `started` when the machine took it and works on it, `refused` when the person's [role](#let-other-people-in), the agent's token or the machine does not allow it, `failed`, or `unknown` when no clear answer came or the hub stopped meanwhile. The machine may have done an `unknown` one.

The hub shows the last 90 days, keeps 10,000 rows at most, and has no request that changes or removes one. Past 10,000 it drops the oldest row of whoever has the most, so nobody can push out the rows of others by asking again and again. They can still push out their own. An agent with a token of its own counts as one person, and so does whoever holds `HUB_DEPLOY_TOKEN`. On the Worker the rows and the people you let in are in the Durable Object's own SQLite. On a hub machine they are in `~/.local/state/devbox/hub.sqlite`, which only you can read. While the hub cannot read them, nobody can use the page. What root or `devbox hub cloudflare` does in a terminal does not go through the page, so it is not in there.

## Let an agent read the hub

A coding agent on any machine can ask the hub about the others over [MCP](https://modelcontextprotocol.io): which machines there are, how each is, what ran on it, what a service logged, and which projects run where. With a read token it can change nothing. A [deploy token](#let-an-agent-deploy) lets it deploy too. The hub answers at `/mcp` only once you give it one of the two, or an agent [a token of its own](#give-an-agent-a-token-of-its-own). Until then `/mcp` answers 404. **Integrations**, **MCP** on the hub page gives the command in step 3 with the hub's own address.

1. Make a token with `openssl rand -base64 32`. One shorter than 32 characters, or with a space in it, is not taken: the hub says so, without the token, and it opens nothing.
2. Give it to the hub as `HUB_READ_TOKEN`. On a hub machine, add `HUB_READ_TOKEN=<token>` to `~/.config/devbox/hub/env`, run `chmod 600` on that file, and restart `devbox-hub.service`. On the Worker, set it as a secret with `npx wrangler secret put HUB_READ_TOKEN`.
3. Put the token in `DEVBOX_HUB_READ_TOKEN` in the environment the agent starts with, and add the hub to the agent. For Claude Code, with single quotes, so your shell leaves the variable for Claude Code to read:

```sh
claude mcp add --scope user --transport http devbox https://hub.example.com/mcp --header 'Authorization: Bearer ${DEVBOX_HUB_READ_TOKEN}'
```

Claude Code saves the variable's name, not the token, so the token is in neither its settings nor your shell's history. For a hub machine, use its own address, such as `http://edge-7.tail1234.ts.net:3780/mcp`.

| Tool | What it reads |
| --- | --- |
| `list_machines` | Every machine in brief: its state, when an offline one was last seen, its system, its load, CPU and memory, its fullest disk with where that disk is mounted and how many disks it has, and its agents and apps |
| `get_machine` | One machine: its disks, updates, system services with the failed ones first, units that keep restarting, the programs in its Rex terminals, what it chose and has installed, its last 5 runs, its recent outages and the ops it allows. It shows 80 services at most, and says how many there are |
| `read_journal` | The last lines of one system service's journal, 100 unless the agent asks for another number up to 500 |
| `list_projects` | Every project: its machine, where its releases come from, its domains, whether it answers, since when and why not, the names of its secrets and never a value, the live and the kept release, and its last 5 releases |
| `read_project_log` | The last lines of a project's deploy log or its app's own, 100 unless the agent asks for another number up to 200, and how its newest release stands |

`get_machine` gives the facts behind **Needs attention**, not the page's list. Services, updates, journals and projects come from [devboxd](daemon.md#install-the-daemon-as-root) through the Worker, so a hub on a machine has none of them. `read_journal` takes the same path as the page's journal: the hub signs the read, and a machine whose `--ops` leaves out `journal` refuses it. `read_project_log` does the same with `project-log`. No tool of the read token reaches any other op.

Whoever holds the token can read every machine's services, and every journal and project log a machine allows, so keep it as you keep a password. A log holds whatever its service wrote. devboxd hides what it can tell is a secret and may miss one, and the rest may be text meant to steer an agent. The hub marks those lines as untrusted output, and no mark makes an agent safe from them. The token opens `/mcp` and nothing under `/api/`, and a GitHub session does not open `/mcp`. To take the token back, set a new one and restart the hub. On the Worker, a new secret is enough.

## Let an agent deploy

A second token, the deploy token, opens all the read token opens and two tools more. Give it only to an agent that may change what visitors of your projects get. Make it as you made the read token, give it to the hub as `HUB_DEPLOY_TOKEN` in the same place, and give it to the agent in place of the read token. It works with no read token set. The two must differ: when they are the same, the hub says so, without the token, and that token only reads.

| Tool | What it does |
| --- | --- |
| `deploy_project` | Deploys the newest version of a project a person has set up: the newest commit of its branch, or its image as the registry has it now |
| `roll_back_project` | Goes back to the release before the live one, which the machine keeps, so it needs no build |

Each takes a machine and a project and nothing else, and answers with the release's id before it is live. The agent then reads the deploy log with `read_project_log` until the release's outcome is `deployed` or `failed`. When it failed, the agent reads why, fixes the code, pushes and deploys again. Visitors stay on the release before it all the while. The release says `agent over MCP` asked for it.

An agent cannot set up, change or remove a project, or choose its source, its branch, its image or its domains, and no tool writes a secret or gives its value. Only a person signed in to the hub can do those. Whoever can push to a project's branch does choose the code it runs, so an agent that can push there and holds the deploy token puts its own code live. A machine lets either tool through only when its `--ops` names `deploy`, and `roll_back_project` needs `project-log` too, since it asks the machine which release it keeps.

## Give an agent a token of its own

`HUB_DEPLOY_TOKEN` deploys every project, and whoever holds it looks the same in the record. A token of an agent's own has a name and deploys only the projects you name. An owner makes it, with no change to the hub's settings and no restart.

1. Open **Settings**, **Agent access** on the page and choose **New token**.
2. Name the agent, and choose the projects it may deploy. With none it only reads.
3. Copy the token. The page shows it once, with the command that adds the hub to Claude Code.

**Change** gives a token other projects and **Remove** ends it. A project the hub no longer has stays on a token until an owner takes it out there, and the token may deploy a new one of the same name on that machine. Anyone who may open the page sees each token's name and its projects.

The page sends these requests. They need its session, and an owner's for all but the first.

| Request | What it does |
| --- | --- |
| `GET /api/agent-tokens` | Lists each token's id, its name and what it may deploy, and never the token |
| `POST /api/agent-tokens` with `{"name": "Codex on edge-7", "deploys": [{"machine": "edge-7", "project": "web"}]}` | Makes a token. The answer's `token` is the only time the hub shows it |
| `PUT /api/agent-tokens/<id>` with `{"deploys": []}` | Changes what it may deploy |
| `DELETE /api/agent-tokens/<id>` | Removes it |

The agent uses it in place of the read token, in the same `claude mcp add` command. It reads all the read token does, on every machine, so give it to nobody who may not see that. It deploys and rolls back only what `deploys` names, 50 projects at most, and with none it only reads. The hub looks the token up on every request, so a change or a removal counts at the next one. A deploy the machine took already goes on.

The hub refuses any other deploy before it asks the machine, and writes the refusal down. The record names the agent by its token, and a release says `agent Codex on edge-7` asked for it. The hub keeps a SHA-256 of each token, so a lost one cannot be read back: remove it and make another.

## Ask what a repo says

Before a project is made, the hub can read a public GitHub repo for you. `GET /api/repo?url=https://github.com/example/web` needs a sign-in and answers with what a deploy depends on.

```json
{
  "branch": "main",
  "dockerfile": true,
  "port": 3000,
  "env": ["DATABASE_URL"]
}
```

`branch` is the repo's default branch, or the one you name with `&branch=`. `port` is the first one the last stage of the root's `Dockerfile` exposes, or null. `env` holds the names in `.env.example`, or in `.env.sample`, and never a value.

The hub reads only the GitHub that signs you in, and only what is public. It answers 404 for a private repo, 400 for any other host, 429 when GitHub asks it to wait, and 502 when GitHub does not answer. A project can be made without any of this.

## Ask for a project's changes

The hub takes these from a signed-in person, and signs each for devboxd on the machine. A machine takes only what its `--ops` names. As with journals, only the Worker reaches devboxd.

| Request | What it does | Answer |
| --- | --- | --- |
| `GET /api/projects` | Lists every machine's projects, each with its `machine` and whether that is `online` | 200 `{"generatedAt", "projects": [...]}` |
| `POST /api/machines/<name>/project` | Sets a project up or changes it, and deploys it | 202 `{"project", "release"}` |
| `DELETE /api/machines/<name>/project?project=<name>` | Removes a project, which can take a minute | 200 `{"removed"}` |
| `POST /api/machines/<name>/deploy` | Deploys the newest version, or goes back to the kept `release` | 202 `{"project", "release"}` |
| `POST /api/machines/<name>/project-secret` | Writes a secret, or removes it, for the next deploy | 200 `{"project", "name"}` |
| `POST /api/machines/<name>/backup-project` | Starts a [backup](projects.md#back-up-its-data) of a project's folders | 202 `{"backingUp"}` |
| `GET /api/machines/<name>/project-log?project=<name>&log=<deploy or app>&lines=<1 to 200>` | Reads the last lines of a log, of the release `&release=<id>` names, or else of the newest one for `deploy` and the live one for `app` | 200 `{"project", "release", "log", "lines", "cut"}` |

A project's body names all of it, and `source` is `{"kind": "repo", "url", "branch", "follow"}` or `{"kind": "image", "image"}`:

```json
{
  "name": "web",
  "source": {
    "kind": "repo",
    "url": "https://github.com/example/web",
    "branch": "main",
    "follow": true
  },
  "port": 3000,
  "health": "/healthz",
  "domains": ["app.example.com"],
  "https": true,
  "data": ["/app/data"]
}
```

The machine reports each project with what it was last set to, in `spec`, so a change starts from there.

A deploy's body is `{"project": "web"}`, or `{"project": "web", "release": "3"}` to go back. The release records the GitHub login of who asked, which the hub knows from the session. A body that names anything else, such as who asks, gets 400 before anything is signed.

A secret's body is `{"project": "web", "name": "TOKEN", "sealed": "<sealed value>"}`, with `null` as `sealed` to remove it. `seal` in [`seal.ts`](../packages/machine/src/seal.ts) seals a value to the project's `sealTo`, and the hub refuses a body that holds one in the clear.

A backup's body is `{"project": "web"}`. The answer comes once it has started, and the project's `backup` then says whether it still runs and how the last one went. It is 409 while one runs, for a project with no folders, and on a machine where nobody set backups up, which reports `backup` as `null`.

## Ask for a database

These work as a project's requests do. `host.databases` in `GET /api/machines` says how each database stands.

| Request | What it does | Answer |
| --- | --- | --- |
| `POST /api/machines/<name>/database` | [Makes](databases.md#make-one) a database, [updates](databases.md#update-it) one, or [connects](databases.md#connect-a-project) a project to one or disconnects it | 202 `{"database"}` |
| `POST /api/machines/<name>/backup-database` | [Dumps](databases.md#back-it-up) one now, or [restores](databases.md#bring-it-back) a dump into a new one | 202 `{"database"}` |
| `DELETE /api/machines/<name>/database?database=<name>` | [Removes](databases.md#remove-it) one, and leaves its volume | 200 `{"removed"}` |

## What the hub keeps

The hub saves its history to `~/.local/state/devbox/hub.json` after every check and takes it up again when it starts. The time it was down, or its computer slept, shows as unknown. Under each machine the page says how much of the last 24 hours it was online, and names a newer T3 Code when the nightly channel has one.

A machine's page says beside its state how long it has been up since it booted, as in `Up 12d`, which its spoke reads from `/proc/stat` on Linux and `sysctl kern.boottime` on macOS.

A machine's page charts its load, CPU, memory, disk or network over the last 24 hours, 7 days or 30 days, whichever you pick. Disk is the fullest disk the machine reports, and the list beside the chart names every one of them with how full each is. The chart draws each bucket's mean as a line and a band up to its peak. The day is cut in half hours from the checks. For the week and the month the hub keeps one row an hour per machine and reading, the mean and the peak of that hour's checks, for 30 days, and the page asks for them at `/api/month` only while one of those spans shows. A week is cut in two hours and a month in six, and a machine the hub has kept fewer hours of shows those at the right. The hour a check falls in is worked out again from the saved checks, so a hub that restarts mid-hour neither loses nor counts twice what it took, and the hours it was down are empty.

The month outlives a hub that was down for longer than a day, and a `hub.json` from before the hub kept one starts one at the hour it is in.

Whether a machine was up and its latency are kept for 24 hours only, as the page charts them for no longer.

A machine's latency is how long the hub took to get its spoke's answer, which includes the time the spoke takes to read the machine, so a machine without T3 Code has one too. On a hub on Cloudflare, it is the time the spoke measured from its report to the Worker's answer. A machine on a devbox too old to say charts T3 Code's answer time instead. The history keeps CPU in whole percents and network in whole kilobytes a second, received and sent together.

Ctrl K, Command K on a Mac, or a slash opens a search over machine names, addresses, systems and states. Enter opens the first result. The machine whose name you typed comes first, or else one whose name starts with what you typed.

The page gives up on an action the hub never answers, and always later than the hub gives up on a machine: after 25 seconds, 90 seconds to pair, read a journal, restart a unit, install security updates or save a Cloudflare login, and 10 minutes to publish or unpublish. What you asked for may still have happened, so the page then says where to look. A publish that waits for others to finish first can take longer than that.

The hub keeps each machine's outages for 30 days, in `outages` in `/api/machines`. An outage begins when the hub says the machine went offline, once that has held for two checks, and ends when it says the machine is back. One still going has `until: null`. `watched` says since when the hub has watched each machine, so the page can tell a day before then from a day with no outage. A machine's page lists its newest 20. Ended outages outlive a hub that was down for longer than a day, and forgetting a machine on a hub on Cloudflare drops its outages too.

## Build the page

The page is a Next.js app that builds to static files, so the hub needs no Node server. Build it once on the machine that runs the hub, and again after an update:

```sh
bun install --frozen-lockfile --filter hub && bun run --cwd apps/hub build
```

`devbox hub` then serves `apps/hub/out` from this checkout. `--ui <dir>` serves another build, which a compiled `devbox` binary needs. Without a build, `/` answers 404 with this command and the JSON still works.
