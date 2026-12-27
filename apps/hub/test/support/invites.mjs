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
import {
  requestInvite,
  requestInvites,
  requestLook,
  requestTake,
  requestWithdrawal,
} from "../../lib/invites.ts";

const database = databaseOver(memorySql());

const { people } = membersIn(
  database,
  githubSettings("https://hub.example.com")
);

const { ask } = machineOver({ people, record: recordIn(database) });

const as =
  (caller) =>
  async (url, { body, method = "GET" } = {}) => {
    const reply = await ask(method, url, { caller, body: body ?? "" });

    return new Response(String(reply.body), { status: reply.status });
  };

const owner = as(SIGNED_IN);
const nobody = as(SIGNED_OUT);
const guest = as(guestOf({ id: "7", login: "made-up-friend" }));

const tokenIn = ({ value }) => value.link.split("#/invite/")[1];

const made = await requestInvite("friend@example.com", "member", owner);
const token = tokenIn(made);
const listed = await requestInvites(owner);
const look = await requestLook(token, nobody);
const signedOut = await requestTake(token, nobody);
const has = await requestTake(token, owner);
const taken = await requestTake(token, guest);
const used = await requestLook(token, nobody);
const second = await requestInvite("other@example.com", "viewer", owner);
const withdrawn = await requestWithdrawal(second.value, owner);

process.stdout.write(
  JSON.stringify({
    has,
    listed,
    look,
    signedOut,
    taken,
    used,
    dead: await requestLook(tokenIn(second), nobody),
    left: await requestInvites(owner),
    withdrawn: withdrawn.ok,
  })
);
