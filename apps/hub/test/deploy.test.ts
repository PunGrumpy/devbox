import { describe, expect, test } from "bun:test";

import {
  deployTakes,
  deployTitle,
  failedText,
  hasEnded,
  rollbackQuestion,
  stepStates,
} from "@/lib/deploy";
import { DEPLOY_STEPS } from "@/lib/projects";

import { project, release } from "./support/projects";

const statesOf = (outcome: string, step: string | null, back = false) =>
  stepStates({ outcome, step }, back).map(({ state }) => state);

describe("how far a deploy is", () => {
  test("is the steps before it done, the one it is at, and the rest waiting", () => {
    expect(statesOf("deploying", "check")).toEqual([
      "done",
      "done",
      "now",
      "waiting",
      "waiting",
    ]);
  });

  test("is every step waiting before the first one, and at one the page does not know", () => {
    for (const step of [null, "scan"]) {
      expect(new Set(statesOf("deploying", step))).toEqual(
        new Set(["waiting"])
      );
    }
  });

  test("is every step done once it is live", () => {
    expect(new Set(statesOf("deployed", null))).toEqual(new Set(["done"]));
  });

  test("stops at the step it failed at, and reaches none after it", () => {
    expect(statesOf("failed", "check")).toEqual([
      "done",
      "done",
      "failed",
      "unreached",
      "unreached",
    ]);
  });

  test("has nothing to build on the way back", () => {
    expect(statesOf("deploying", "start", true)[0]).toBe("skipped");
    expect(statesOf("deploying", null, true)[0]).toBe("skipped");
    expect(statesOf("deploying", "build", true)[0]).toBe("now");
  });

  test("names every step once, in order", () => {
    expect(
      stepStates({ outcome: "deploying", step: null }, false).map(
        ({ step }) => step
      )
    ).toEqual([...DEPLOY_STEPS]);
  });
});

describe("a deploy that failed", () => {
  test("says at which step, and why, as its machine says", () => {
    expect(
      failedText({
        id: "3",
        step: "check",
        why: "/healthz answered 503 for 60 seconds",
      })
    ).toBe(
      "Release 3 did not pass its check. /healthz answered 503 for 60 seconds."
    );
  });

  test("says it did not deploy when the page does not know the step", () => {
    expect(failedText({ id: "3", step: "scan", why: null })).toBe(
      "Release 3 did not deploy."
    );
  });
});

const SHOP = project("shop", {
  deployment: { kept: "2", live: "3", next: null },
  releases: [release("3"), release("2")],
});

const going = (next: string) => ({
  ...SHOP,
  deployment: { ...SHOP.deployment, next },
});

describe("what a deploy is called", () => {
  test.each([
    ["Release 3 is live", SHOP, release("3")],
    ["Deploying release 3", going("3"), release("3", { outcome: "deploying" })],
    [
      "Rolling back to release 2",
      going("2"),
      release("2", { outcome: "deploying" }),
    ],
    ["Release 3 failed", SHOP, release("3", { outcome: "failed" })],
    ["Rollback to release 2 failed", SHOP, release("2", { outcome: "failed" })],
  ])("is %s", (title, of, shown) => {
    expect(deployTitle(of, shown)).toBe(title);
  });
});

describe("a deploy someone just asked for", () => {
  test("has ended once it is live, or was the last one asked for and failed", () => {
    expect(hasEnded(SHOP, "3")).toBe(true);
    expect(hasEnded(SHOP, "4")).toBe(false);
    expect(hasEnded(SHOP, "2")).toBe(false);

    const failed = release("4", {
      askedAt: "2026-12-02T11:00:00Z",
      outcome: "failed",
    });

    expect(
      hasEnded({ ...SHOP, releases: [failed, ...SHOP.releases] }, "4")
    ).toBe(true);
  });
});

describe("what a press does", () => {
  test("is said of an image, a branch, and a source the page does not know", () => {
    const { source } = SHOP;

    expect(deployTakes({ source })).toBe(
      "Deploy takes the newest commit of main."
    );
    expect(
      deployTakes({ source: { image: "example/shop:2", kind: "image" } })
    ).toBe("Deploy takes the image as its registry has it now.");
    expect(deployTakes({ source: { kind: "bundle" } })).toBe(
      "Deploy takes the newest version of its source."
    );
  });

  test("is asked about before visitors go back", () => {
    expect(rollbackQuestion(SHOP, () => "2d ago")).toBe(
      "Send the visitors of shop back to release 2, from 2d ago? Release 3 is kept in its place."
    );
  });

  test("is asked about without a date once the hub no longer lists the release", () => {
    expect(
      rollbackQuestion({ ...SHOP, releases: [release("3")] }, () => "2d ago")
    ).toBe(
      "Send the visitors of shop back to release 2? Release 3 is kept in its place."
    );
  });
});
