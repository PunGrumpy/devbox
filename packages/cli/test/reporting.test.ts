import { expect, test } from "bun:test";

import { sha256 } from "@devbox/daemon/dial.ts";
import { Effect, Option, Result } from "effect";

import { howToReport } from "../src/machine/reporting.ts";
import { machineWithRoot } from "./support/fake-root.ts";
import { HUB } from "./support/hub-on-cloudflare.ts";
import { writeRoot } from "./support/proc.ts";
import { capture, layerFor } from "./support/run.ts";

const SPENT = "made-up-code-the-spoke-spent";
const TOKEN = "made-up-join-token";
const YES_OR_NO = [true, false] as const;

const CASES = [undefined, true, false].flatMap((root) =>
  [undefined, "\n", "y\n", "n\n"].flatMap((typed) =>
    YES_OR_NO.flatMap((sudo) =>
      YES_OR_NO.flatMap((byHub) =>
        [[], ["--name", "edge-7"], ["--spoke"]].flatMap((up) =>
          YES_OR_NO.flatMap((carried) =>
            [undefined, "made-up-new-code", SPENT].map((code) => ({
              root,
              typed,
              sudo,
              byHub,
              up,
              carried,
              code,
            }))
          )
        )
      )
    )
  )
);

const machines = new Map(
  YES_OR_NO.map((sudo) => {
    const f = machineWithRoot({ sudo });
    writeRoot(f.m, "home/.config/devbox/hub-join", TOKEN);
    writeRoot(
      f.m,
      "home/.config/devbox/hub-join-traded",
      JSON.stringify({
        hub: HUB,
        codeSha256: sha256(SPENT),
        tokenSha256: sha256(TOKEN),
      })
    );
    writeRoot(f.m, "run/devboxd/hub-connected", "");

    return [sudo, f];
  })
);

const decided = async (given: (typeof CASES)[number]) => {
  const f = machines.get(given.sudo) ?? machineWithRoot();

  const { err, output } = capture(
    undefined,
    given.typed === undefined ? undefined : [given.typed]
  );

  const result = await Effect.runPromise(
    howToReport({
      home: f.m.home,
      given: {
        root: Option.fromUndefinedOr(given.root),
        join: Option.fromUndefinedOr(given.code),
        ops: Option.none(),
      },
      asked: { name: "edge-7", trust: ["key"], hubUrl: Option.some(HUB) },
      before: Option.none(),
      up: given.up,
      carried: given.carried,
      byHub: given.byHub,
    }).pipe(
      Effect.result,
      Effect.provide(layerFor(f.env, output, { machine: f.m }))
    )
  );

  return {
    kind: Result.isFailure(result) ? "stopped" : result.success.kind,
    isAsked: err.join("").includes("(Y/n)"),
  };
};

const seen = await Promise.all(
  CASES.map(async (given) => ({ ...given, ...(await decided(given)) }))
);

const roots = seen.filter(({ kind }) => kind === "root");

test("root comes after a yes or --root, or to a machine that reports nowhere yet and has no terminal", () => {
  expect(roots.length).toBeGreaterThan(0);

  const unasked = roots.filter(
    ({ isAsked, root, typed }) => root !== true && !(isAsked && typed !== "n\n")
  );

  expect(
    unasked.filter(({ sudo, typed }) => !sudo || typed !== undefined)
  ).toEqual([]);
  expect(
    unasked.filter(({ carried, up }) => !carried && up.includes("--spoke"))
  ).toEqual([]);
});

test("neither --no-root, nor a hub's run, nor a code that is spent or left out ever gets root", () => {
  expect(
    roots.filter(
      ({ byHub, code, root }) =>
        root === false || byHub || code === undefined || code === SPENT
    )
  ).toEqual([]);
});

test("--root ends as root, on a machine devboxd carries, or in a stop, unless a hub runs it", () => {
  expect(
    seen.filter(
      ({ byHub, kind, root }) => root === true && !byHub && kind === "user"
    )
  ).toEqual([]);
});

test("it asks only on a terminal, for a code that is new, and never with --root or --no-root", () => {
  expect(
    seen.filter(
      ({ code, isAsked, root, typed }) =>
        isAsked &&
        (typed === undefined || root !== undefined || code === undefined)
    )
  ).toEqual([]);
});
