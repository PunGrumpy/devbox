# Reach T3 Code from another device

Pick one way for each machine:

| Way | You need | Who can reach the sign-in page |
| --- | --- | --- |
| [Tailscale](#keep-t3-on-the-tailnet-only) | Tailscale on each device | Your tailnet |
| [T3 Connect](#turn-on-t3-connect) | A T3 account | Through T3's relay |
| [Cloudflare Tunnel](#reach-t3-without-tailscale) | A domain on Cloudflare | Anyone |

## Keep T3 on the tailnet only

By default T3 Code can listen on every interface, a cloud's private network too. To make it reachable only over [Tailscale](https://tailscale.com), run this once Tailscale is up:

```sh
devbox up --host "$(tailscale ip -4)"
```

Under [T3's own service](machine.md#t3s-own-service), `--host` sets only where the hub and the spoke listen. T3 Code listens on loopback there, and on every interface after `t3 up --lan`.

## Reach T3 without Tailscale

A phone without Tailscale can reach T3 Code through your own [Cloudflare Tunnel](https://developers.cloudflare.com/tunnel/). Tailscale keeps working beside it.

> [!WARNING]
> The T3 Code sign-in page becomes public, so do not do this on a machine that must stay private.

With a hub, [publish the machine from its page](cloudflare.md#publish-a-machine-from-the-hub). Then pair each device, as in step 6 below.

Without a hub, set it up by hand:

1. Create a tunnel in the Cloudflare dashboard, and copy its token. Do not add a route yet.
2. Save the token to `~/.config/cloudflared/token` with mode 600.
3. Run `devbox up --tunnel --public-url https://t3.example.com`. It installs `cloudflared` and keeps this `cloudflared-t3.service` running. `devbox up --public-url none` takes both back.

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

4. Add a WAF custom rule that blocks `/mcp` and `/oauth/mcp` on the hostname. T3 Code matches `/mcp` without regard to case, so compare in lower case:

   ```text
   (http.host eq "t3.example.com" and (starts_with(lower(http.request.uri.path), "/mcp") or starts_with(lower(http.request.uri.path), "/oauth/mcp")))
   ```

5. Add a published application route from the hostname to `http://<tailscale ip>:3773`. T3 Code is public from this step.
6. Pair each device with its own code: `devbox pair --label iphone --url https://t3.example.com`. For a machine that the app already has, paste the pairing URL into **Add route**.

Use one tunnel and one hostname for each machine. Cloudflare's free certificate covers `t3-2.example.com` but not `2.t3.example.com`. Do not put Cloudflare Access or a challenge on the hostname, because the T3 Code app cannot pass them.

## Turn on T3 Connect

T3 Connect reaches a machine through T3's relay, with no Tailscale and no domain of your own. It needs [T3's own service](machine.md#t3s-own-service), so on a machine that has a public address, first run `devbox up --public-url none`. That removes a Cloudflare Tunnel devbox runs there too. Then turn it on once:

```sh
t3 connect
```

It signs you in. Over SSH it prints a URL and a code to enter on any device. `t3 connect status` checks from outside that it works. `t3 connect unlink` turns it off, and `t3 connect logout` forgets the sign-in too.

## Link a machine

So agents on a computer can work on a machine, link it as a T3 environment there. Run this on each computer you use T3 Code from, with the machines' SSH hosts:

```sh
devbox link edge-7 edge-8
```

It asks for no pairing code. Links last 30 days, and running it again renews them. `--access` picks what agents here may do there, `full-access` by default. It needs the machine's `/mcp`, so link over Tailscale and not through a tunnel.

That link is for agents. The T3 Code app keeps its own list, and `--app` adds each machine to the app here too. On macOS and Linux the app asks you to confirm. From WSL the command copies each pairing URL to the clipboard and waits for Enter while you paste it in the Windows app, under Settings → Connections → Add environment.

`devbox pair` prints a machine's T3 Code URL and a one-time token that lasts 15 minutes. `--url` names another origin, such as a tunnel's hostname, and `--json` prints `{"url", "token"}`.

`t3 auth session revoke` on a Mac or PC session also ends that device's other sessions, so pair it again after you use the command.
