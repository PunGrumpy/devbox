# Get notices from the hub

The hub can send a webhook when a machine goes offline, runs short of room or needs you, or when a project of yours goes down. This page says what it sends, and how to check that a notice is real.

## What the hub sends

To hear when a machine goes offline, set `DEVBOX_HUB_NOTIFY` to one webhook URL in the hub's environment. A change is sent once it has held for two checks, so one missed answer is not news. Discord gets `{"content": "edge-7 went offline"}`, Slack gets `{"text": ...}`, and any other address, such as an [ntfy](https://ntfy.sh) topic, gets the sentence as plain text. While a machine stays offline, the hub says so again every 30 minutes, as in `edge-7 has been offline for 30 minutes`, and stops once it is back. A send that gets no 2xx answer in 10 seconds is tried twice more, 1 and then 2 seconds later. The address is never logged.

The same webhook hears about the programs in [Rex](apps.md#rex-server) terminals on every machine. When one starts waiting for you, it gets `claude on edge-3 is waiting for you`. When one fails, it gets `deploy on edge-7 failed`. The name is the app Rex reports, or the program's file name when Rex reports none. Each change is sent once, so a program that stays blocked is not mentioned again until it has moved on and comes back. The first time the hub reads a machine's Rex, including right after the hub starts with no saved state, it only takes note. A Rex that does not answer for a while keeps what the hub knew, so it does not repeat itself when Rex answers again. These notices carry a `devbox-kind: program` header, so a receiver can tell them from machine notices, which carry none. Their body, signature, id and retries work as above. Set `DEVBOX_HUB_NOTIFY_REX=0` to hear only about machines.

It also hears when a machine runs short of room, at the levels the page colours. A disk is told about at 80% and again at 95%, once it has held there for two checks, as in `The disk on edge-7 is 81% full`. Every disk the machine's devboxd reports is followed on its own, so a second disk that fills is told about even where the first already was, and a machine with more than one names the disk: `The disk at /home/example on edge-7 is 95% full`. A machine with one disk reads as above. A read only filesystem, such as a mounted image or a snap, is left out: it is full the moment it is mounted and nothing empties it. A network share counts like any other disk. Memory and load swing with the work, so each is told about only once it has stayed high: `Memory on edge-7 has been 95% full or more for 10 minutes`, and `edge-7 has had more work than cores for 15 minutes`. Each is said once. A reading must fall 5 points under its line to leave it, so one that sits on the line is not said again, and when it is back the webhook gets `The disk on edge-7 is back to 74%`. A machine that stops reporting keeps what was said about it, and a disk that has not been mounted for an hour is forgotten. CPU and network are never told about: a busy CPU is the machine doing its work, and load already says when that work outgrows the cores. These notices carry a `devbox-kind: usage` header.

It also hears when a service devbox keeps running is crash looping. Each machine's spoke reports how many times systemd has restarted devbox's own units, `t3code.service`, `orca-serve.service`, `rex.service` and `capy-dock.service`. A unit that restarts 3 times within 15 checks is told about once, as in `t3code.service on edge-7 has restarted 3 times in 15 minutes`, and stays under **Needs attention** on the page. Once it has gone 15 checks without a restart, the webhook gets `t3code.service on edge-7 has stopped restarting`. The first check of a unit only takes note, and a count that goes down, after a manual start or a reboot, starts the count again. A machine that stops reporting keeps what was said about it. These notices carry a `devbox-kind: unit` header.

It also hears when a machine's [backups](backup.md) fail or stop. It gets `The last backup on edge-7 failed` as soon as a run fails, and `No backup on edge-7 has worked for 2 days` once none has worked for 48 hours. That second notice waits for an hour of checks, so a machine that was off for days has time to make up its backup. Backups that are set up and have never worked count from when the hub first saw them. Trouble is told about once, however many nights it lasts, and stays under **Needs attention** on the page. When a backup works, the webhook gets `Backups on edge-7 work again`. A machine that is offline does not go stale. These notices carry a `devbox-kind: backup` header.

The hub on Cloudflare also hears about your [projects](projects.md#know-when-it-is-down). When one fails two of its machine's checks in a row, it gets `web on edge-7 stopped answering: nothing answers on port 3000`, and once it has answered for 5 minutes, `web on edge-7 answers again`. One that comes and goes is so said once. The reason is in the hub's own words, and is left out when the hub does not know it. When a release fails, it gets `Release 5 of web on edge-7 failed, and visitors stay on release 4`, or `and no release is live` where there is none. It gets `The last backup of web on edge-7 failed` when a [backup of its folders](projects.md#back-up-its-data) fails, `No backup of web on edge-7 has worked for 2 days` once none has worked for 48 hours, and `Backups of web on edge-7 work again` once one works. Each is said once. The first time the hub sees a project, it only takes note of a release that had failed. A machine that is offline keeps what was said about its projects. These notices carry a `devbox-kind: project` header.

The hub on Cloudflare also says when it cannot save what it checks: `The hub cannot save its checks. The page still shows which machines are up, but their history has stopped, and no other notice comes until it can save again.` It keeps checking and keeps answering the page, so machines still read as up or down, but their bars, charts and outages stand still, and no notice about a machine goes out until a check saves again. This is said once, and again only after a day of checks has gone through since. A change that begins and ends while saving fails is never said. These notices carry a `devbox-kind: unsaved` header. Without a webhook, only the Worker's log says so.

## Send notices to more places

An owner can also add places to the hub itself, with no setting to change and no restart. The settings above stay as they are, and both are sent to, the settings' webhook first.

On the hub page, open **Integrations** and pick **Slack**, **Discord**, **ntfy** or **Other webhook**. The field says where that service gives you an address. Paste it, choose what the place hears about, and press **Send a test and save**: the hub saves the address only once the test has arrived. The same page then shows when the last notice arrived, with **Send test**, **Change** and **Remove**. When it did not arrive, the page says why and offers **Replace address** first. A place the last notice did not reach stands first on **Integrations** and under **Needs a look**, with the reason. The settings' webhook is listed under the service it goes to, as one the page cannot change.

The page uses these requests, which need an owner's session, all but the first.

| Request | What it does |
| --- | --- |
| `GET /api/notice-places` | Lists each `places` entry, never with its address. `canSave` is false on a hub that takes no address yet, for want of `HUB_STORE_KEY` |
| `POST /api/notice-places` with `{"name": "Team chat", "address": "https://hooks.slack.com/services/...", "kinds": ["machines", "projects"]}` | Sends a test there, and saves the place once it arrives |
| `PUT /api/notice-places/<id>` with `{"name", "kinds"}` | Changes its name and what it hears about. With an `address`, sends a test to that one first |
| `POST /api/notice-places/<id>/test` | Sends a test, and gives the place back with how it went |
| `DELETE /api/notice-places/<id>` | Removes it |

A place hears only about the `kinds` it has: `machines`, `projects`, `backups`, `usage` for disk, memory and load, `services` for ones that keep restarting, and `programs` in Rex terminals. Every place hears that the hub cannot save its checks. A hub keeps 20 places at most.

```json
{
  "id": "1",
  "name": "Team chat",
  "service": "slack",
  "host": "hooks.slack.com",
  "kinds": ["machines", "projects"],
  "addedBy": "octocat",
  "addedAt": "2026-12-27T09:00:00.000Z",
  "last": { "at": "2026-12-27T10:12:00.000Z", "trouble": null }
}
```

`service` is `slack`, `discord`, `ntfy` or `webhook`. `last` is the latest send, and `trouble` says in a sentence why it did not arrive. A place is added, or gets another address, only once a test has arrived there. When it does not, the request answers 422 and saves nothing. `POST /api/notice-places/<id>/test` answers 200 either way, and saves how it went.

An address lets anyone who has it post there, so the hub gives none back. The hub on Cloudflare seals each with `HUB_STORE_KEY`, and takes none until that is set. When the key changes, each place says its address has to be put in again. A hub on a machine keeps them in `~/.local/state/devbox/hub.sqlite`, which only its owner reads. These notices are not signed.

## Check that a notice came from the hub

Set `DEVBOX_HUB_NOTIFY_SECRET` beside `DEVBOX_HUB_NOTIFY` and every notice is signed the way [Standard Webhooks](https://www.standardwebhooks.com) signs, so any of its libraries can check it. The secret is base64, with or without the `whsec_` prefix those libraries write. Make one with `echo "whsec_$(openssl rand -base64 32)"`. The body stays what it was. Three headers come with it:

- `webhook-id` names the notice, as in `msg_3f…`. A retry carries the same id, so drop a notice whose id you have seen.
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

Without the secret, a notice goes out with none of these headers, as before. A secret that is not base64 stops every notice, and the hub says so without printing it.
