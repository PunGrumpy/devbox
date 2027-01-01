# Run the hub on a machine

The hub shows every machine on one page. This page starts it on one of your machines, signs people in, and lets agents and scripts use it.

> [!IMPORTANT]
> A hub on a machine deploys no projects, runs no databases and makes no codes for `devboxd`. For those, [run the hub on Cloudflare](cloudflare.md#run-the-hub-on-cloudflare-workers).

## See your machines

`devbox machines` lists every machine on your tailnet and every T3 environment linked here: where it is, whether T3 Code answers there, and whether agents here have a link to it. `--json` prints the same for scripts and agents. Without Tailscale it lists only this machine and its links.

To see them on a page, keep the hub running on one machine:

```sh
devbox up --host "$(tailscale ip -4)" --hub
```

It builds the page and listens on port 3780 as `devbox-hub.service`, on `--host` when that names one address and on `127.0.0.1` otherwise. Its settings are in `~/.config/devbox/hub/env`, and it needs [GitHub's](#sign-in-with-github) before anyone can sign in. `devbox up --no-hub` stops and removes it. Without systemd, run `devbox hub --host "$(tailscale ip -4)"` yourself.

Keep the hub on `127.0.0.1` or a Tailscale address, though everything under `/api/` needs a sign-in.

The hub tells the browser what its page may run: the scripts `bun run build` made, and nothing else. The page talks to the hub alone, and no other site can show it in a frame. Only pictures come from elsewhere, such as an account's picture and [a project's own icon](projects.md#know-when-it-is-down). The build writes these rules to `apps/hub/out/_headers`, for a hub on a machine and on Cloudflare alike.

**Machines** lists every machine, and each device known only through Tailscale. **Home** puts those devices under **Tailscale only**. No page counts them as machines, since devbox does not run there.

The hub checks every minute. It keeps the last 24 hours, and a month of each machine's usage hour by hour, in `~/.local/state/devbox/hub.json`. The time it was down shows as unknown.

## Sign in with GitHub

The page signs in with GitHub alone, through [Better Auth](https://www.better-auth.com). The hub keeps who may use it in its own list, and the accounts you name here are its first owners. You name them by numeric user id, which stays with the account when its login changes. From then on you [let people in, change them and take them out](#let-other-people-in) on the page. The hub is open to no other GitHub account until an owner [lets it in](#choose-who-comes-in).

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

The page shows **Sign in with GitHub**, and the account's login beside **Sign out**. An account that may not use the hub, that no open [invite](#invite-somebody-by-a-link) is for, and that [nothing else lets in](#choose-who-comes-in), comes back to the page with "That GitHub account may not use this hub." and no session. The session lives in two cookies, encrypted with a key the hub derives from `GITHUB_CLIENT_SECRET` and the address of its GitHub, so the hub keeps no list of sessions and a restart signs nobody out. They last 7 days and are `HttpOnly`, `SameSite=Strict`, and `Secure` when `HUB_URL` starts with `https`. The cookie that holds the sign-in's state while GitHub asks is `SameSite=Lax` and lasts 10 minutes, because it has to come back on the redirect from GitHub's site.

Treat `GITHUB_CLIENT_SECRET` as the key to the hub. Anyone who holds it can make a session for any account that may use the hub without GitHub, and so do everything the page can. Keep it where only the hub reads it.

To sign everyone out, select **Generate a new client secret** on the OAuth app, give the hub the new `GITHUB_CLIENT_SECRET`, and restart it. Every session made with the old secret ends. To shut out one account, [take it out on the page](#let-other-people-in). The hub checks who may use it on every request, so that account is out at its next one.

`GET /api/login` needs no login and says whether the page can sign in, as in `{"signIn": "ready", "user": {"id": "1234567", "login": "octocat", "role": "owner", ...}}`, with `user` null until you sign in and `signIn` `"not-set-up"` while the settings are missing. `guest` names a GitHub account that is signed in and has no role on the hub, and is null otherwise. Its `request` says how the account stands with [asking to join](#choose-who-comes-in). It takes GET only, so `POST /api/login` answers 405. `POST /api/logout` clears the session's cookies in that browser. The hub keeps no list of sessions to end, so a copy of the cookies taken before then works until its 7 days are up, the client secret changes, or its account may no longer use the hub.

## See how the hub is set up

**Settings** on the page holds what is yours, such as the theme, and shows how the hub is set up: its address and where notices go. You change those where the hub runs, so the page only reads them. In the **Marketplace**, an owner can [send notices to more places](notices.md#send-notices-to-more-places) without a change there. In **Settings** an owner also lets [people](#let-other-people-in) in, and gives [agents tokens of their own](#give-an-agent-a-token-of-its-own). It asks `GET /api/settings`, which needs a sign-in and never holds a secret: of the webhook it names the host.

```json
{
  "address": "https://hub.example.com",
  "notices": { "host": "ntfy.sh", "programs": true, "signed": false },
  "problems": { "notices": [], "tokens": [] },
  "runsOn": "cloudflare"
}
```

`problems` says why the hub cannot use the webhook it was given, and names a [setting for tokens](#give-an-agent-a-token-of-its-own) that no longer does anything.

## Let other people in

The People page, under Settings, shows who may use the hub and what each of them may do. There an owner [invites somebody by a link](#invite-somebody-by-a-link), changes a role and takes a person out. An owner can also [keep a list of who comes in and take requests](#choose-who-comes-in). A request can also add a person by their GitHub login, without a link. The hub keeps the numeric id GitHub gives for a login, so a login that changes hands lets nobody in. The page follows the role: it leaves out what yours does not reach, and says so where you would look for it. These requests need the session of an owner signed in to the page, too.

| Role | May |
| --- | --- |
| `viewer` | See the machines, projects, databases, the record, who may use the hub, where notices go, the names and versions of the [dotfiles](dotfiles.md), what each [setup](#ask-for-a-setup) has and which machines share it, and which agents have a [token](#give-an-agent-a-token-of-its-own) |
| `member` | Also read logs, journals and the Rex Board, deploy, roll back, back up now and restart a service. T3 Code prints its pairing link to its journal, so only an owner reads that one, or the one of `user@<uid>.service`, which holds it too |
| `owner` | Also everything else: add and remove machines, set up projects, databases and backups, write secrets, restore, reboot, update, [sign agent accounts in](manage-machines.md#sign-in-to-an-agent-account), [clear disk space](manage-machines.md#get-disk-space-back), pair, publish, connect Cloudflare, let people in, give agents tokens, choose where notices go, change [setups](setups.md) and give machines what is in them, and read, save and give out [dotfiles](dotfiles.md) |

| Request | What it does |
| --- | --- |
| `GET /api/people` | Lists the people. `login` is `null` for an owner from `HUB_GITHUB_USERS` until GitHub has said it |
| `POST /api/people` with `{"login": "octocat", "role": "member"}` | Adds a person |
| `PUT /api/people/<id>` with `{"role": "viewer"}` | Changes what a person may do |
| `DELETE /api/people/<id>` | Takes a person out, for good until an owner names them again or they take an [invite](#invite-somebody-by-a-link) |

The settings know an owner by id alone, so the hub asks GitHub for the login when somebody opens the list, and shows the id while GitHub does not say it within 2 seconds.

The hub reads the role on every request, so a change counts at the person's next one. A hub always keeps an owner: taking out the last one, or giving them a smaller role, answers 409, also when two owners do it to each other at once. A request the role does not allow answers 403 before the hub asks a machine or changes anything.

A machine trusts the hub, not the person, so a role is only as safe as the hub. What root allowed on the machine with `--ops` holds for every role. Taking a person out does not undo what they already took: a one-time code works until its 10 minutes are up, and a device they paired with T3 Code stays paired until you remove it there. The tokens for [agents](#let-an-agent-read-the-hub) have no role: each may do what it is for. One an owner made goes on working when that owner is taken out, so remove those too.

## Invite somebody by a link

An owner lets somebody in with a link:

1. On the People page, under Settings, type their GitHub login or their email and choose a role.
2. Press **Copy invite link** and send them the link. The hub sends no email.

The page shows the link until you press **Done** or load the page again, and after that nobody can read it. Their row says how long the invite is open. **New link** there makes another link, and the one before stops working. **Withdraw** ends the invite. Once they take it, the page lists them among the people within 15 seconds.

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

The link is `https://hub.example.com/#/invite/<token>`. The token is 32 random bytes, and the hub keeps only its SHA-256. A browser sends no server the part after `#` and leaves it out of the referrer, so the page reads the token there and posts it. The page also takes it off the address at once. The browser still keeps the whole link in its history, so whoever can read that history can use the link until it is taken or its 3 days pass. The GitHub sign-in comes back to an address without it, so the page keeps the token in the tab until the invite is used or cannot be.

A look answers with `login`, `role`, `expiresAt` and `by`, and changes and records nothing. `login` is the account the invite is for. It is `null` when the invite names an email, which the hub does not show to whoever holds the link. `by` is the login of the owner who made it, or `null` while the hub does not know it.

**While an invite for an email is open, anybody with a GitHub account can sign in to the hub as a guest**, whether they hold the link or not, since the hub cannot tell whose email it is. An invite for a login lets only that account in as a guest. A guest can ask `GET /api/login` who they are, look at an invite, take it, [ask to join](#choose-who-comes-in) and sign out. Every other request answers 401. With no invite open that an account may take, its sign-in is refused, so a hub that has invited nobody and takes no requests keeps no session of a stranger. A person who was taken out is a guest too, until their session ends.

An invite that is used, withdrawn, replaced, expired or unknown answers 404 in the same words. One for another account answers 403. The record holds each invite made, withdrawn and taken. Everybody with a role reads it, so of an email it holds the first letter and the domain, as in `f…@example.com`, and of a request it refused no name. It does not hold a look, or a try with a token that opens nothing, and the hub does not count those: nobody can guess 32 random bytes, and a try costs one read.

## Choose who comes in

An owner can let people in without a link for each: by an allow list, and by letting them ask. Nothing in the hub's settings names them. Both are on the People page, under Settings:

- **Who may sign in** is a switch. With **Invited people only**, which a hub starts with, a stranger is turned away. With **Invited people and requests**, anybody with a GitHub account can sign in and ask to join.
- **Asked to join** stands first on the page while somebody waits. Choose what they may do, then press **Accept** or **Say no**. Who waits is also under **Needs a look**, in one row for all of them, once the hub has a machine.
- **Add to list** takes a GitHub login, an email or a domain, with a role. A domain asks you to confirm who that lets in. **Take off** ends a row.

Somebody who may ask sees a field for a note and one button. After that the page says that they wait, that an owner said no, or that this hub takes no requests, and they can sign out. A page left open lets them in within 15 seconds of a yes.

The page asks for these. All but the last need an owner's session.

| Request | What it does |
| --- | --- |
| `GET /api/access` | Gives the switch as `door`, the allow list as `allowed`, and who waits for an answer as `requests` |
| `PUT /api/access` with `{"door": "requests"}` | Lets anybody with a GitHub account ask to join. `"invited"` stops that, and is what a hub starts with |
| `POST /api/access/allowed` with `{"for": "example.com", "role": "member"}` | Adds a row to the allow list. `for` is a GitHub login, an email or a domain. Without `role` it is `viewer` |
| `DELETE /api/access/allowed/<id>` | Takes a row out, and with it whoever is in by it |
| `PUT /api/access/requests/<account id>` with `{"role": "viewer"}` | Lets in somebody who asked |
| `DELETE /api/access/requests/<account id>` | Says no |
| `POST /api/access/ask` with `{"note": "<one line>"}` | Asks to join, for the GitHub account that is signed in and has no role |

### The allow list

- **A GitHub login** makes that account a person at once. The hub looks its numeric id up once and matches by that. Taking the row out takes the person out, and taking the person out takes the row out.
- **An email or a domain** lets somebody in when they sign in, and only by an address GitHub says is verified. An email matches the whole address, and a domain the whole of what comes after `@`: `example.com` lets in nobody at `sub.example.com`. Upper and lower case are the same. An address with a letter outside ASCII matches nothing.
- An email or a domain never makes an owner. Name a login for that.
- The addresses at `users.noreply.github.com` match nothing, since GitHub gives every account one.
- When more than one row matches, an email comes before a domain, and of two alike the greater role counts.
- The hub holds 100 rows at most.

> [!WARNING]
> A domain lets in everybody who can get an address there. Name one your team controls, and never one of a public mail service.

The hub asks GitHub for a person's addresses only while the list has an email or a domain. GitHub then asks them to allow it. The hub holds the addresses against the list and keeps none, so it stores only what an owner typed. When GitHub does not say them, a sign-in that turns on them fails, and nothing changes.

The list is checked at two times:

- **At every request** the hub reads the role of whoever asks. Taking a row out takes out everybody who is in by it, also when an owner has since changed their role, and it counts at their next request. When another row matches them too, they come in by that one at their next sign-in. Whoever an owner made an owner by hand is no longer in by the row, and stays.
- **At every sign-in** the hub looks at the addresses again. Somebody whose address no longer matches the row they came in by is taken out, unless another row matches. Until they sign in again, for 7 days at most, they keep their role, because the hub keeps no way to ask GitHub in between.

Somebody who signed in before the list had a row for them keeps what they had. The row counts once they sign out and sign in again. A role an owner gave by hand is never changed by a row.

Rows stay when the owner who added them is taken out, so look through the list then.

### Requests to join

With `"door": "requests"`, any GitHub account can sign in as a [guest](#invite-somebody-by-a-link), who sees nothing of the hub. A guest can ask to join once, with a note of one line and 200 characters at most, or an empty one. `guest.request` in `GET /api/login` is `"open"` when they may ask, `"sent"` while they wait, `"refused"` after a no, and `"closed"` when the hub takes no requests.

- A request ends after 14 days, and then they can ask again. 50 wait at most, and one more is answered 503.
- After a no, or once an owner took them out, an account cannot ask again, and no email or domain lets it in. That holds until an owner adds the account by its login, or it takes an invite.
- With the switch back at `"invited"`, nobody new can ask or sign in to ask. The requests that wait stay, and an owner can still answer them.
- When two owners answer one request, the first counts and the second is answered 404.

The [record](#see-who-asked-for-what) holds each change to the list and the switch, each request and its answer, and each time somebody came in or was taken out by an email or a domain. Of an email it holds the first letter and the domain, and of a request who asked and never the note. An ask the hub refused is not in it.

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

- **`by`** is a person, or an agent by its [token](#give-an-agent-a-token-of-its-own) as `{"kind": "agent", "id": "3", "name": "Codex on edge-7"}`. A row from before each agent had its own says only `{"kind": "agent"}`.
- **`about`** names a project, a database, a service, a secret or what else the change was for. It never holds a secret's value, a project's source, a one-time code, a pairing link or a line of a dotfile.
- **`outcome`** is `under-way` until the hub has an answer, `done`, `started` when the machine took it and works on it, `refused` when the person's [role](#let-other-people-in), the agent's token or the machine does not allow it, `failed`, or `unknown` when no clear answer came or the hub stopped meanwhile. The machine may have done an `unknown` one.

The hub shows the last 90 days, keeps 10,000 rows at most, and has no request that changes or removes one. Past 10,000 it drops the oldest row of whoever has the most, so nobody can push out the rows of others by asking again and again. They can still push out their own. An agent's token counts as one person. On the Worker the rows and the people you let in are in the Durable Object's own SQLite. On a hub machine they are in `~/.local/state/devbox/hub.sqlite`, which only you can read. While the hub cannot read them, nobody can use the page. What root or `devbox hub cloudflare` does in a terminal does not go through the page, so it is not in there.

## Let an agent read the hub

A coding agent on any machine can ask the hub about the others over [MCP](https://modelcontextprotocol.io): which machines there are, how each is, what a service logged, and which projects run where.

1. Make the agent [a token of its own](#give-an-agent-a-token-of-its-own) on the page. Until the hub has a token, `/mcp` answers 404.
2. Put the token in `DEVBOX_HUB_TOKEN` in the environment the agent starts with, and add the hub to the agent. **Marketplace**, **This hub, for your agents** gives this command with the hub's own address:

```sh
claude mcp add --scope user --transport http devbox https://hub.example.com/mcp --header 'Authorization: Bearer ${DEVBOX_HUB_TOKEN}'
```

Keep the single quotes. Claude Code then saves the variable's name and not the token.

| Tool | What it reads |
| --- | --- |
| `list_machines` | Every machine the token reads, in brief: its state, system, load, CPU, memory, fullest disk, agents and apps |
| `get_machine` | One machine: its disks, updates, services with the failed ones first, how many T3 Code threads wait, run, failed or are idle, the same of the agents outside T3 Code with which each is and its app, what it chose and has installed, its last 5 runs, its outages and the ops it allows |
| `read_journal` | The last lines of one service's journal, 100 unless the agent asks for up to 500 |
| `list_projects` | Every project on them: its machine, source, domains, whether it answers and why not, the names of its secrets, and its last 5 releases |
| `read_project_log` | The last lines of a project's deploy log or its app's own, 100 unless the agent asks for up to 200 |

Services, updates, journals and projects come from [devboxd](daemon.md), so a hub on a machine has none of them. A machine whose `--ops` leaves out `journal` or `project-log` refuses that read.

> [!WARNING]
> Whoever holds a token reads every journal and project log its machines allow, so keep it as you keep a password. A log can hold a secret devboxd could not tell, and text meant to steer an agent. The hub marks those lines as untrusted output, and no mark makes an agent safe from them.

## Let an agent deploy

A token that names projects lets its agent deploy those and roll them back, and no others. An owner chooses them when they [make the token](#give-an-agent-a-token-of-its-own), and can change them later.

> [!WARNING]
> Choose a project only for an agent that may change what your visitors get, and never for one that works on code you do not trust.

| Tool | What it does |
| --- | --- |
| `deploy_project` | Deploys the newest commit of a project's branch, or its image as the registry has it now |
| `roll_back_project` | Goes back to the release before the live one, which the machine keeps, so it needs no build |

Each answers before the release is live. The agent reads the deploy log with `read_project_log` until the outcome is `deployed` or `failed`. Visitors stay on the release before it all the while. The machine's `--ops` must name `deploy`, and `project-log` too for `roll_back_project` and that log.

An agent cannot set up, change or remove a project, or write a secret or read its value. But whoever can push to a project's branch chooses the code it runs, so an agent that can push there and deploy puts its own code live.

## Give an agent a token of its own

An owner makes it on the page, and it works at once.

1. Open **Settings**, **Agent access** and choose **New token**, or make it in the **Marketplace** under **This hub, for your agents**.
2. Name the agent, and choose when its token ends: in 30 days, 90 days or a year, or never. It is 90 days unless you pick another.
3. Choose the machines it reads: all, with those that join later, or up to 50 by name.
4. Choose the projects it may deploy on them, 50 at most. With none it only reads.
5. Copy the token. The page shows it once, with the command that adds the hub to Claude Code.

It opens every [tool that reads](#let-an-agent-read-the-hub), for the machines you chose, so give it to nobody who may not see that. To the agent any other machine is one that does not exist. A log it may read can still name another machine. It [deploys and rolls back](#let-an-agent-deploy) only the projects you chose. The record and each release name the agent.

The page says who made each token and when, when it ends or ended, and when it was last used, to the hour. A token made before the hub kept these reads all machines, has no end date, and its maker is not known.

- **Change** gives a token other machines and projects, from the agent's next request on.
- **Replace** gives the agent a new token with a new end, for one that was lost, leaked or has ended. The one before opens nothing from then on.
- **Remove** ends it.

A token that ended opens nothing, and **Replace** is the only way to use it again. If the hub's clock was set back before the hub saw the end, the token lasts until the clock gets there again. If the clock ran ahead, tokens that ended by it stay ended.

A token knows a machine by its name. One that was renamed is no longer read until an owner chooses its new name, and a new machine that takes the old name is. A removed project stays on a token until an owner takes it out there, and the token may deploy a new one of the same name on that machine.

| Request | What it does |
| --- | --- |
| `GET /api/agent-tokens` | Lists the tokens, and never a token's secret |
| `POST /api/agent-tokens` with `{"name": "Codex on edge-7", "machines": ["edge-7"], "deploys": [{"machine": "edge-7", "project": "web"}], "days": 90}` | Makes a token, and shows it in the answer's `token` |
| `PUT /api/agent-tokens/<id>` with `{"machines": "all", "deploys": []}` | Changes what it reads and deploys |
| `POST /api/agent-tokens/<id>/replace` with `{"days": 365}` | Gives it a new secret and end, and shows the secret in the answer's `token` |
| `DELETE /api/agent-tokens/<id>` | Removes it |

`days` is 30, 90 or 365, or null for no end, and 90 when it is left out. Each token in the list has its `id`, `name`, `machines` and `deploys`, and `ended`, which is true once it opens nothing. `madeBy`, `madeAt`, `endsAt` and `usedAt` are null where there is nothing to say.

The settings `HUB_READ_TOKEN` and `HUB_DEPLOY_TOKEN` open nothing any more, and **Agent access** says so while a hub still has one. Take it out of `~/.config/devbox/hub/env` on a hub machine and restart `devbox-hub.service`, or run `npx wrangler secret delete <NAME>` for the Worker.

## Ask what a repo says

`GET /api/repo?url=https://github.com/example/web` reads a public GitHub repo, as **New project** does. Add `&branch=` for another branch than the default.

```json
{
  "branch": "main",
  "dockerfile": true,
  "port": 3000,
  "env": ["DATABASE_URL"]
}
```

`port` is the first one the last stage of the root's `Dockerfile` exposes, or null. `env` holds the names in `.env.example`, or in `.env.sample`, and never a value. It answers 404 for a private repo, 400 for any other host, 429 when GitHub asks the hub to wait, and 502 when GitHub does not answer.

## Ask for a project's changes

A hub on Cloudflare takes these from a signed-in person and signs each for devboxd. A machine takes only what its [`--ops`](daemon.md#root-ops-a-hub-can-ask-for) names.

| Request | What it does | Answer |
| --- | --- | --- |
| `GET /api/projects` | Lists every machine's projects, each with its `machine` and whether that is `online` | 200 `{"generatedAt", "projects": [...]}` |
| `POST /api/machines/<name>/project` | Sets a project up or changes it, and deploys it | 202 `{"project", "release"}` |
| `DELETE /api/machines/<name>/project?project=<name>` | Removes a project, which can take a minute | 200 `{"removed"}` |
| `POST /api/machines/<name>/deploy` with `{"project": "web"}` | Deploys the newest version. Add `"release": "3"` to go back to the kept one | 202 `{"project", "release"}` |
| `POST /api/machines/<name>/project-secret` with `{"project": "web", "name": "TOKEN", "sealed": "<sealed value>"}` | Writes a secret for the next deploy, or removes it with `null` as `sealed` | 200 `{"project", "name"}` |
| `POST /api/machines/<name>/backup-project` with `{"project": "web"}` | Starts a [backup](projects.md#back-up-its-data) of a project's folders. 409 while one runs, or when nobody set backups up | 202 `{"backingUp"}` |
| `GET /api/machines/<name>/project-log?project=<name>&log=<deploy or app>&lines=<1 to 200>` | Reads a log's last lines, of the release `&release=<id>` names, or else of the newest one for `deploy` and the live one for `app` | 200 `{"project", "release", "log", "lines", "cut"}` |

A project's body names [all its fields](projects.md#set-up-a-project). `source` can also be `{"kind": "image", "image": "ghcr.io/example/web:1"}`:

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

The machine reports each project with what it was last set to, in `spec`, so a change starts from there. `seal` in [`seal.ts`](../packages/machine/src/seal.ts) seals a secret to the project's `sealTo`, and the hub refuses a value in the clear.

## Ask for a setup

A setup is what machines share under one name: lists of agents, apps, tools, skills and accounts, and the [files](dotfiles.md) saved under the same name. The hub keeps it. Only `give` has the hub send a machine something. An agent's token gets none of these requests.

| Request | Who | What it does | Answer |
| --- | --- | --- | --- |
| `GET /api/setups` | Everybody | Lists the setups | 200 `{"setups": [...]}` |
| `POST /api/setups` | An owner | Makes one from the body below | 201 `{"id"}` |
| `PUT /api/setups/<id>` | An owner | Changes what the body names, and leaves the rest | 200, the setup as it is now |
| `GET /api/setups/<id>/changes` | Everybody | Says who changed what, 50 at a time and the newest first. `?before=<before>` gives the ones before them | 200 `{"changes": [...], "before"}` |
| `DELETE /api/setups/<id>` | An owner | Stops sharing. Each machine keeps what it has, and the files keep their versions | 200 `{"id"}` |
| `POST /api/setups/<id>/give` | An owner | Gives machines what the body names, now or [when they are back](#what-waits-for-a-machine) | 202 `{"started", "waits", "refused"}` |
| `DELETE /api/setups/<id>/waits/<wait>` | An owner | Takes back what waits for a machine | 200 `{"id"}`, or 404 once nothing waits |

```json
{
  "name": "Everyday",
  "machines": ["edge-7", "build-2"],
  "things": [
    { "kind": "agent", "id": "claude" },
    { "kind": "skill", "id": "vercel-labs/agent-skills" },
    {
      "kind": "account",
      "id": "claudeAgent:claudeAgent_2",
      "name": "Work",
      "about": "#2563eb"
    }
  ],
  "keeps": [{ "machine": "edge-7", "kind": "tool", "id": "go", "want": "has" }]
}
```

- **`things`** is the list. A `kind` is `agent`, `app`, `tool`, `skill` or `account`. The `id` of an account is its agent's in T3 Code, a colon and its own, and `about` is its color. A thing that was taken off stays in the answer with `"state": "out"`.
- **`keeps`** is what is so on one machine alone: `has` for a thing only that one has, and `not` for one it goes without.
- **A change** has any of `add`, `drop`, `keep`, `join`, `leave` and `name`. `join` and `leave` name machines. `null` as the `want` of a `keep` takes it back. Send only what changes, so that two owners can change two things at once.
- **A machine** is in one setup at most. When it leaves, what was kept for it alone is forgotten. When it joins the hub again under a new name, it stays in its setup under that name, and `/changes` has both as `renamed`. When that name stands in another setup already, it leaves its own, and both setups say so.

A setup holds 64 accounts and 100 skills, 50 machines share one, and a hub has 20 with the dotfiles counted in. A change that does not fit what is there answers 409, and one that names something no machine can have answers 422. Either way nothing is saved, and the answer says why. The [record](#see-who-asked-for-what) names the setup and the ids of what changed, and never the name of an account, since that may be an email.

### What waits for a machine

```json
{
  "machines": ["edge-7", "build-2"],
  "things": [{ "kind": "agent", "id": "codex" }],
  "restart": false
}
```

`give` writes down one press for each machine: which things, who pressed and when. A machine that is on gets its part at once. For the others the press waits for 14 days, and `waits` in `GET /api/setups` lists it. `refused` says why a machine gets nothing, such as one that takes nothing from this hub. When every machine is refused, the answer is 409.

Nothing the hub signed is kept. Each time a machine reports, the hub looks at what waits for it, checks these five things in this order, and signs a new request for what is left:

1. The 14 days are not over, and nobody took the press back.
2. Who pressed is still an owner.
3. The machine still shares the setup, trusts this hub and allows `workspace`.
4. Each thing is still in the setup, is missing on the machine, and is not left out there.
5. The machine does nothing else now.

- **One request at a time.** The hub writes down that it sends before it does, so two reports at once, or a hub that starts again in between, send nothing twice. When no answer came, it waits until the request can no longer be used and looks at what the machine has.
- **No restart.** `"restart": true` counts only for a machine that takes its part at once. A press that waited never restarts T3 Code. What needs a restart stays in the list with the `state` `needs-restart` until somebody presses again.
- **Two tries.** When two tries in a row change nothing, the `state` is `stopped` and `trouble` has the machine's own words.
- **A press by somebody who is no owner any more** stands still as `no-owner`. Another owner can press for the same things, and the newest press stands for them.

20 presses wait for one machine at most. The record has a `give` row for the press, and a `given` row under the same person once the machine has it, with `waited` in milliseconds.

## Ask for a database

These work as a project's requests do. `host.databases` in `GET /api/machines` says how each database stands.

| Request | What it does | Answer |
| --- | --- | --- |
| `POST /api/machines/<name>/database` | [Makes](databases.md#make-one) a database, [updates](databases.md#update-it) one, or [connects](databases.md#connect-a-project) a project to one or disconnects it | 202 `{"database"}` |
| `POST /api/machines/<name>/backup-database` | [Dumps](databases.md#back-it-up) one now, or [restores](databases.md#bring-it-back) a dump into a new one | 202 `{"database"}` |
| `DELETE /api/machines/<name>/database?database=<name>` | [Removes](databases.md#remove-it) one, and leaves its volume | 200 `{"removed"}` |

## Ask for a machine's service

| Request | What it does |
| --- | --- |
| `POST /api/machines/<name>/restart-unit` with `{"unit": "<name>.service"}` | [Restarts](daemon.md#what-a-restart-does) a service |
| `GET /api/machines/<name>/journal?unit=<name>.service&lines=<1 to 500>` | Reads its journal |
| `GET /api/machines/<name>/connections` | Tells [what the machine talks to](daemon.md#what-the-machine-talks-to). Only an owner may ask, and an agent has no tool for it. The Topology page asks each machine at most once a minute while it is seen, and with more than 8 machines, those it knows only from Tailscale aside, just the one that is picked |
| `POST /api/machines/<name>/updates` | Installs security updates |
| `POST /api/machines/<name>/reboot` | Reboots the machine |
