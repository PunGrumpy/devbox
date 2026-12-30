# Use devbox with Cloudflare

The hub can run as a Cloudflare Worker, and either kind of hub can publish a machine through a Cloudflare Tunnel.

## Run the hub on Cloudflare Workers

No machine has to stay up to be this hub, and it is the one that deploys [projects](projects.md) and runs [databases](databases.md). You need a Cloudflare account, a GitHub account, and a fork of this repo.

1. In the Cloudflare dashboard, connect your fork to a new Worker, which Workers Builds then deploys on every push to `main`:

   | Setting        | Value                                    |
   | -------------- | ---------------------------------------- |
   | Project name   | `devbox`, the `name` in `wrangler.jsonc` |
   | Root directory | blank                                    |
   | Build command  | `bun run build`                          |
   | Deploy command | `npx wrangler deploy`                    |

   Set the build watch paths to `apps/hub/*`, `packages/*`, `wrangler.jsonc`, `package.json` and `bun.lock`, so a push that changes nothing else deploys nothing. Leave Cloudflare Access off, since machines reach the Worker without it.

2. [Make a GitHub OAuth app](hub.md#sign-in-with-github) for the Worker's address.
3. Give the Worker these secrets, under **Settings** > **Variables and Secrets** or with `npx wrangler secret put <NAME>`. Run these commands in a checkout of your fork, after `npx wrangler login`:

   | Secret | Value |
   | --- | --- |
   | `HUB_KEY` | The key the hub signs its requests with: `openssl genpkey -algorithm ed25519 \| npx wrangler secret put HUB_KEY` |
   | `HUB_STORE_KEY` | The key that seals what the hub keeps for you: `openssl rand -base64 32 \| npx wrangler secret put HUB_STORE_KEY` |
   | `HUB_URL` | The Worker's address, such as `https://hub.example.com` |
   | `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` | From the OAuth app |
   | `HUB_GITHUB_USERS` | The numeric ids of the hub's [first owners](hub.md#sign-in-with-github). A hub that has an owner needs it no more |

4. Open the Worker's address, sign in, and select **New machine**. For a server that runs projects, go on with [Run the daemon as root](daemon.md#install-the-daemon-as-root). For a machine you code on, go on [below](#join-a-machine-you-code-on).

These secrets are optional:

| Secret | What it does |
| --- | --- |
| `DEVBOX_HUB_NOTIFY`, `DEVBOX_HUB_NOTIFY_SECRET`, `DEVBOX_HUB_NOTIFY_REX` | Send [notices](notices.md#what-the-hub-sends) to a webhook |

To move from a hub on a machine and keep the machines that trust it, give the Worker that hub's key: `npx wrangler secret put HUB_KEY < ~/.local/state/devbox/hub-key`.

A new `HUB_STORE_KEY` cannot open what the old one sealed, so paste the Cloudflare token and each [notice address](notices.md#send-notices-to-more-places) again after you change it. Your [dotfiles](dotfiles.md) do not open either: remove each set and save it again. A machine that has one still holds its files, in `<data>/.config/devbox/dotfiles/versions`.

> [!WARNING]
> Workers Builds also builds every other branch as a Preview, which has machines and history of its own and none of your secrets. A Preview runs a branch's code before anyone has reviewed it, and that code can read every secret you give it. Give Previews none of your real hub's values. With its `HUB_KEY`, a branch could sign requests your machines accept.

To sign in to a Preview, give Previews secrets of their own with `npx wrangler preview base-config secret put <NAME>`, and an OAuth app of their own, since their address differs.

### Join a machine you code on

The hub then keeps [the names and descriptions of all skills on that machine](manage-machines.md#the-list-of-its-skills), also of your private ones, and [the titles of its threads](manage-machines.md#vitals-updates-and-pairing).

1. Select **New machine**, **A machine I code on** on the Worker's page.
2. Type the machine's name, choose what it gets and what the hub may ask root for there, and select **Make the command**. The hub starts with all the page offers but `reboot`.
3. Run the command on the machine within ten minutes. On one that `devbox up` has set up before, tick every agent, app, tool and skill it should keep, T3 Code too. The command names all four lists, and it [asks](machine.md#what-stays-when-you-run-it-again) before it takes off what you left out. The other flags stay as they are:

```sh
DEVBOX_JOIN=<code> devbox up --spoke --trust=<hub key> --hub-url https://hub.example.com --ops project,deploy,journal,workspace
```

`devbox up` [asks whether to install `devboxd`](machine.md#what-runs-as-root), which runs as root and lets the hub see and run the whole machine. T3 Code and the agents run as you either way. On a no, or where devboxd cannot run, such as [on a Mac](machine.md#what-a-mac-does-not-have), [`devbox spoke`](manage-machines.md#vitals-updates-and-pairing) reports to the hub instead, as you.

The code is traded for a join token, which devboxd keeps in `/var/lib/devbox/hub-join` and the spoke in `~/.config/devbox/hub-join`. The machine then holds a WebSocket to the Worker and reports each minute, so nothing on your tailnet has to be reachable from outside. A new code for the same name stops the token the machine held before.

### What the Worker keeps

The Worker's Durable Object keeps the machines it has heard from until you remove them, their history of the last 24 hours, and a month of their usage. A machine that sends no report for 150 seconds shows as offline.

A spoke's report lists every device on its tailnet but phones, tablets and TVs: its name, addresses and system, and whether it is online. The Worker keeps that list. A device no machine has listed for 150 seconds leaves the page.

The Worker also keeps the last thing each machine said of [your threads, other agents and agent accounts](manage-machines.md#vitals-updates-and-pairing), with the titles. Removing the machine removes them. A machine that runs `devbox spoke` sends as many threads and agents as fit its report, and one that runs `devboxd` sends up to 50 of each.

It keeps [the list of each machine's skills](manage-machines.md#the-list-of-its-skills) too, until the machine is removed. The list has the name and the description of every skill, also of your private ones. That is one more row written each time the skills change, and none while they stay as they are.

Each machine writes about two rows a minute. The Free plan allows 100,000 a day, so a fleet of dozens of machines needs Workers Paid.

## Sign the hub in to Cloudflare

The hub needs a Cloudflare login to publish a machine, and a domain on Cloudflare.

1. Make an API token with these permissions: Account › Cloudflare Tunnel › Edit, Zone › Zone › Read, Zone › DNS › Edit and Zone › Zone WAF › Edit.
2. Open **Marketplace**, **Cloudflare** on the hub page, choose **Connect Cloudflare** and paste it. When it sees more than one account or zone, choose one and paste the token again.

The hub checks the token with Cloudflare before it saves it, and never prints it. **Disconnect** forgets it. Machines that are public then stay public, and the hub cannot unpublish them until it has a login again.

On a hub machine you can use a terminal instead:

```sh
devbox hub cloudflare token < cloudflare-token   # --account <id> or --zone <domain> when it sees more than one
devbox hub cloudflare status
devbox hub cloudflare logout
```

The login is in `~/.local/state/devbox/cloudflare.json`, readable by you alone.

### Sign in with an OAuth client instead

This works with a hub on a machine alone. It follows Cloudflare's documentation and has not been run against a real Cloudflare account, so prefer the API token.

1. In the Cloudflare dashboard, under **Manage Account** > **OAuth clients**, create a client with the grant types `authorization_code` and `refresh_token`, the token authentication method `none`, the redirect URL `http://127.0.0.1:3783/callback`, and the scopes `zone.read`, `dns.write`, `argotunnel.write`, `zone-waf.write` and `offline_access`.
2. On the hub machine, run `devbox hub cloudflare login --client-id <client id>`.
3. Open the address it prints in a browser there within five minutes, and select **Authorize**. From another computer, forward the port first with `ssh -L 3783:127.0.0.1:3783 <hub machine>`.

If you revoke the hub at Cloudflare, the next publish fails and says to sign in again.

## Publish a machine from the hub

Publishing puts a machine's T3 Code on the internet at `https://t3-<name>.<your domain>`, so a phone without Tailscale reaches it. Its sign-in page becomes public, so do not do this on a machine that must stay private.

On the machine's page, open the menu at the top and select **Publish**. The machine must [trust the hub](manage-machines.md#vitals-updates-and-pairing), and the hub must be [signed in to Cloudflare](#sign-the-hub-in-to-cloudflare). On a tailnet, a hub on Cloudflare also needs the machine's MagicDNS on.

The hub makes these at Cloudflare, in this order, so the hostname never answers without the rule:

1. A WAF rule that blocks `/mcp` and `/oauth/mcp` on the hostname. When the rule is there but turned off, publishing stops. Turn it on, or delete it and publish again.
2. A tunnel named `devbox-<name>`, with a route to the machine's T3 Code.
3. A DNS record for the hostname. When it already has one that devbox did not make, publishing stops.

Then the machine runs `devbox up` with `--tunnel` and `--public-url`. A publish that stopped halfway goes on when you ask again. When the machine did not answer in time, it may be public all the same, so unpublish it if it should not be.

**Unpublish** stops the tunnel on the machine and deletes the three at Cloudflare. The hub changes or deletes only what it made. When a step fails, the page goes on showing the machine as public, so you can press it again.

> [!IMPORTANT]
> A tunnel can outlast its machine on the hub, such as when a publish stopped halfway or the machine is offline. The page lists every address the hub made under **Marketplace**, **Cloudflare**. **Unpublish at Cloudflare only** takes one down without asking the machine.

After that, the machine keeps trying a tunnel that is gone, until you publish it again or run `devbox up --public-url none` on it.

### Requests

| Request | What it does | Answer |
| --- | --- | --- |
| `PUT /api/cloudflare` with `{"token", "account", "zone"}` | Saves a token. `account` and `zone` are for one that sees more than one | 200 `{"zone", "kind"}`, or 409 with the `accounts` or `zones` to choose from |
| `DELETE /api/cloudflare` | Forgets the login | 204 |
| `POST /api/machines/<name>/tunnel` | Publishes a machine | 202 `{"url"}` |
| `DELETE /api/machines/<name>/tunnel` | Unpublishes it | 204 |
| `DELETE /api/cloudflare/tunnels/<name>` | Deletes its address at Cloudflare, without asking the machine | 204 |

A 502 names the step that failed and what Cloudflare said. `/api/machines` lists every hostname the hub made in `tunnels`, and the zone and kind of login in `cloudflare`.
