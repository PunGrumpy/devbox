import { describe, expect, test } from "bun:test";

import { foundBy, seedsFrom } from "../../../packages/cli/test/search/search";
import { noticePlaces } from "./search/notice-places";

const SLACK = { do: "go", to: "#/integrations/slack" } as const;
const ADDRESS = "https://hooks.slack.com/services/T0/B0/made-up";
const SLOW = { do: "hub", now: "slow" } as const;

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
