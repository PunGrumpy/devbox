import { describe, expect, test } from "bun:test";

import { foundBy, seedsFrom } from "../../../packages/cli/test/search/search";
import { noticePlaces } from "./search/notice-places";
import { people } from "./search/people";

const SLACK = { do: "go", to: "#/integrations/slack" } as const;
const ADDRESS = "https://hooks.slack.com/services/T0/B0/made-up";
const SLOW = { do: "hub", now: "slow" } as const;

const PEOPLE = { do: "go", to: "#/settings/people" } as const;

const press = (name: string) => ({ do: "press", name }) as const;

const type = (label: string, text: string) =>
  ({ do: "type", label, text }) as const;

const somebody = (what: string) => ({ do: "somebody", what }) as const;
const wait = (ms: number) => ({ do: "wait", ms }) as const;
const answer = (at: number) => ({ at, do: "answer", lost: false }) as const;

describe("a page that connects a notice service", () => {
  test("keeps what was typed while the hub has no key", async () => {
    expect(
      await noticePlaces.broken([
        SLACK,
        press("Add another"),
        type("Webhook address", ADDRESS),
        somebody("takes the key"),
        press("Send a test and save"),
        somebody("sets the key"),
        press("Check again"),
      ])
    ).toBeNull();
  });

  test("says how the last test went, not one before it", async () => {
    expect(
      await noticePlaces.broken([
        SLACK,
        SLOW,
        press("Send a test to Team chat"),
        answer(0),
        somebody("tests fail"),
        press("Send a test to Team chat"),
      ])
    ).toBeNull();
  });

  test("says why one test was refused, also once another arrived", async () => {
    expect(
      await noticePlaces.broken([
        SLACK,
        SLOW,
        press("Send a test to Team chat"),
        { do: "role", role: "viewer" },
        press("Send a test to On call"),
        answer(1),
        answer(0),
      ])
    ).toBeNull();
  });

  test("changes only what the person changed", async () => {
    expect(
      await noticePlaces.broken([
        SLACK,
        press("Change Team chat"),
        somebody("changes what one hears"),
        wait(16_000),
        press("Save"),
      ])
    ).toBeNull();
  });

  test("holds in any order", async () => {
    expect(await foundBy(noticePlaces, seedsFrom(5))).toEqual([]);
  });
});

describe("the page of who may use the hub", () => {
  test("says why one was refused, also once another change went through", async () => {
    expect(
      await people.broken([
        PEOPLE,
        SLOW,
        type("GitHub login", "example-dev"),
        press("Add"),
        press("What example-dev may do"),
        press("Viewer"),
        answer(0),
        answer(0),
      ])
    ).toBeNull();
  });

  test("comes to say what another owner changed, and nothing of who has gone", async () => {
    expect(
      await people.broken([
        PEOPLE,
        type("GitHub login", "octocat"),
        press("Add"),
        somebody("removes octocat"),
        somebody("changes a role"),
      ])
    ).toBeNull();
  });

  test("holds in any order", async () => {
    expect(await foundBy(people, seedsFrom(5))).toEqual([]);
  });
});
