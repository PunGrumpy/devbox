import { afterAll, beforeEach, expect, test } from "bun:test";

import { GlobalRegistrator } from "@happy-dom/global-registrator";

import { requestRole } from "@/lib/people";
import { requestDeploy, requestProjectLog } from "@/lib/project-ops";

const SHOP = { machine: "edge-7", name: "shop" };
const APP = { log: "app", release: null } as const;

let sent = 0;
let waits = Promise.resolve();

GlobalRegistrator.register({
  settings: {
    fetch: {
      interceptor: {
        beforeAsyncRequest: async ({ window }) => {
          sent += 1;
          await waits;

          return new window.Response(
            JSON.stringify({ project: "shop", release: "4" }),
            { status: 202 }
          );
        },
      },
    },
  },
  url: "https://hub.example.com/",
});

const holding = () => {
  const { promise, resolve } = Promise.withResolvers<undefined>();

  waits = promise;

  return () => {
    resolve(undefined);
  };
};

beforeEach(() => {
  sent = 0;
  waits = Promise.resolve();
});

afterAll(async () => {
  await GlobalRegistrator.unregister();
});

test("a deploy asked for again before the first is answered is sent once, and both hear", async () => {
  const answer = holding();
  const both = [requestDeploy(SHOP, null), requestDeploy(SHOP, null)];

  answer();

  const outcomes = await Promise.all(both);

  expect(outcomes.map(({ ok }) => ok)).toEqual([true, true]);
  expect(sent).toBe(1);
});

test("a deploy asked for once the last one is answered is sent", async () => {
  await requestDeploy(SHOP, null);
  await requestDeploy(SHOP, null);

  expect(sent).toBe(2);
});

test("a choice gone back to is sent again while the ones before it wait", async () => {
  const answer = holding();
  const person = { id: "5151", login: "example-dev", role: "viewer" } as const;

  const all = [
    requestRole(person, "member"),
    requestRole(person, "owner"),
    requestRole(person, "member"),
    requestRole(person, "member"),
  ];

  answer();
  await Promise.all(all);

  expect(sent).toBe(3);
});

test("the answer to an older change leaves the one after it waiting", async () => {
  const first = holding();
  const deploy = requestDeploy(SHOP, null);

  const last = holding();
  const back = requestDeploy(SHOP, "2");

  first();
  await deploy;

  const again = requestDeploy(SHOP, "2");

  last();
  await Promise.all([back, again]);

  expect(sent).toBe(2);
});

test("another change and a read are sent beside the one that waits", async () => {
  const answer = holding();

  const all = [
    requestDeploy(SHOP, null),
    requestDeploy(SHOP, "2"),
    requestProjectLog(SHOP, APP),
    requestProjectLog(SHOP, APP),
  ];

  answer();
  await Promise.all(all);

  expect(sent).toBe(4);
});
