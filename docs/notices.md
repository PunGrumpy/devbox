# Get notices from the hub

The hub can send a notice when a machine goes offline, runs short of room or needs you, or when a project of yours goes down.

## Send notices to more places

On the hub page, as an owner:

1. Open **Marketplace**, pick **Slack**, **Discord**, **ntfy** or **Webhook**, and choose **Connect**. The field says where that service gives you an address.
2. Paste the address, and choose what the place hears about.
3. Press **Send a test and save**. The hub saves the address only once the test has arrived.

A place the last notice did not reach stands first under **Marketplace**, **Installed**, with the reason and **Replace address**. A hub keeps 20 places at most.

An address lets anyone who has it post there, so the hub never shows it again. On Cloudflare the hub seals each with [`HUB_STORE_KEY`](cloudflare.md#run-the-hub-on-cloudflare-workers), and takes none until that is set. A hub on a machine keeps them in `~/.local/state/devbox/hub.sqlite`. These notices are not signed.

### Or set one webhook

Set `DEVBOX_HUB_NOTIFY` to a webhook URL in the hub's environment. That is a secret on the Worker, or a line in `~/.config/devbox/hub/env` on a [hub machine](hub.md#see-your-machines). It hears everything in the table below, and the page can only show it. `DEVBOX_HUB_NOTIFY_REX=0` turns off the notices about programs in Rex terminals. This is the one webhook the hub can [sign](#check-that-a-notice-came-from-the-hub).

## What the hub sends

| Kind | When | Such as |
| --- | --- | --- |
| `machines` | A machine changes, once that has held for two checks. While it is offline, again every 30 minutes | `edge-7 went offline`, `edge-7 has been offline for 30 minutes`, `edge-7 is back online`, `T3 Code stopped answering on edge-7` |
| `projects` | A [project](projects.md#know-when-it-is-down) fails two checks in a row, or has answered for 5 minutes since. A release fails | `web on edge-7 stopped answering: nothing answers on port 3000`, `Release 5 of web on edge-7 failed, and visitors stay on release 4` |
| `backups` | A backup fails, or none has worked for 48 hours | `The last backup on edge-7 failed`, `No backup of web on edge-7 has worked for 2 days` |
| `usage` | A disk reaches 80%, and again 95%. Memory stays 95% full for 10 minutes. A machine has more work than cores for 15 minutes | `The disk on edge-7 is 81% full`, `Memory on edge-7 has been 95% full or more for 10 minutes` |
| `services` | A service devbox keeps running restarts 3 times within 15 checks | `t3code.service on edge-7 has restarted 3 times in 15 minutes` |
| `programs` | A program in a [Rex](apps.md#rex-server) terminal starts waiting for you, or fails | `claude on edge-3 is waiting for you`, `deploy on edge-7 failed` |

An agent that waits for you in T3 Code, herdr or any other app but Rex sends no notice. The hub's page counts it beside **Factory**.

Any other trouble than an offline machine is told about once, however long it lasts. The hub also says when a machine, a project, a disk, a service or a backup is well again. It checks every minute. Only a hub on Cloudflare hears about projects.

A hub on Cloudflare also tells every place when it cannot save its checks. The page still shows which machines are up then, but no other notice comes until it can save again.

Discord gets `{"content": "..."}`, Slack gets `{"text": "..."}`, and any other address gets the sentence as plain text. A send with no 2xx answer in 10 seconds is tried twice more. Every notice but those about machines names its kind in a `devbox-kind` header: `project`, `backup`, `usage`, `unit`, `program` or `unsaved`.

## Check that a notice came from the hub

Set `DEVBOX_HUB_NOTIFY_SECRET` beside `DEVBOX_HUB_NOTIFY`, and every notice to that webhook is signed the way [Standard Webhooks](https://www.standardwebhooks.com) signs, so any of its libraries can check it. Make a secret with `echo "whsec_$(openssl rand -base64 32)"`. One that is not base64 stops every notice, and the hub says so without printing it.

- `webhook-id` names the notice. A retry carries the same id, so drop a notice whose id you have seen.
- `webhook-timestamp` is when this attempt was sent, in Unix seconds. Refuse one more than five minutes from your clock.
- `webhook-signature` is `v1,` and then the base64 HMAC-SHA256 of `<id>.<timestamp>.<body>`, keyed with the secret's bytes after base64 decoding. The body is the exact bytes received, before any parsing.

In Node or Bun:

```ts
import { createHmac, timingSafeEqual } from "node:crypto";

const verify = (secret: string, headers: Headers, body: string) => {
  const key = Buffer.from(secret.replace(/^whsec_/, ""), "base64");
  const id = headers.get("webhook-id");
  const timestamp = headers.get("webhook-timestamp");
  const expected = createHmac("sha256", key)
    .update(`${id}.${timestamp}.${body}`)
    .digest();
  const fresh = Math.abs(Date.now() / 1000 - Number(timestamp)) < 300;

  return (
    fresh &&
    (headers.get("webhook-signature") ?? "").split(" ").some((entry) => {
      const given = Buffer.from(entry.replace(/^v1,/, ""), "base64");
      return (
        entry.startsWith("v1,") &&
        given.length === expected.length &&
        timingSafeEqual(given, expected)
      );
    })
  );
};
```

## Ask for a notice place

These need an owner's session, all but the first.

| Request | What it does |
| --- | --- |
| `GET /api/notice-places` | Lists the `places`, never with an address. `canSave` is false until the hub has its `HUB_STORE_KEY` |
| `POST /api/notice-places` with `{"name": "Team chat", "address": "https://hooks.slack.com/services/...", "kinds": ["machines", "projects"]}` | Sends a test there, and saves the place once it arrives |
| `PUT /api/notice-places/<id>` with `{"name", "kinds"}` | Changes its name and what it hears about. With an `address`, sends a test to that one first |
| `POST /api/notice-places/<id>/test` | Sends a test, and gives the place back with how it went |
| `DELETE /api/notice-places/<id>` | Removes it |

`kinds` are the ones in [the table above](#what-the-hub-sends). When a test does not arrive, `POST` and `PUT` answer 422 and save nothing. A `name` is no address and holds no `/`, since everyone who uses the hub sees it. A place's `last` says when it was last sent to, and `trouble` in it why that did not arrive.
