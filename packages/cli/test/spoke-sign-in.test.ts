import { afterEach, describe, expect, test } from "bun:test";

import { NO_SIGN_IN } from "@devbox/machine/sign-in.ts";
import type { SignInState } from "@devbox/machine/sign-in.ts";
import { newNonce, signRequest } from "@devbox/machine/signed.ts";
import type { Fields } from "@devbox/machine/signed.ts";

import {
  CLAUDE_LINK,
  GOOD_CODE,
  leftIn,
  machineToSignInOn,
  stillRuns,
} from "./support/agent-sign-in.ts";
import type { FakeAccount } from "./support/agent-sign-in.ts";
import { dashedHubKey } from "./support/keys.ts";
import { poll } from "./support/run.ts";
import { ask, readAnswer, running, send } from "./support/spoke.ts";

const WORK = {
  id: "claude_work",
  driver: "claudeAgent",
} satisfies FakeAccount;

const start = { act: "start", name: WORK.id } satisfies Fields;

const stops: (() => Promise<void>)[] = [];

afterEach(async () => {
  await Promise.all(
    stops.splice(0).map(async (stop) => {
      await stop();
    })
  );
});

const spokeWith = async (...accounts: readonly FakeAccount[]) => {
  const m = machineToSignInOn(accounts);
  const { base, spoke } = await running(m);
  stops.push(spoke.stop);

  return { base, m, spoke };
};

const asks = async (base: string, fields: Fields) => {
  const response = await ask(base, "sign-in", fields);

  return { body: await response.json(), status: response.status };
};

const told = (signIn: Partial<SignInState>) => ({
  body: { signIn },
  status: 200,
});

describe("a sign-in a trusted hub signed", () => {
  test("goes from its link to the report that says the account is signed in", async () => {
    const { base, m, spoke } = await spokeWith(WORK);
    const before = await readAnswer(base);
    expect(before.copying).toEqual({ off: [], signsIn: true, unlisted: 0 });
    expect(before.accounts).toMatchObject([{ id: WORK.id, signedIn: false }]);

    expect(await asks(base, start)).toMatchObject(
      told({ at: "waiting", link: CLAUDE_LINK })
    );
    expect(
      await asks(base, { act: "code", name: WORK.id, token: GOOD_CODE })
    ).toEqual(told({ at: "signed-in" }));

    const { accounts } = await readAnswer(base);
    expect(accounts).toMatchObject([{ id: WORK.id, signedIn: true }]);
    expect(JSON.stringify(accounts)).not.toContain("agent-accounts");
    expect(spoke.err()).toContain("the hub asked to sign the agent account");
    expect(spoke.err()).not.toContain("made-up-code");
    expect(JSON.stringify(m.calls)).not.toContain("made-up-code");
  });

  test("ends with the spoke, and nothing waits for the next one", async () => {
    const { base, m, spoke } = await spokeWith(WORK);
    await asks(base, start);
    expect(stillRuns(m, WORK)).toBe(true);

    await spoke.stop();
    expect(
      await poll(() => (stillRuns(m, WORK) ? undefined : true), 100, 30)
    ).toBe(true);

    const next = await running(m);
    stops.push(next.spoke.stop);
    expect(await asks(next.base, { act: "look", name: WORK.id })).toEqual({
      body: { error: NO_SIGN_IN },
      status: 404,
    });
  });

  test("from a hub this machine does not trust starts nothing", async () => {
    const { base, m } = await spokeWith(WORK);

    const { status } = await send(
      base,
      signRequest(dashedHubKey(), new Date(), newNonce(), "sign-in", start)
    );

    expect(status).toBe(403);
    expect(leftIn(m, WORK, "ran")).toBeNull();
  });
});
