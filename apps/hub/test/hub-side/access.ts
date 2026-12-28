import { z } from "zod";

import type { Caller } from "../../../../packages/cli/src/hub/login.ts";
import { membersIn } from "../../../../packages/cli/src/hub/people.ts";
import { recordIn } from "../../../../packages/cli/src/hub/record.ts";
import {
  guestOf,
  SIGNED_IN,
} from "../../../../packages/cli/test/support/callers.ts";
import { machineOver } from "../../../../packages/cli/test/support/devboxd.ts";
import { githubSettings } from "../../../../packages/cli/test/support/github.ts";
import {
  databaseOver,
  memorySql,
} from "../../../../packages/cli/test/support/record.ts";
import {
  allowedIn,
  requestAccepting,
  requestAccess,
  requestAllowing,
  requestDisallowing,
  requestDoor,
  requestJoining,
  requestRefusing,
} from "../../lib/access.ts";
import type { FetchLike } from "../../lib/auth.ts";

const { notes, typed } = z
  .object({ notes: z.array(z.string()), typed: z.array(z.string()) })
  .parse(await Bun.stdin.json());

const bodySchema = z.string().nullish();

const hub = () => {
  const database = databaseOver(memorySql());

  const { people } = membersIn(
    database,
    githubSettings("https://hub.example.com")
  );

  const { ask } = machineOver({ people, record: recordIn(database) });

  const as = (caller: Caller) =>
    (async (url, init) => {
      const reply = await ask(init?.method ?? "GET", url, {
        caller,
        body: bodySchema.parse(init?.body) ?? "",
      });

      return new Response(String(reply.body), { status: reply.status });
    }) satisfies FetchLike;

  return {
    guest: (id: string) => as(guestOf({ id, login: `made-up-${id}` })),
    owner: as(SIGNED_IN),
    standing: (id: string) => people.standingOf(id),
  };
};

const { guest, owner, standing } = hub();

const read = async () => {
  const access = await requestAccess(owner);

  if (!access.ok) {
    throw new Error(access.message);
  }

  return access.value;
};

const first = await read();
const closed = await requestJoining("Let me in", guest("7"));
const door = await requestDoor("requests", owner);
const sent = await requestJoining(" Jo\nfrom the web team ", guest("7"));
const twice = await requestJoining("", guest("7"));

await requestJoining("", guest("8"));

const asked = await read();
const [jo, sam] = asked.requests;

if (jo === undefined || sam === undefined) {
  throw new Error("The hub holds no request.");
}

const accepted = await requestAccepting(jo, "member", owner);
const late = await requestRefusing(jo, owner);
const refused = await requestRefusing(sam, owner);
const added = await requestAllowing({ for: "example.com" }, "member", owner);
const again = await requestAllowing({ for: "example.com" }, "viewer", owner);
const { allowed } = await read();
const [row] = allowed;

if (row === undefined) {
  throw new Error("The hub holds no row.");
}

const takenOff = await requestDisallowing(row, owner);

const HTTP_BAD_REQUEST = 400;

const readBy = async (text: string) => {
  const reply = await hub().owner("/api/access/allowed", {
    body: JSON.stringify({ for: text, role: "viewer" }),
    method: "POST",
  });

  return reply.status !== HTTP_BAD_REQUEST;
};

process.stdout.write(
  JSON.stringify({
    accepted,
    added,
    again,
    allowed,
    asked,
    closed,
    door,
    first,
    late,
    refused,
    sent,
    takenOff,
    twice,
    last: await read(),
    named: await Promise.all(
      typed.map(async (text) => {
        const named = allowedIn(text);

        return {
          text,
          isRead: await readBy(named?.for ?? text.trim()),
          kind: named?.kind ?? null,
        };
      })
    ),
    noted: await Promise.all(
      notes.map(async (note) => {
        const { guest: stranger, owner: asOwner } = hub();

        await requestDoor("requests", asOwner);

        const { ok } = await requestJoining(note, stranger("9"));

        return { note, ok };
      })
    ),
    standing: standing("8"),
  })
);
