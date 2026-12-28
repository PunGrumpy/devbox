import { describe, expect, test } from "bun:test";

import {
  askedFor,
  givenUp,
  settled,
  stepOf,
} from "@devbox/daemon/deploy/steps.ts";
import type { Deployment, Seen, Step } from "@devbox/daemon/deploy/steps.ts";

const NOTHING: Deployment = { live: null, kept: null, next: null };

const BARE: Seen = {
  built: [],
  running: [],
  proxied: null,
  isFiled: true,
  passed: null,
};

const changed: (seen: Seen, step: Step) => Seen = (seen, step) => {
  const { do: what, release } = step;

  if (what === "switch") {
    return { ...seen, proxied: release };
  }

  if (what === "build") {
    return { ...seen, built: [...seen.built, release] };
  }

  if (what === "start") {
    return { ...seen, running: [...seen.running, release] };
  }

  return what === "check"
    ? { ...seen, passed: release }
    : { ...seen, running: seen.running.filter((each) => each !== release) };
};

const drive = (from: Deployment, machine: Seen, failing?: string) => {
  const did: string[] = [];
  let deployment = from;
  let seen = machine;
  let step = stepOf(deployment, seen);

  while (step !== null && did.length < 20) {
    did.push(`${step.do} ${step.release ?? "nothing"}`);

    if (step.do === "check" && step.release === failing) {
      deployment = givenUp(deployment);
    } else if (step.do === "settle") {
      deployment = settled(deployment);
    } else {
      seen = changed(seen, step);
    }

    step = stepOf(deployment, seen);
  }

  return { deployment, did, seen };
};

const asked = (deployment: Deployment, release: string) => {
  const next = askedFor(deployment, release);

  if (next === null) {
    throw new Error(`refused ${release}`);
  }

  return next;
};

const oneLive = () => drive(asked(NOTHING, "one"), BARE);

describe("a deploy", () => {
  test("the first release is built and checked before visitors reach it", () => {
    expect(oneLive().did).toEqual([
      "build one",
      "start one",
      "check one",
      "switch one",
      "settle one",
    ]);
  });

  test("the old release stops only once the new one has settled", () => {
    const { deployment, seen } = oneLive();
    const second = drive(asked(deployment, "two"), seen);

    expect(second.did.slice(-3)).toEqual([
      "switch two",
      "settle two",
      "stop one",
    ]);
    expect(second.deployment).toEqual({ live: "two", kept: "one", next: null });
  });

  test("a release that fails its check never gets visitors, and is stopped", () => {
    const { deployment, seen } = oneLive();
    const second = drive(asked(deployment, "two"), seen, "two");

    expect(second.did).toEqual([
      "build two",
      "start two",
      "check two",
      "stop two",
    ]);
    expect(second.deployment.live).toBe("one");
    expect(second.seen.proxied).toBe("one");
  });

  test("a rollback starts the kept release without building it again", () => {
    const { deployment, seen } = oneLive();
    const second = drive(asked(deployment, "two"), seen);
    const back = drive(asked(second.deployment, "one"), second.seen);

    expect(back.did).not.toContain("build one");
    expect(back.deployment.live).toBe("one");
  });

  test("a release that exits once visitors reach it hands them back to the live one", () => {
    expect(
      stepOf(
        { live: "one", kept: null, next: "two" },
        {
          built: ["one", "two"],
          running: ["one"],
          proxied: "two",
          isFiled: true,
          passed: null,
        }
      )
    ).toEqual({ do: "switch", release: "one" });
  });

  test("a release that was given up loses its visitors before the next one builds", () => {
    expect(
      stepOf(
        { live: "one", kept: null, next: "three" },
        {
          built: ["one", "two"],
          running: ["one", "two"],
          proxied: "two",
          isFiled: true,
          passed: null,
        }
      )
    ).toEqual({ do: "switch", release: "one" });
  });

  const STRAY: Seen = {
    built: ["one", "two"],
    running: ["one", "two"],
    proxied: "one",
    isFiled: true,
    passed: null,
  };

  test("a release that was given up stops before the next one builds", () => {
    expect(stepOf({ live: "one", kept: null, next: "three" }, STRAY)).toEqual({
      do: "stop",
      release: "two",
    });
  });

  test("a release that was given up stops before the live one starts again", () => {
    expect(
      stepOf(
        { live: "one", kept: null, next: null },
        { ...STRAY, running: ["two"] }
      )
    ).toEqual({ do: "stop", release: "two" });
  });

  test("a site file that names another release than the proxy reached is put right first", () => {
    const seen = { ...BARE, isFiled: false };

    expect(stepOf(NOTHING, seen)).toEqual({ do: "switch", release: null });
    expect(
      stepOf(
        { live: "one", kept: null, next: "two" },
        { ...seen, running: ["one"], proxied: "one" }
      )
    ).toEqual({ do: "switch", release: "one" });
  });

  test("a second deploy is refused while one is on its way, and so is the live release", () => {
    expect(
      askedFor({ live: "one", kept: null, next: "two" }, "three")
    ).toBeNull();
    expect(askedFor({ live: "one", kept: null, next: null }, "one")).toBeNull();
  });
});
