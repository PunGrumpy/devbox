import { describe, expect, test } from "bun:test";

import { exactTime } from "@/lib/activity";

import { foundBy, seedsFrom } from "../../../packages/cli/test/search/search";
import { databases } from "./search/databases";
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
const go = (to: string) => ({ do: "go", to }) as const;
const finish = (works: boolean) => ({ do: "finish", works }) as const;

const machine = (now: "gone" | "offline" | "online") =>
  ({ do: "machine", name: "edge-7", now }) as const;

const quiet = (on: boolean) => ({ do: "quiet", on }) as const;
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

describe("the pages of databases", () => {
  const NEW = go("#/databases/new?machine=edge-7");
  const BACKUPS = go("#/databases/edge-7/shop-db/backups");
  const DUMP = `Restore the dump of ${exactTime("2026-12-02T03:40:00Z")}`;

  test("send a database once, whatever is pressed while it is on its way", async () => {
    expect(
      await databases.broken([
        NEW,
        SLOW,
        type("Name", "fresh"),
        press("Make it"),
        press("From a dump"),
        press("Empty"),
        press("Make it"),
      ])
    ).toBeNull();

    expect(
      await databases.broken([
        BACKUPS,
        SLOW,
        press(DUMP),
        press("Restore"),
        press(DUMP),
        press(DUMP),
        press("Restore"),
      ])
    ).toBeNull();
  });

  test("connect a project once, however often it is asked for", async () => {
    expect(
      await databases.broken([
        go("#/databases/edge-7/shop-db"),
        SLOW,
        press("Connect a project"),
        press("Connect"),
        press("Connect a project"),
        press("Connect"),
      ])
    ).toBeNull();
  });

  test("lead to a new database only once there is a page of it", async () => {
    expect(
      await databases.broken([
        NEW,
        quiet(true),
        type("Name", "fresh"),
        press("Make it"),
        wait(16_000),
      ])
    ).toBeNull();
  });

  test("move nobody who left and came back", async () => {
    expect(
      await databases.broken([
        NEW,
        SLOW,
        type("Name", "fresh"),
        press("Make it"),
        go("#/databases"),
        NEW,
        { do: "hub", now: "quick" },
        answer(0),
        answer(0),
        wait(2000),
      ])
    ).toBeNull();
  });

  test("wait for no database that was removed", async () => {
    expect(
      await databases.broken([
        go("#/databases/new?machine=edge-7&project=blog"),
        type("Name", "fresh"),
        press("Make it"),
        wait(1000),
        finish(false),
        go("#/projects/edge-7/blog/data"),
        somebody("removes fresh"),
      ])
    ).toBeNull();
  });

  test("keep what was typed while the machine is away", async () => {
    expect(
      await databases.broken([
        BACKUPS,
        press(DUMP),
        type("Name of the new database", "fresh"),
        machine("offline"),
        wait(16_000),
        machine("online"),
        wait(16_000),
      ])
    ).toBeNull();
  });

  test("hold in any order", async () => {
    expect(await foundBy(databases, seedsFrom(5))).toEqual([]);
  });
});
