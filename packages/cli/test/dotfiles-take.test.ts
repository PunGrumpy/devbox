import { describe, expect, test } from "bun:test";

import {
  hashOf,
  manifestOf,
  MAX_FILE_BYTES,
  MAX_FILES,
} from "@devbox/machine/dotfiles.ts";
import { Effect, Result } from "effect";

import { hubAt, Lookup } from "../src/machine/dotfiles-take.ts";
import {
  backOn,
  filesIn,
  givenBy,
  HUB,
  hubGives,
  putFiles,
  putOn,
  statusOn,
} from "./support/dotfiles-machine.ts";
import {
  dotFile,
  dotSet,
  MADE_UP_KEY,
  REFUSED_LINES,
  REFUSED_PATHS,
} from "./support/dotfiles.ts";
import { makeMachine } from "./support/host.ts";

const ZSHRC = dotFile(".zshrc", "alias gs='git status -sb'\n");

const refuses = async (given: Awaited<ReturnType<typeof givenBy>>) => {
  const m = makeMachine();
  hubGives(m, given);
  const { code, err } = await putOn(m);

  expect(code).toBe(1);
  expect(err).toContain("Nothing changed on this machine");
  expect(err).not.toContain("Put Everyday");
  expect(filesIn(m.home)).toEqual({});

  return err;
};

describe("a version that is not what it should be changes nothing", () => {
  test("one with another hash than it says", async () => {
    const given = await givenBy([ZSHRC]);
    const other = await hashOf(await manifestOf(dotSet([])));

    expect(await refuses({ ...given, hash: other })).toContain(
      "not the version it says it is"
    );
  });

  test("one with a file that is not in its hash", async () => {
    const given = await givenBy([ZSHRC]);
    const files = [...given.files, dotFile(".vimrc")];

    expect(await refuses({ ...given, files })).toContain("not the version");
  });

  test.each(REFUSED_PATHS)("one with the path %j", async (file, why) => {
    const said = await refuses(await givenBy([ZSHRC, dotFile(file)]));

    expect(said).toContain(why);
  });

  test.each(REFUSED_LINES)("one with the line %#", async (line, kind, part) => {
    const said = await refuses(
      await givenBy([dotFile(".zshrc", `# mine\n${line}\n`)])
    );

    expect(said).toContain(`.zshrc line 2`);
    expect(said).toContain(kind);
    expect(said).not.toContain(part);
  });

  test("one with a file over its limit, and one with too many", async () => {
    const long = dotFile(".zshrc", "#".repeat(MAX_FILE_BYTES + 1));

    const many = Array.from({ length: MAX_FILES + 1 }, (_, i) =>
      dotFile(`.made-up/${i}`)
    );

    expect(await refuses(await givenBy([long]))).toContain("256 KB");
    expect(await refuses(await givenBy(many))).toContain("200");
  });

  test("one whose name would move the cursor", async () => {
    const said = await refuses(await givenBy([ZSHRC], { name: "a\u001B[2Jb" }));

    expect(said).not.toContain("\u001B[2Jb");
  });
});

const answered = async (status: number, error: string) => {
  const m = makeMachine();
  hubGives(m, { error }, { status });
  const { code, err } = await putOn(m);

  expect(code).toBe(1);
  expect(filesIn(m.home)).toEqual({});

  return err;
};

test("a set whose id is a path is not read at all", async () => {
  const m = makeMachine();
  hubGives(m, { ...(await givenBy([ZSHRC])), id: "../made-up" });

  const { code, err } = await putOn(m);

  expect(code).toBe(1);
  expect(err).toContain("cannot read what the hub sent");
  expect(filesIn(m.home)).toEqual({});
});

test("a line that may be a secret is named with its file, without what it says", async () => {
  const m = makeMachine();
  const text = "# one\nexport MADE_UP_TOKEN=not-a-real-one-7\n";

  const { code, err } = await putFiles(m, [dotFile(".vimrc", text)]);

  expect(code).toBe(0);
  expect(err).toMatch(/\.vimrc line 2 holds .+said it is no secret/u);
  expect(err).not.toContain("not-a-real-one-7");
});

describe("what a hub answers", () => {
  test("its words for a spent code reach the person", async () => {
    const words = "That code is spent, expired or unknown.";

    expect(await answered(403, words)).toContain(words);
  });

  test.each([401, 404, 405])(
    "a hub from before dotfiles, which answers %i, is said to be old",
    async (status) => {
      expect(await answered(status, "Not found")).toContain("update the hub");
    }
  );

  test("its words cannot move the cursor or fill the screen", async () => {
    const said = await answered(403, `\u001B[2J${"a".repeat(5000)}`);

    expect(said).not.toContain("\u001B[2J");
    expect(said.length).toBeLessThan(1000);
  });

  test("no answer at all is said, and that the code may be spent", async () => {
    const m = makeMachine();
    const { code, err } = await putOn(m);

    expect(code).toBe(1);
    expect(err).toContain(`${HUB} did not answer`);
    expect(err).toContain("may be spent");
  });

  test("a version from a newer hub that says more is still taken", async () => {
    const m = makeMachine();
    const given = await givenBy([ZSHRC]);
    hubGives(m, Object.assign(given, { newer: "words" }));

    const { code } = await putOn(m);

    expect(code).toBe(0);
  });
});

test("the machine sends the code and its name, and keeps the code out of its words", async () => {
  const m = makeMachine();
  const { err } = await putFiles(m, [ZSHRC]);

  expect(m.requests).toHaveLength(1);
  expect(m.requests[0]?.mostBytes).toBeLessThanOrEqual(8 * 1024 * 1024);
  expect(m.requests[0]).toMatchObject({
    body: JSON.stringify({
      code: "made-up-code",
      machine: "box-1.example.internal",
    }),
    method: "POST",
    url: `${HUB}/api/dotfiles/take`,
  });
  expect(err).not.toContain("made-up-code");
  expect(JSON.stringify(m.calls)).not.toContain("made-up-code");
});

test("no text of a file is said unless the person asks for the lines", async () => {
  const m = makeMachine();
  const secret = "correct horse battery staple";
  const file = dotFile(".tmux.conf", `# ${secret}\n`);

  const said = [
    await putFiles(m, [file, dotFile(".zshrc", `# ${secret}\n`)]),
    await statusOn(m),
    await putFiles(m, [dotFile(".zshrc", `key=${MADE_UP_KEY} ${secret}\n`)]),
    await backOn(m),
  ];

  expect(said.map(({ code }) => code)).toEqual([0, 0, 1, 0]);
  expect(said.map(({ err, out }) => `${out}${err}`).join("")).not.toContain(
    secret
  );
});

const found =
  (...addresses: readonly string[]) =>
  async () =>
    await Promise.resolve(addresses);

const at = async (text: string, ...addresses: readonly string[]) =>
  await Effect.runPromise(
    hubAt(text).pipe(
      Effect.provideService(Lookup, found(...addresses)),
      Effect.result
    )
  );

describe("the address of a hub", () => {
  test("over https is dialed as it is", async () => {
    expect(await at("https://hub.example.com")).toEqual(
      Result.succeed({
        dial: "https://hub.example.com",
        host: "hub.example.com",
        origin: "https://hub.example.com",
      })
    );
  });

  test.each([
    ["http://box.tail1234.ts.net:4000", "100.64.0.7", "http://100.64.0.7:4000"],
    ["http://localhost:4000", "127.0.0.1", "http://127.0.0.1:4000"],
    ["http://[::1]:4000", "::1", "http://[::1]:4000"],
  ])(
    "over http, %s is dialed at the address that was looked up",
    async (text, address, dial) => {
      expect(await at(text, address)).toEqual(
        Result.succeed({
          dial,
          host: new URL(text).host,
          origin: new URL(text).origin,
        })
      );
    }
  );

  test.each(["10.0.0.1", "203.0.113.5", "100.128.0.1", "1127.0.0.1"])(
    "over http at %s is refused",
    async (address) => {
      const answer = await at("http://hub.example.com", address);

      expect(Result.isFailure(answer) && answer.failure.message).toContain(
        "read and changed on the way"
      );
    }
  );

  test.each([
    "hub.example.com",
    "ftp://hub.example.com",
    "https://mona:made-up@hub.example.com",
    "https://github.com/mona/dotfiles",
    "https://hub.example.com/?made-up",
  ])("%s is no hub's", async (text) => {
    expect(Result.isFailure(await at(text, "127.0.0.1"))).toBe(true);
  });
});
