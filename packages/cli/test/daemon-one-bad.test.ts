import { describe, expect, test } from "bun:test";

import { orApart } from "@devbox/daemon/together.ts";
import { TIMED_OUT } from "@devbox/machine/host.ts";
import type { Ran } from "@devbox/machine/host.ts";
import { Effect } from "effect";
import { TestClock } from "effect/testing";

import {
  commitOf,
  daemon,
  goBy,
  push,
  runningOn,
  serverWith,
  WEB,
} from "./support/projects.ts";
import type { Server } from "./support/projects.ts";

type Fault = (argv: readonly string[], ran: Ran) => Ran;

const ODD = "devbox-odd-1";

const withOdd = (fault: (ran: Ran) => Ran) =>
  ((argv, ran) =>
    argv[2] === "inspect" && argv.includes(ODD)
      ? fault(ran)
      : ran) satisfies Fault;

const HANGS = { code: TIMED_OUT, stdout: "", stderr: "" } satisfies Ran;

const REFUSES = {
  code: 1,
  stdout: "",
  stderr: "Error response from daemon: layer does not exist",
} satisfies Ran;

const listing = (kind: string, filter: string) =>
  ((argv, ran) =>
    argv[1] === kind && argv[2] === "ls" && argv.includes(filter)
      ? REFUSES
      : ran) satisfies Fault;

const FAULTS: readonly (readonly [string, Fault])[] = [
  ["a container docker does not describe in time", withOdd(() => HANGS)],
  ["a container docker cannot describe", withOdd(() => REFUSES)],
  [
    "a container with no address where docker always gives one",
    withOdd((ran) => ({
      ...ran,
      stdout: ran.stdout.replaceAll(
        /"IPAddress":"[^"]*"/gu,
        '"IPAddress":null'
      ),
    })),
  ],
  [
    "volumes docker cannot list together",
    listing("volume", "label=devbox.project"),
  ],
  ["images docker cannot list together", listing("image", "devbox/*")],
];

const SAID_NOTHING = { code: 0, stdout: "", stderr: "" } satisfies Ran;

const breaks = ({ m }: Server, fault: Fault) => {
  const { respond, respondLater } = m;

  m.respond = (argv, env) => {
    const ran = respond(argv, env);

    return ran && fault(argv, ran);
  };

  m.respondLater = (argv, env) =>
    fault(argv, SAID_NOTHING) === HANGS
      ? Effect.as(Effect.sleep("15 seconds"), HANGS)
      : respondLater(argv, env);
};

describe.each(FAULTS)("%s", (_, fault) => {
  test("costs the other projects neither a deploy, a new start nor a check", async () => {
    const server = serverWith();

    const { value } = await daemon(server, (hub) =>
      Effect.gen(function* () {
        yield* hub.settle({
          ...WEB,
          name: "odd",
          domains: ["odd.example.com"],
        });
        yield* hub.settled("odd");
        yield* hub.settle(WEB);
        yield* hub.settled();
        breaks(server, fault);
        yield* goBy(35);

        push(server.docker, "b");
        yield* hub.deploy();
        yield* goBy(20);
        const deployed = yield* hub.project();

        server.docker.containers.delete("devbox-web-2");
        yield* goBy(35);
        const running = runningOn(server.docker);

        server.docker.behaviours.set(commitOf("b"), "answers-500");
        yield* goBy(125);

        return { deployed, running, sick: yield* hub.project() };
      })
    );

    expect(value.deployed.deployment).toMatchObject({ live: "2", next: null });
    expect(value.running).toContain("devbox-web-2");
    expect(value.sick.watch?.up).toBe(false);
  });
});

test("a proxy docker cannot describe still leaves a project saying whether it runs", async () => {
  const server = serverWith();

  const { value } = await daemon(server, (hub) =>
    Effect.gen(function* () {
      yield* hub.settle(WEB);
      const { running: before } = yield* hub.settled();

      breaks(server, (argv, ran) =>
        argv[2] === "inspect" && argv.includes("devbox-proxy") ? REFUSES : ran
      );
      server.docker.containers.delete("devbox-web-1");
      yield* goBy(35);

      return [before, (yield* hub.project()).running];
    })
  );

  expect(value).toEqual([true, false]);
});

describe("a read for every project that fails", () => {
  test("is made for each apart, and tried for all again five minutes later", async () => {
    const asked: string[] = [];

    const reading = Effect.gen(function* () {
      let isBroken = true;

      const read = yield* orApart(
        Effect.suspend(() => {
          asked.push("all");

          return isBroken
            ? Effect.fail("broken" as const)
            : Effect.succeed((project: string) => `${project} of all`);
        }),
        (project) =>
          Effect.sync(() => {
            asked.push(project);

            return `${project} alone`;
          })
      );

      const web = Effect.flatMap(read, (of) => of("web"));
      const found = [yield* web];
      isBroken = false;
      yield* TestClock.adjust("4 minutes");
      found.push(yield* web);
      yield* TestClock.adjust("1 minute");
      found.push(yield* web);

      return found;
    });

    const found = await Effect.runPromise(
      reading.pipe(Effect.provide(TestClock.layer()))
    );

    expect(found).toEqual(["web alone", "web alone", "web of all"]);
    expect(asked).toEqual(["all", "web", "web", "all"]);
  });
});
