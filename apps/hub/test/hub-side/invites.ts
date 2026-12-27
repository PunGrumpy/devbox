import { z } from "zod";

import type { Caller } from "../../../../packages/cli/src/hub/login.ts";
import { membersIn } from "../../../../packages/cli/src/hub/people.ts";
import { recordIn } from "../../../../packages/cli/src/hub/record.ts";
import {
  guestOf,
  SIGNED_IN,
  SIGNED_OUT,
} from "../../../../packages/cli/test/support/callers.ts";
import { machineOver } from "../../../../packages/cli/test/support/devboxd.ts";
import { githubSettings } from "../../../../packages/cli/test/support/github.ts";
import {
  databaseOver,
  memorySql,
} from "../../../../packages/cli/test/support/record.ts";
import type { FetchLike } from "../../lib/auth.ts";
import {
  requestInvite,
  requestInvites,
  requestLook,
  requestTake,
  requestWithdrawal,
} from "../../lib/invites.ts";
import type { Role } from "../../lib/roles.ts";

const database = databaseOver(memorySql());

const { people } = membersIn(
  database,
  githubSettings("https://hub.example.com")
);

const { ask } = machineOver({ people, record: recordIn(database) });

const bodySchema = z.string().default("");

const as = (caller: Caller) =>
  (async (url, init) => {
    const reply = await ask(init?.method ?? "GET", url, {
      caller,
      body: bodySchema.parse(init?.body),
    });

    return new Response(String(reply.body), { status: reply.status });
  }) satisfies FetchLike;

const owner = as(SIGNED_IN);
const nobody = as(SIGNED_OUT);
const guest = as(guestOf({ id: "7", login: "made-up-friend" }));

const inviteFor = async (invited: string, role: Role) => {
  const answer = await requestInvite(invited, role, owner);

  if (!answer.ok) {
    throw new Error(answer.message);
  }

  const { link, ...invite } = answer.value;

  return { invite, token: link.split("#/invite/")[1] ?? "" };
};

const { token } = await inviteFor("friend@example.com", "member");
const listed = await requestInvites(owner);
const look = await requestLook(token, nobody);
const signedOut = await requestTake(token, nobody);
const has = await requestTake(token, owner);
const taken = await requestTake(token, guest);
const used = await requestLook(token, nobody);
const second = await inviteFor("other@example.com", "viewer");
const withdrawn = await requestWithdrawal(second.invite, owner);

process.stdout.write(
  JSON.stringify({
    has,
    listed,
    look,
    signedOut,
    taken,
    used,
    dead: await requestLook(second.token, nobody),
    left: await requestInvites(owner),
    withdrawn: withdrawn.ok,
  })
);
