import { describe, expect, test } from "bun:test";

import {
  deployQuestion,
  deployTakes,
  deployTitle,
  failedText,
  rollbackQuestion,
  stepStates,
} from "@/lib/deploy";
import { DEPLOY_STEPS } from "@/lib/projects";

import { project, release } from "./support/projects";

const statesOf = (
  outcome: string,
  step: string | null,
  back: string | null = null
) => stepStates({ back, outcome, step }).map(({ state }) => state);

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
    expect(statesOf("deploying", "start", "1")[0]).toBe("skipped");
    expect(statesOf("deploying", null, "1")[0]).toBe("skipped");
    expect(statesOf("deploying", "build", "1")[0]).toBe("now");
  });

  test("names every step once, in order", () => {
    expect(
      stepStates({ back: null, outcome: "deploying", step: null }).map(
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

describe("what a deploy is called", () => {
  test.each([
    ["Release 3 is live", release("3")],
    ["Deploying release 3", release("3", { outcome: "deploying" })],
    [
      "Rolling back to release 2",
      release("4", { back: "2", outcome: "deploying" }),
    ],
    ["Release 4 is live", release("4", { back: "2" })],
    ["Release 3 failed", release("3", { outcome: "failed" })],
    [
      "Rollback to release 2 failed",
      release("4", { back: "2", outcome: "failed" }),
    ],
  ])("is %s", (title, shown) => {
    expect(deployTitle(shown)).toBe(title);
  });
});

describe("what a press does", () => {
  test("is said of an image, a branch, and a source the page does not know", () => {
    expect(deployTakes(SHOP)).toBe("Deploy takes the newest commit of main.");
    expect(
      deployTakes({
        spec: { source: { image: "example/shop:2", kind: "image" } },
      })
    ).toBe("Deploy takes the image as its registry has it now.");
    expect(deployTakes({ spec: { source: { kind: "bundle" } } })).toBe(
      "Deploy takes the newest version of its source."
    );
  });

  test("is said of what the project was last set to, not of what visitors get", () => {
    expect(
      deployTakes(
        project("shop", {
          spec: {
            ...SHOP.spec,
            source: { image: "example/shop:2", kind: "image" },
          },
        })
      )
    ).toBe("Deploy takes the image as its registry has it now.");
  });

  test("is asked about before visitors go back", () => {
    expect(rollbackQuestion(SHOP, () => "2d ago")).toBe(
      "Send the visitors of shop back to release 2, from 2d ago? Release 3 is kept in its place."
    );
  });

  test("is asked about with a word that the next push undoes it, where pushes deploy", () => {
    const { source } = SHOP.spec;
    const spec = { ...SHOP.spec, source: { ...source, follow: true } };

    expect(rollbackQuestion({ ...SHOP, spec }, () => "2d ago")).toBe(
      "Send the visitors of shop back to release 2, from 2d ago? Release 3 is kept in its place. The next push deploys again."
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

describe("the question before a deploy that starts from a row", () => {
  test("says what it takes, and what visitors keep until it passes", () => {
    expect(deployQuestion(project("shop"))).toBe(
      "Deploy the newest commit of main for shop? Visitors keep release 1 until the new one passes its check."
    );
  });

  test("promises visitors nothing when they get nothing now", () => {
    const none = { deployment: { kept: null, live: null, next: null } };

    for (const over of [{ running: false }, none]) {
      expect(deployQuestion(project("shop", over))).toBe(
        "Deploy the newest commit of main for shop?"
      );
    }
  });

  test("names the image of a project that has no repo", () => {
    expect(
      deployQuestion(
        project("shop", { source: { image: "example/shop:1", kind: "image" } })
      )
    ).toContain("the image of shop as its registry has it now");
  });
});
