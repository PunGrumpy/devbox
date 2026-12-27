# Use devbox with Cloudflare

The hub can run as a Cloudflare Worker, and either kind of hub can publish a machine through a Cloudflare Tunnel.

## Run the hub on Cloudflare Workers

The hub can also run as a Cloudflare Worker with one Durable Object, so no machine has to stay up to be the hub. Workers Static Assets serve the page from `apps/hub/out`. Each machine's spoke dials out to the Worker and holds one WebSocket, so nothing on the tailnet has to be reachable from outside. `wrangler.jsonc` at the root of this checkout describes the Worker. Its Durable Object is SQLite-backed, where a key and its value hold 8 MB together. The hub keeps the clock hour it is in under one key, beside the machines it remembers and what it has announced. Each hour of checks that has finished gets a row of its own, in a ring of 24, and each day of the month a row in a ring of 31, so nothing has to be cleaned up and nothing grows without end. A fleet of 240 machines on a tailnet of 300 devices keeps its largest value under 700 kB, about a twelfth of the limit. One name with a character outside Latin-1 doubles that, since the storage then takes two bytes for each character. A check writes about 2 rows, and the next alarm and the table of devices about 5 more a minute.

A fleet that size needs Workers Paid, as it did before: the inventory and the workspace half each machine sends every minute are a row each, some 21 million a month for 240 machines, where the Paid plan includes 50 million and the Free plan allows 100,000 a day.

Workers Builds deploys it on every merge to `main`. Set the project up once in the Cloudflare dashboard:

- Project name `devbox`, the `name` in `wrangler.jsonc`. Root directory blank, which is the root of the repo. `bun.lock` makes the build use Bun.
- Build command `bun run build`. Deploy command `npx wrangler deploy`.
- Build watch paths: `apps/hub/*`, `packages/*`, `wrangler.jsonc`, `package.json`, `bun.lock`.
- Leave Cloudflare Access off. Spokes reach `/api/spoke` and `/api/enroll/take` without it.

Then set the Worker's secrets, under **Settings** > **Variables and Secrets** or with `npx wrangler secret put`:

- `HUB_KEY` is the Ed25519 private key the hub signs Update and Pair with, in PEM. To keep every spoke that trusts a hub machine's key, give it that machine's key file: `npx wrangler secret put HUB_KEY < ~/.local/state/devbox/hub-key`. For a new key, run `openssl genpkey -algorithm ed25519 | npx wrangler secret put HUB_KEY`. The Worker never logs the key and never answers with it. `/api/machines` serves the public half in `key`. Without `HUB_KEY`, `key` is `null` and Update and Pair answer 503.
- `HUB_STORE_KEY` seals the hub's Cloudflare login and the addresses of [places notices go](notices.md#send-notices-to-more-places) where the Worker keeps them, with AES-256-GCM under a key derived from this secret. Give it 32 or more random characters: `openssl rand -base64 32 | npx wrangler secret put HUB_STORE_KEY`. Without it, saving either answers 503. A new value cannot open what the old one sealed, so paste the API token and each address again after you change it. It is not `HUB_KEY`, so a new signing key keeps the login and a new store key keeps every spoke's trust.
- `HUB_URL`, `GITHUB_CLIENT_ID`, `GITHUB_CLIENT_SECRET` and `HUB_GITHUB_USERS` are how the page [signs in with GitHub](hub.md#sign-in-with-github). Without them the Worker still takes machines, but nobody can sign in to its page. `HUB_GITHUB_USERS` names the hub's first owners. The Worker keeps its people in its Durable Object, so it needs that secret no more once it has an owner, and removing an id from it takes nobody out. The callback URL is `https://hub.example.com/api/auth/callback/github` with the Worker's own address. A Preview needs its own OAuth app, since its address differs.
- `HUB_READ_TOKEN` is optional, and lets an agent [read the hub over MCP](hub.md#let-an-agent-read-the-hub).
- `HUB_DEPLOY_TOKEN` is optional, and lets an agent [deploy the projects you set up](hub.md#let-an-agent-deploy) too. Give it a value other than `HUB_READ_TOKEN`'s.
- `DEVBOX_HUB_NOTIFY` is optional, the same [webhook](notices.md#what-the-hub-sends) as on a hub machine, and so is `DEVBOX_HUB_NOTIFY_SECRET`, which signs what it is sent. `DEVBOX_HUB_NOTIFY_REX=0` turns off the notices about programs in Rex terminals. The Worker keeps what it knows about them in its Durable Object between samples, as it does for machines.

Workers Builds also builds every other branch as a Preview, with `npx wrangler preview`. A Preview gets its own Durable Object, so it never reads or writes production's machines, history or Cloudflare login. It gets none of production's secrets either. Until you give Previews their own, nobody can sign in to a Preview's page. Set them once for all new Previews with `npx wrangler preview base-config secret put <NAME>`, or for one branch with `npx wrangler preview secret put <NAME> --name <branch>`. Use values that differ from production's, above all a different `HUB_KEY`. A Preview runs a branch's code before anyone has reviewed it, and that code can read every secret the Preview holds. With production's `HUB_KEY` it could sign Update and Pair that every production spoke accepts.

To join a machine, select **New machine**, **A machine I code on** on the Worker's page, type the machine's name, choose what it gets, and select **Make a command**. The page asks `POST /api/enroll {"name": "edge-7"}` for a one-time code and shows the command:

```sh
devbox up --spoke --trust=<hub key> --hub-url https://hub.example.com --join <code>
```

Run it on that machine with the flags you set it up with. The code works once, for ten minutes. `devbox up` trades it for a join token, which it keeps in `~/.config/devbox/hub-join`, readable by you alone. Run again with the same code, it keeps that token. The token goes only to the hub that gave it, so `--hub-url` with another hub needs a new code from that hub. The spoke then sends a report each minute over its socket. The Worker answers each report it keeps with `{"kind":"heard"}`, and the spoke sends how long that answer took in its next report, as `hubMs`, which the page shows as the machine's latency. An older spoke ignores the answer and sends no time. The spoke also pings the Worker each minute. When a socket that answered before answers nothing for two pings in a row, as after a network change, the spoke dials again, within three minutes or so. Making a code for the same name again and joining with it stops the token the machine held before. The Worker keeps every machine it has heard from until you remove it. One that sends no report for 150 seconds shows on the page as offline, with when the Worker last heard from it, and counts as offline in its history and its notices.

A report lists every device on the machine's tailnet, so on a large tailnet it is longer than any other frame. The Worker reads one up to 256 KiB and keeps the devices it lists in one table of its own, which every machine's reports share. A device nobody has listed for 150 seconds leaves the page, as a machine that stops reporting does, and its state can be up to 30 seconds old, since the table keeps an entry that long before it takes a newer one. A machine running `devbox spoke` on a tailnet of more than about 95 devices shows no runs, because the spoke itself drops them to fit the frame it would send an older hub; devboxd sends its runs in a frame of its own and is not affected.

Update and Pair go over the machine's socket, with the same steps and checks as over HTTP. The hub asks for a challenge, the spoke answers with a nonce, and the hub sends the request signed with its key. The page gets 409 when the machine has no socket open or does not trust the hub's key, or when the spoke says a `devbox up` already runs or was never recorded, 502 when the spoke refuses for another reason or its socket closes first, and 504 when it does not answer in time. A machine that was sent the signed request and never answered may have acted on it, and the reply says so. A signed request is taken once, so a copy of it does nothing. Pressing again signs a new one, which the machine does again.

**Publish** and **Unpublish** work on the Worker as on a hub machine, with two differences. The Worker takes an API token only: paste one under **Integrations**, **Cloudflare** on its page. "Login with Cloudflare" waits for Cloudflare on the hub machine's loopback, so it works with `devbox hub` alone. And the tunnel sends `t3-<name>.<your domain>` to the T3 Code address the machine's spoke reports, since cloudflared runs on the machine and reaches T3 Code from there. On a tailnet that address is the machine's MagicDNS name, so the machine needs MagicDNS on. The Worker hands the tunnel to the spoke over its socket, signed like Update and Pair, and runs one publish or unpublish at a time.

## Sign the hub in to Cloudflare

The hub can publish a machine through a Cloudflare Tunnel. It needs a Cloudflare login for that, either an API token or "Login with Cloudflare" through an OAuth client of your own. Either way the login lands in `~/.local/state/devbox/cloudflare.json`, readable by you alone, and a new login replaces the one before it. No token is ever printed or logged. When the login sees more than one account or zone, devbox names them and asks for `--account <id>` or `--zone <domain>`.

The API token is the proven way. Make a token with Account › Cloudflare Tunnel › Edit, Zone › Zone › Read, Zone › DNS › Edit and Zone › Zone WAF › Edit, and paste it under **Integrations**, **Cloudflare** on the hub page. When the token sees more than one account or zone, the page asks which, and you paste the token again with your choice. The page keeps the token nowhere. At a terminal, give it on stdin only:

```sh
devbox hub cloudflare token < cloudflare-token
```

Both check the token with Cloudflare before they save it.

The page sends `PUT /api/cloudflare` with `{"token": "...", "account": "<id>", "zone": "<domain>"}`, the last two only when the token sees more than one. Like every request that changes something, it needs a login and a page on the hub's own site. It answers 200 with `{"zone": "example.com", "kind": "token"}`, 409 with `{"error": ..., "accounts": [{"id", "name"}]}` or `"zones"` when it needs a choice, 502 with what Cloudflare said when it refuses the token, and 400 for any other body. It reads 2 KB of the body at most. `DELETE /api/cloudflare` forgets the login and answers 204. `/api/machines` names the zone and the kind of login in `cloudflare`, or `null`, as soon as either changes.

The OAuth way follows Cloudflare's documentation and has not been run against a real Cloudflare account yet. To use it, create a client once in the Cloudflare dashboard under **Manage Account** > **OAuth clients**:

- Grant types: `authorization_code` and `refresh_token`.
- Token authentication method: `none`. The hub uses PKCE, so the client has no secret.
- Redirect URL: `http://127.0.0.1:3783/callback`, exactly.
- Scopes: `zone.read`, `dns.write`, `argotunnel.write`, `zone-waf.write` and `offline_access`.

A new client is private, which is all the hub needs, since only members of your account sign in with it. Then, on the hub machine:

```sh
devbox hub cloudflare login --client-id <client id>
```

It prints an address. Open it in a browser on the hub machine and select **Authorize**. From another computer, forward the port first with `ssh -L 3783:127.0.0.1:3783 <hub machine>` and open the address there. The command listens on `127.0.0.1:3783` only, takes the one answer Cloudflare sends back, checks that its `state` matches, and trades the code for tokens with a PKCE verifier that never leaves the hub. It waits five minutes.

The hub renews an OAuth login with its refresh token when it needs Cloudflare and the access token has less than five minutes left, and saves the new tokens. Two requests that need it at once renew it once. If Cloudflare refuses a renewal, for example after you revoke the hub under **Manage OAuth authorizations** in your profile, the publish fails with a 502 that says to sign in again.

`devbox hub cloudflare status` says `token` or `oauth`, the zone and the account, and never a token. `devbox hub cloudflare logout`, or **Disconnect** on the page, deletes the file. Machines that are public stay public, but the hub can no longer publish or unpublish them until it has a login again.

## Publish a machine from the hub

The hub can do the steps of [Reach T3 without Tailscale](remote-access.md#reach-t3-without-tailscale) for you, once it is [signed in to Cloudflare](#sign-the-hub-in-to-cloudflare).

Each machine gets one tunnel and one hostname, `t3-<name>.<zone>`, the name in lower case with anything but letters and digits turned into `-`. `POST /api/machines/<name>/tunnel` publishes a machine whose spoke trusts the hub, and answers 202 with `{"url": "https://t3-edge-7.example.com"}`. In this order, it adds the WAF rule that blocks `/mcp` and `/oauth/mcp` on the hostname, so the hostname never answers without it. When that rule is there but turned off at Cloudflare, publishing stops before anything is made and answers 409: turn the rule on, or delete it and publish again, and devbox makes a new one. Then it makes a tunnel named `devbox-<name>`, routes the hostname to `http://<Tailscale IP>:3773`, and adds a proxied CNAME. Last, it hands the tunnel's token to the spoke in a signed `do: "tunnel"` request. The spoke runs `devbox up --tunnel` again. Each step first looks for what an earlier run made, so a publish that stopped half way is asked again. A 502 names the step that failed and what Cloudflare said. When the spoke's answer to that last request is lost, the machine may be public, so the 502 says so and the page shows it as public until you unpublish it.

`DELETE /api/machines/<name>/tunnel` asks the spoke to stop the tunnel. Then it deletes the CNAME, the tunnel and the WAF rule, and answers 204. When one of those steps fails, the page goes on showing the machine as public, so **Unpublish** can finish it. The hub records what it made in `~/.local/state/devbox/tunnels.json`, which holds no token. It changes or deletes only what it made: a WAF rule whose `ref` is `devbox-t3-<name>`, a remotely managed tunnel named `devbox-<name>`, and a DNS record with its comment or one pointing at that tunnel. If the hostname already has a record that devbox did not make, it refuses with 409 and makes nothing. It also refuses two machines whose names give the same hostname, and a `DELETE` for one of them when the hostname is the other's. Two spellings that differ only in case are one machine, so a machine published as `edge-7` that joins again as `Edge-7` still shows as public and is unpublished like any other. One publish or unpublish runs at a time.

A tunnel can outlast what its machine's page can do: a publish stops half way, a machine is forgotten, offline or has another name, or its spoke does not take the unpublish. So `/api/machines` lists every hostname the hub made in `tunnels`, as `{"name": "edge-7", "url": "https://t3-edge-7.example.com"}`, from the start of a publish until the last piece is deleted. The page shows the same list under **Integrations**, **Cloudflare**, each with **Unpublish at Cloudflare only**, and that button is also on the page of a public machine that takes nothing from this hub. While a listed hostname has no public machine to its name, or the hub has no Cloudflare login, every page says that it may still answer. The button calls `DELETE /api/cloudflare/tunnels/<name>`, which deletes the CNAME, the tunnel and the WAF rule without asking the machine, and answers 204. It needs a Cloudflare login for the zone the hostname is in. A 502 names the step that failed, and the hostname stays listed, so asking again finishes it. The machine is not told: its `cloudflared` keeps trying a tunnel that is gone, until you publish the machine again or run `devbox up` on it with your flags, without `--tunnel` and `--public-url`.
