import { describe, expect, spyOn, test } from "bun:test";
import { setImmediate as settled } from "node:timers/promises";

import {
  requestAction,
  requestApply,
  requestConnect,
  requestEnroll,
} from "@/lib/actions";
import { requestGitHubSignIn, requestSignInWay } from "@/lib/auth";
import type { FetchLike } from "@/lib/auth";
import { requestBoard } from "@/lib/board";
import { requestInstall, requestLog } from "@/lib/install";
import { requestJournal, requestRestart } from "@/lib/ops";
import { WAIT_MS } from "@/lib/wait";

const silent: FetchLike = async (_url, init) => {
  const { promise } = Promise.withResolvers<Response>();

  if (init?.signal instanceof AbortSignal) {
    throw new DOMException("The operation timed out.", "TimeoutError");
  }

  return await promise;
};

const cutShort = (status: number) =>
  (() =>
    new Response(
      new ReadableStream({
        start: (body) => {
          body.error(
            new DOMException("The operation timed out.", "TimeoutError")
          );
        },
      }),
      { status }
    )) satisfies FetchLike;

const afterItsTime = async <Answer>(
  ask: (request: FetchLike) => Promise<Answer>
) => {
  const asked = ask(silent);
  await settled();

  return await Promise.race([asked, Promise.resolve("still waiting")]);
};

const SPEC = { agents: [], apps: [], skills: [], tools: [] };

const INSTALL = {
  ...SPEC,
  host: "edge-9.example.com",
  installer: "edge-7",
  jump: null,
  name: "edge-9",
  port: 22,
  user: "ada",
};

const RUN =
  "The hub did not answer in time, and edge-7 may have acted on the request. Activity on its page shows whether a run started.";

const AGAIN = "The hub did not answer in time. Try again.";

describe("a hub that says nothing until the page gives up", () => {
  test.each([
    ["update", RUN],
    ["publish", RUN],
    ["unpublish", RUN],
    [
      "remove",
      "The hub did not answer in time, and edge-7 may have left this hub. Try again to make sure.",
    ],
    [
      "reboot",
      "The hub did not answer in time, and edge-7 may be rebooting. It shows as offline until it is back.",
    ],
    [
      "updates",
      "The hub did not answer in time, and edge-7 may have started its security updates. The journal of devbox-updates.service on it shows whether it did.",
    ],
    [
      "forget",
      "The hub did not answer in time, and it may have forgotten edge-7. Try again to make sure.",
    ],
    [
      "take-down",
      "The hub did not answer in time, and it may have taken down the address of edge-7. Try again to make sure.",
    ],
    ["pair", AGAIN],
  ] as const)(
    "ends a press of %s, which says what may have happened",
    async (action, message) => {
      expect(
        await afterItsTime(
          async (request) => await requestAction(action, "edge-7", request)
        )
      ).toEqual({ message, ok: false, run: null, signedOut: false, url: null });
    }
  );

  test.each<
    readonly [
      string,
      (request: FetchLike) => Promise<{ readonly ok: boolean }>,
      string,
    ]
  >([
    ["Apply", async (r) => await requestApply("edge-7", SPEC, r), RUN],
    ["Install over ssh", async (r) => await requestInstall(INSTALL, r), RUN],
    [
      "Restart on a unit",
      async (r) => await requestRestart("edge-7", "ssh.service", r),
      "The hub did not answer in time, and edge-7 may have restarted the unit. Read its journal before you try again.",
    ],
    [
      "Connect to Cloudflare",
      async (r) => await requestConnect({ token: "made-up" }, r),
      "The hub did not answer in time, and it may have saved the token. Try again to make sure.",
    ],
    [
      "Disconnect from Cloudflare",
      async (r) => await requestAction("disconnect", "", r),
      "The hub did not answer in time, and it may have forgotten its Cloudflare login. Try again to make sure.",
    ],
    ["Make the command", async (r) => await requestEnroll("edge-9", r), AGAIN],
    ["Sign in with GitHub", requestGitHubSignIn, AGAIN],
  ])("ends a press of %s the same way", async (_name, ask, message) => {
    expect(await afterItsTime(ask)).toMatchObject({ message, ok: false });
  });

  test("ends a read of a unit's journal the same way", async () => {
    expect(
      await afterItsTime(
        async (r) => await requestJournal("edge-7", "ssh.service", 100, r)
      )
    ).toMatchObject({ message: AGAIN, ok: false });
  });

  test("ends each read of a run's log and of a Board, which the page asks for again by itself", async () => {
    const late = { message: "The hub did not answer in time.", ok: false };
    const run = { installer: "edge-7", run: "run-1" };

    expect(
      await afterItsTime(async (r) => await requestLog(run, 0, r))
    ).toMatchObject(late);
    expect(
      await afterItsTime(async (r) => await requestBoard("edge-7", r))
    ).toMatchObject(late);
  });

  test("says the same of an answer that stops half way, and not that the machine gave none", async () => {
    const run = { installer: "edge-7", run: "run-1" };
    const late = "The hub did not answer in time.";

    expect(await requestInstall(INSTALL, cutShort(202))).toMatchObject({
      message: RUN,
      ok: false,
    });
    expect(
      await requestJournal("edge-7", "ssh.service", 100, cutShort(200))
    ).toMatchObject({ message: AGAIN, ok: false });
    expect(await requestAction("pair", "edge-7", cutShort(200))).toMatchObject({
      message: AGAIN,
      ok: false,
    });
    expect(await requestEnroll("edge-9", cutShort(201))).toMatchObject({
      message: AGAIN,
      ok: false,
    });
    expect(await requestLog(run, 0, cutShort(200))).toMatchObject({
      message: late,
      ok: false,
    });
    expect(await requestBoard("edge-7", cutShort(200))).toMatchObject({
      message: late,
      ok: false,
    });
  });

  test("does not hold back the way to sign in", async () => {
    expect(await afterItsTime(requestSignInWay)).toEqual({
      guest: null,
      signIn: "ready",
      user: null,
    });
  });

  test("gives each request the time that is its own", async () => {
    const run = { installer: "edge-7", run: "run-1" };
    const timers = spyOn(AbortSignal, "timeout");

    try {
      await requestAction("publish", "edge-7", silent);
      await requestAction("pair", "edge-7", silent);
      await requestApply("edge-7", SPEC, silent);
      await requestInstall(INSTALL, silent);
      await requestRestart("edge-7", "ssh.service", silent);
      await requestJournal("edge-7", "ssh.service", 100, silent);
      await requestLog(run, 0, silent);
      await requestBoard("edge-7", silent);
      await requestEnroll("edge-9", silent);

      expect(timers.mock.calls.map(([ms]) => ms)).toEqual([
        WAIT_MS.publish,
        WAIT_MS.pair,
        WAIT_MS.apply,
        WAIT_MS.install,
        WAIT_MS["restart-unit"],
        WAIT_MS.journal,
        WAIT_MS.log,
        WAIT_MS.board,
        WAIT_MS.enroll,
      ]);
    } finally {
      timers.mockRestore();
    }
  });
});
