import { beforeAll, describe, expect, test } from "bun:test";
import path from "node:path";

import { z } from "zod";

import {
  EMPTY_PLACE,
  endpointSent,
  folderFor,
  makePassword,
  passwordProblem,
  placeFor,
  placeProblems,
} from "@/lib/backup-place";
import type { PlaceDraft } from "@/lib/backup-place";

const ACCOUNT = "0123456789abcdef0123456789abcdef";

const WORDS = "made-up words";

const R2: PlaceDraft = {
  ...EMPTY_PLACE,
  account: ACCOUNT,
  bucket: "agent-backup",
  keyId: "made-up-id",
  secret: "made-up-secret",
};

const S3: PlaceDraft = {
  ...R2,
  endpoint: "https://s3.eu-central-1.example.com",
  kind: "s3",
  region: "eu-central-1",
};

const PIECES = [
  "a",
  "Z",
  "9",
  "-",
  ".",
  "_",
  "'",
  '"',
  " ",
  "\n",
  "\u2028",
  "\u0000",
  "/",
  ":",
  "443",
  "https://",
  "http://",
  "ä",
  "値",
  "$(id)",
  "x".repeat(62),
  "x".repeat(130),
  "x".repeat(260),
];

const MANY = 3000;

const drawFrom = (seed: number) => {
  let state = seed;

  return (count: number) => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;

    return Math.floor((state / 2_147_483_648) * count);
  };
};

const FIELDS = [
  "account",
  "bucket",
  "endpoint",
  "keyId",
  "region",
  "secret",
] as const;

const tryOf = (seed: number) => {
  const draw = drawFrom(seed);

  const typed = () =>
    Array.from(
      { length: draw(4) },
      () => PIECES[draw(PIECES.length)] ?? ""
    ).join("");

  const draft = { ...(draw(2) === 0 ? R2 : S3) };
  const field = FIELDS[draw(FIELDS.length)] ?? "bucket";
  draft[field] = `${draw(2) === 0 ? draft[field] : ""}${typed()}`;

  return {
    draft,
    machine: `${typed()}m`,
    password: draw(3) === 0 ? typed() : WORDS,
  };
};

const TRIES = Array.from({ length: MANY }, (_, seed) => tryOf(seed + 1));

const LONGEST = placeFor(
  {
    ...S3,
    endpoint: `https://${"a".repeat(251)}:65535`,
    keyId: "k".repeat(256),
    region: "r".repeat(63),
    bucket: "b".repeat(63),
    secret: "s".repeat(256),
  },
  "値".repeat(128),
  "m".repeat(80)
);

const machineSchema = z.object({
  fits: z.boolean(),
  takes: z.array(z.boolean()),
});

let machine: z.infer<typeof machineSchema> = { fits: false, takes: [] };

beforeAll(async () => {
  const ran = Bun.spawn(
    [process.execPath, path.join(import.meta.dir, "hub-side", "backups.ts")],
    {
      stdin: Response.json(
        [
          LONGEST,
          ...TRIES.map((each) =>
            placeFor(each.draft, each.password, each.machine)
          ),
        ].map((place) => JSON.stringify(place))
      ),
    }
  );

  machine = machineSchema.parse(await new Response(ran.stdout).json());
});

describe("what the page seals for a machine", () => {
  test("is taken there exactly where the page finds nothing wrong with it", () => {
    const [, ...takes] = machine.takes;

    const found = TRIES.map(
      ({ draft, password }) =>
        placeProblems(draft).size === 0 && passwordProblem(password) === null
    );

    expect(takes).toHaveLength(MANY);
    expect(TRIES.filter((_, index) => takes[index] !== found[index])).toEqual(
      []
    );
    expect(takes.filter(Boolean).length).toBeGreaterThan(MANY / 10);
    expect(takes.filter((took) => !took).length).toBeGreaterThan(MANY / 10);
  });

  test("fits in what a machine opens, however long it is", () => {
    expect(machine.takes[0]).toBe(true);
    expect(machine.fits).toBe(true);
  });
});

describe("an R2 account", () => {
  test.each([
    [ACCOUNT, `https://${ACCOUNT}.r2.cloudflarestorage.com`],
    [
      ` ${ACCOUNT.toUpperCase()} `,
      `https://${ACCOUNT}.r2.cloudflarestorage.com`,
    ],
    [
      `https://${ACCOUNT}.eu.r2.cloudflarestorage.com/agent-backup`,
      `https://${ACCOUNT}.eu.r2.cloudflarestorage.com`,
    ],
  ])("is read from %s", (account, endpoint) => {
    expect(placeFor({ ...R2, account }, WORDS, "edge-7")).toEqual({
      bucket: "agent-backup",
      folder: "edge-7",
      keyId: "made-up-id",
      password: WORDS,
      region: "auto",
      secret: "made-up-secret",
      endpoint,
    });
  });

  test.each([
    "",
    "abc",
    `${ACCOUNT}0`,
    `https://${ACCOUNT}.example.com`,
    `https://example.com/${ACCOUNT}`,
  ])("is not read from %j", (account) => {
    expect([...placeProblems({ ...R2, account }).keys()]).toEqual(["account"]);
  });
});

describe("an S3 endpoint", () => {
  test("typed without https:// says what it goes in as", () => {
    expect(endpointSent({ endpoint: "s3.example.com/" })).toBe(
      "https://s3.example.com"
    );
    expect(
      endpointSent({ endpoint: "https://s3.example.com" })
    ).toBeUndefined();
    expect(endpointSent({ endpoint: "" })).toBeUndefined();
  });

  test.each([
    "http://s3.example.com",
    "https://s3.example.com/bucket",
    "s3 example",
  ])("is not %s", (endpoint) => {
    expect([...placeProblems({ ...S3, endpoint }).keys()]).toEqual([
      "endpoint",
    ]);
  });
});

describe("the folder of a machine", () => {
  test.each([
    ["edge-7", "edge-7"],
    ["ada's box", "ada-s-box"],
    ["-lab", "machine-lab"],
    ["値", "machine-"],
  ])("%s goes in %s", (name, folder) => {
    expect(folderFor(name)).toBe(folder);
  });
});

test("a password the browser made is another each time, and one a machine takes", () => {
  const made = Array.from({ length: 200 }, makePassword);

  expect(new Set(made).size).toBe(made.length);

  for (const each of made) {
    expect(each).toMatch(
      /^(?:[0-9a-hjkmnp-tv-z]{4}-){6}[0-9a-hjkmnp-tv-z]{4}$/u
    );
    expect(passwordProblem(each)).toBeNull();
  }
});
