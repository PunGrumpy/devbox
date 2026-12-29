import { afterEach, describe, expect, test } from "bun:test";

import { hubJoinFile } from "@devbox/daemon/dial.ts";
import { HALF_MS } from "@devbox/daemon/workspace.ts";
import { Report } from "@devbox/machine/fleet.ts";
import { fingerprint, publicKeyOf } from "@devbox/machine/signed.ts";
import type { SpokeAnswer } from "@devbox/machine/vitals.ts";
import { Effect, Option, Schema } from "effect";

import { freePort } from "../src/machine/proxy.ts";
import { machineToSignInOn } from "./support/agent-sign-in.ts";
import type { FakeAccount } from "./support/agent-sign-in.ts";
import { clockAt } from "./support/clock.ts";
import { write } from "./support/files.ts";
import type { FakeSocket } from "./support/host.ts";
import { dashedHubKey } from "./support/keys.ts";
import { poll, start } from "./support/run.ts";
import { ask, KEY, readAnswer, running, startSpoke } from "./support/spoke.ts";
import { T3_AT } from "./support/t3.ts";

const HUB = "https://hub.example.com";

const OTHER_KEY = publicKeyOf(dashedHubKey());

const ORG = "0f1e2d3c-made-up-organisation";

const WORK = {
  id: "claude_work",
  driver: "claudeAgent",
  isSeen: true,
  org: ORG,
  who: "work@example.com",
} satisfies FakeAccount;

const HOME = {
  ...WORK,
  id: "claude_home",
  who: "home@example.com",
} satisfies FakeAccount;

const PRIVATE = [ORG, WORK.who, HOME.who, "@example.com"];

const stops: (() => Promise<void>)[] = [];

afterEach(async () => {
  await Promise.all(
    stops.splice(0).map(async (stop) => {
      await stop();
    })
  );
});

type Told = Pick<SpokeAnswer, "accounts" | "copying">;

const tagsOf = ({ accounts = [] }: Told) =>
  accounts.flatMap(({ same }) => (same === undefined ? [] : [same]));

const untilTagged: (
  base: string,
  tries?: number
) => Promise<SpokeAnswer> = async (base, tries = 200) => {
  const answer = await readAnswer(base);

  if (tagsOf(answer).length === answer.accounts?.length) {
    return answer;
  }

  if (tries === 0) {
    throw new Error("the spoke never tagged its accounts");
  }

  await Bun.sleep(20);

  return await untilTagged(base, tries - 1);
};

describe("a spoke that a hub asks over HTTP", () => {
  test("tags its accounts for the one hub it trusts, and names no email and no organisation", async () => {
    const m = machineToSignInOn([WORK, HOME]);
    const { base, spoke } = await running(m);
    stops.push(spoke.stop);

    const answer = await untilTagged(base);
    const tags = tagsOf(answer);
    expect(new Set(tags).size).toBe(2);
    expect(answer.copying?.sameFor).toBe(fingerprint(KEY));

    const response = await fetch(`${base}/api/spoke`);
    const text = await response.text();
    expect(text).toContain(tags[0] ?? "none");

    const heard = text + spoke.err() + spoke.out() + JSON.stringify(m.calls);
    expect(PRIVATE.filter((each) => heard.includes(each))).toEqual([]);

    const logged = spoke.err() + spoke.out();
    expect(tags.filter((tag) => logged.includes(tag))).toEqual([]);
  });

  test("that trusts two keys tags for the one that asked it for something, and for none before", async () => {
    const m = machineToSignInOn([WORK, HOME]);
    const keys = [OTHER_KEY, KEY].map((key) => `--trust=${key}`);
    const { base, spoke } = await startSpoke(m, ...keys);
    stops.push(spoke.stop);

    await readAnswer(base);
    const before = await readAnswer(base);
    expect(tagsOf(before)).toEqual([]);
    expect(before.copying?.sameFor).toBeUndefined();

    await ask(base, "sign-in", { act: "look", name: WORK.id });
    const { copying } = await untilTagged(base);
    expect(copying?.sameFor).toBe(fingerprint(KEY));
  });
});

const reportsOn = ({ sent }: FakeSocket) =>
  sent.flatMap((frame) =>
    Option.toArray(Schema.decodeUnknownOption(Report)(frame))
  );

test("a spoke that dials its hub tags the accounts in its report", async () => {
  const m = machineToSignInOn([WORK, HOME]);
  write(hubJoinFile(m.home), "made-up-join-token-0123456789\n");
  m.onDial = (socket) => {
    socket.open();
  };

  const time = clockAt(Date.parse(T3_AT));
  const port = await Effect.runPromise(freePort);

  const spoke = start(
    { HOME: m.home },
    ["spoke", "--port", String(port), `--trust=${KEY}`, "--hub-url", HUB],
    { machine: m, clock: time.clock }
  );

  stops.push(spoke.stop);

  const told = await poll(
    () => {
      const found = m.sockets
        .flatMap(reportsOn)
        .find((report) => tagsOf(report).length === 2);

      time.skip(HALF_MS);

      return found;
    },
    200,
    20
  );

  expect(new Set(tagsOf(told ?? {})).size).toBe(2);
  expect(told?.copying?.sameFor).toBe(fingerprint(KEY));

  const sent = m.sockets.flatMap((socket) => socket.sent).join("\n");
  expect(PRIVATE.filter((each) => sent.includes(each))).toEqual([]);
});
