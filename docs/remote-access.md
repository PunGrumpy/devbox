# Reach T3 Code from another device

T3 Code can answer over Tailscale, through your own Cloudflare Tunnel, or through T3 Connect. This page sets up each, and links a machine to the agents on your computer.

## Keep T3 on the tailnet only

By default T3 listens on every interface, including a cloud's private network. To make it reachable only over [Tailscale](https://tailscale.com), listen on the machine's Tailscale address:

```sh
devbox up --host "$(tailscale ip -4)"
```

`devbox up` and `devbox serve` pass `--host` to `t3 serve`. `devbox up` also probes that address, not `127.0.0.1`, to see whether T3 answers, and a changed `--host` restarts `devbox serve`. Under [T3's own service](machine.md#t3s-own-service) `--host` sets only where the hub and spoke listen; run `t3 up --lan` for T3 to listen beyond loopback. `--host 0.0.0.0` or `::` listens on every interface. Run `devbox up` after Tailscale is up, because T3 cannot bind an address the machine does not have yet.

## Reach T3 without Tailscale

A phone without Tailscale can reach T3 through your own [Cloudflare Tunnel](https://developers.cloudflare.com/tunnel/). T3 keeps listening on the Tailscale address, and Tailscale keeps working. You need a domain on Cloudflare. The T3 sign-in page becomes public, so do not do this on a machine that must stay private.

With a [hub](hub.md#see-your-machines) that holds a Cloudflare login, press **Publish** on the machine's card. The machine's spoke must trust the hub. The hub makes the WAF rule below, a tunnel named `devbox-<name>`, its route to the machine's Tailscale address, and a DNS record for `t3-<name>.<your domain>`, then signs a `tunnel` request to the spoke with the tunnel's token and that address. The spoke saves the token to `~/.config/cloudflared/token`, readable by you alone, and runs `devbox up` again with the flags the machine was set up with, plus `--tunnel` and `--public-url https://t3-<name>.<your domain>`. **Unpublish** sends `untunnel`, which deletes the token and runs `devbox up` without either flag, and then the hub deletes what it made at Cloudflare.

`devbox up --tunnel` puts `cloudflared` at `~/.local/bin/cloudflared` with mise, and keeps the `cloudflared-t3.service` unit below running. It fails when `~/.config/cloudflared/token` is missing. It only checks that the token is there, and never reads or prints it. `devbox up` records the flag, so the tunnel stays on through updates, and a later `devbox up` without `--tunnel` removes the unit. With `--host` and `--public-url` together, the proxy that gives T3 its public host listens on `--host`, so the tunnel and Tailscale reach T3 at the same address.

On a machine without a hub, set it up by hand. `devbox up --tunnel` does steps 2, 4 and 6 for you.

1. Create a tunnel in the Cloudflare dashboard, and copy its token. Do not add a route yet.
2. Put `cloudflared` at `~/.local/bin/cloudflared`: run `mise use -g cloudflared`, then `ln -sfn "$(mise which cloudflared)" ~/.local/bin/cloudflared`.
3. Save the token to `~/.config/cloudflared/token` with mode 600.
4. Write `~/.config/systemd/user/cloudflared-t3.service`:

   ```ini
   [Unit]
   Description=Cloudflare Tunnel for T3 Code

   [Service]
   ExecStart=%h/.local/bin/cloudflared tunnel --no-autoupdate run --token-file %h/.config/cloudflared/token
   Restart=always
   RestartSec=5

   [Install]
   WantedBy=default.target
   ```

5. Add a WAF custom rule that blocks `/mcp` and `/oauth/mcp` on the hostname. T3 matches `/mcp` without regard to case, so compare in lower case:

   ```text
   (http.host eq "t3.example.com" and (starts_with(lower(http.request.uri.path), "/mcp") or starts_with(lower(http.request.uri.path), "/oauth/mcp")))
   ```

6. Start the tunnel: `systemctl --user daemon-reload`, then `systemctl --user enable --now cloudflared-t3`. To keep it running after you log out, run `sudo loginctl enable-linger "$USER"` once.
7. Add a published application route from the hostname to `http://<tailscale ip>:3773`. T3 is public from this step.
8. Pair each device with its own code: `devbox pair --label iphone --url https://t3.example.com`. For a machine that the app already has, paste the pairing URL into **Add route**.

Use one tunnel and one hostname for each machine. T3 answers at the root of its origin, so a path cannot select a machine. Cloudflare's free certificate covers `t3-2.example.com` but not `2.t3.example.com`. Do not put Cloudflare Access or a challenge on the hostname, because the T3 app sends no Access headers.

`devbox link` needs `/mcp`, so keep linking machines over Tailscale. `t3 auth session revoke` on a Mac or PC session also ends that device's other sessions, so pair it again after you use the command.

## Turn on T3 Connect

T3 Connect reaches a machine through T3's relay, with no Tailscale and no domain of your own. It opens only under `t3code.service`, so first run `devbox up` without `--public-url` (see [T3's own service](machine.md#t3s-own-service)). Then turn it on once:

```sh
t3 connect   # the same as t3 up --connect
```

It signs you in to T3 Connect. Over SSH or without a terminal it prints a URL and a code to enter on any device, and `--headless` does that anywhere. `t3 connect unlink` turns it off and keeps the sign-in. `t3 connect logout` turns it off and forgets the sign-in.

To check it, `t3 status --json` should show `"connect": { "enabled": true, "revoked": false }`. `t3 connect status` then checks from outside that the tunnel is up, and its last line reads:

```text
✓ Other devices can reach this machine · Tunnel connected · 4 connections · QUIC
```

## Link a machine

So agents on a computer can work on a machine, link it as a T3 environment there. Run this on each computer you use T3 from, with the machines' SSH hosts:

```sh
devbox link edge-7 edge-8
```

It runs `devbox pair --json` on each machine over SSH, then `t3 environment link` here, so nothing asks for a pairing code. Links last 30 days, and running it again renews them. `--access` picks what agents here may do there (default `full-access`), and `--t3` the `t3` binary here.

That link is for agents. The T3 Code app keeps its own list, so `--app` also sends each machine to the app here. On macOS and Linux it opens a `t3code://` link that the app asks you to confirm. From WSL the Windows app ignores those links, so it copies each pairing URL to the clipboard and waits for Enter while you paste it in Settings → Connections → Add environment.

`devbox pair [--label <name>] [--url <origin>] [--json]` prints the machine's T3 URL and a one-time pairing token that lasts 15 minutes. `--json` prints `{"url", "token"}`. The URL is `--url` when you pass it, for example the hostname of a [tunnel](#reach-t3-without-tailscale). Without it, the URL is `--public-url` when the machine has one. Otherwise, on a machine on Tailscale, it is `http://<MagicDNS name>:<port>`, because `t3 environment link` refuses plain http to anything but a Tailscale address. With neither it is `http://<hostname>:<port>`.
