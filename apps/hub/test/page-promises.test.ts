import { describe, expect, setDefaultTimeout, test } from "bun:test";

import { exactTime } from "@/lib/activity";

import { foundBy, seedsFrom } from "../../../packages/cli/test/search/search";
import { databases } from "./search/databases";
import { noticePlaces } from "./search/notice-places";
import { people } from "./search/people";
import { projects } from "./search/projects";
import { roles } from "./search/roles";
import { server } from "./search/server";

const DRAWS_MS = 30_000;

setDefaultTimeout(DRAWS_MS);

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

  test("leaves the form for another place open while a change is saved", async () => {
    expect(
      await noticePlaces.broken([
        SLACK,
        SLOW,
        press("Change Team chat"),
        press("Save"),
        answer(0),
        press("Add another"),
        type("Name", "Night shift"),
        answer(0),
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
    expect(await foundBy(noticePlaces, seedsFrom(3))).toEqual([]);
  });
});

describe("the page of who may use the hub", () => {
  test("says why one was refused, also once another change went through", async () => {
    expect(
      await people.broken([
        PEOPLE,
        SLOW,
        type("GitHub login or email", "example-dev"),
        press("Copy invite link"),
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
        type("GitHub login or email", "octocat"),
        press("Copy invite link"),
        somebody("withdraws octocat"),
        somebody("changes a role"),
      ])
    ).toBeNull();
  });

  test("says that an invite is open only while it is, and why the hub refused", async () => {
    expect(
      await people.broken([
        PEOPLE,
        type("GitHub login or email", "octocat"),
        press("Copy invite link"),
        type("GitHub login or email", "octocat"),
        press("Copy invite link"),
        press("Withdraw the invite for octocat"),
        somebody("withdraws octocat"),
        press("Withdraw"),
      ])
    ).toBeNull();
  });

  test("holds in any order", async () => {
    expect(await foundBy(people, seedsFrom(3))).toEqual([]);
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
    expect(await foundBy(databases, seedsFrom(3))).toEqual([]);
  });
});

describe("the pages of projects", () => {
  const NEW = go("#/projects/new?machine=edge-7");
  const SETTINGS = go("#/projects/edge-7/shop/settings");
  const QUICK = { do: "hub", now: "quick" } as const;

  const FORM = [
    NEW,
    press("Use an image instead"),
    type("Image", "ghcr.io/example/web:1"),
    type("Domain", "app.example.com"),
  ];

  const SECRET = [
    press("Add secrets"),
    type("Name", "KEY"),
    type("Value", "made-up"),
  ];

  test("offer no second deploy of what the machine took", async () => {
    expect(
      await projects.broken([
        ...FORM,
        quiet(true),
        press("Deploy"),
        wait(16_000),
        press("Deploy"),
      ])
    ).toBeNull();
  });

  test("move nobody who left and came back", async () => {
    expect(
      await projects.broken([
        ...FORM,
        SLOW,
        press("Deploy"),
        go("#/projects"),
        NEW,
        QUICK,
        answer(0),
        answer(0),
        wait(2000),
      ])
    ).toBeNull();

    expect(
      await projects.broken([
        SETTINGS,
        SLOW,
        press("Remove"),
        press("Remove"),
        go("#/projects"),
        SETTINGS,
        QUICK,
        answer(0),
        answer(0),
        answer(0),
        wait(2000),
      ])
    ).toBeNull();
  });

  test("ask no question again that a deploy took away", async () => {
    expect(
      await projects.broken([
        SETTINGS,
        press("Remove"),
        somebody("deploys shop"),
        wait(16_000),
        finish(true),
        wait(16_000),
      ])
    ).toBeNull();
  });

  test("keep a secret that was typed while the machine is away", async () => {
    expect(
      await projects.broken([
        SETTINGS,
        ...SECRET,
        machine("offline"),
        wait(16_000),
        machine("online"),
        wait(16_000),
      ])
    ).toBeNull();
  });

  test("lead to the first field where there is nothing to save", async () => {
    expect(
      await projects.broken([SETTINGS, press("Add secrets"), press("Save")])
    ).toBeNull();
  });

  test("read what a deploy said once the hub answers again", async () => {
    expect(
      await projects.broken([
        go("#/projects/edge-7/shop/logs"),
        { do: "hub", now: "down" },
        go("#/projects/edge-7/shop/logs?release=2"),
      ])
    ).toBeNull();
  });

  test("say nothing of a deploy whose project has gone", async () => {
    expect(
      await projects.broken([
        ...FORM,
        press("More settings"),
        ...SECRET,
        quiet(true),
        press("Deploy"),
        wait(16_000),
        wait(16_000),
        quiet(false),
        wait(16_000),
        somebody("removes web"),
        wait(16_000),
      ])
    ).toBeNull();
  });

  test("hold in any order", async () => {
    expect(await foundBy(projects, seedsFrom(3))).toEqual([]);
  });
});

describe("a server someone adds", () => {
  test("is waited for by its own code, whatever comes late or runs out", async () => {
    expect(await foundBy(server, seedsFrom(3))).toEqual([]);
  });
});

describe("every page", () => {
  test("shows nobody a button that their role may not press", async () => {
    expect(await foundBy(roles, seedsFrom(3))).toEqual([]);
  });
});
