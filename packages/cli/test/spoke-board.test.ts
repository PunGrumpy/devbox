import { describe, expect, test } from "bun:test";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";

import { boardTokenFile } from "@devbox/daemon/board.ts";
import { BOARD_REPLY_BYTES, BoardRead } from "@devbox/machine/board-read.ts";
import { BOARD_URL } from "@devbox/machine/board.ts";
import { publicKeyOf, signRequest } from "@devbox/machine/signed.ts";
import { Effect, Schema } from "effect";

import { freePort } from "../src/machine/proxy.ts";
import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { readJson } from "./support/json.ts";
import { dashedHubKey } from "./support/keys.ts";
import { start } from "./support/run.ts";

const hubKey = dashedHubKey();
const KEY = publicKeyOf(hubKey);
const TOKEN = "made-up-board-token-0123456789";

const waitForSpoke = async (err: () => string, attempts = 100) => {
  if (attempts <= 0 || err().includes("spoke:")) {
    return;
  }

  await Bun.sleep(20);
  await waitForSpoke(err, attempts - 1);
};

const withSpoke = async (
  m: FakeMachine,
  check: (base: string) => Promise<void>
) => {
  const port = await Effect.runPromise(freePort);

  const spoke = start(
    { HOME: m.home },
    ["spoke", "--port", String(port), `--trust=${KEY}`],
    { machine: m }
  );

  await waitForSpoke(() => spoke.err());

  try {
    await check(`http://127.0.0.1:${port}`);
  } finally {
    await spoke.stop();
  }
};

const askBoard = async (base: string) => {
  const challenge = await fetch(`${base}/api/challenge`);

  const { nonce } = readJson(
    Schema.Struct({ nonce: Schema.String }),
    await challenge.text()
  );

  const signed = signRequest(hubKey, new Date(), nonce, "board");

  const response = await fetch(`${base}/api/do`, {
    method: "POST",
    headers: { "content-type": "application/json", ...signed.headers },
    body: signed.body,
  });

  const text = await response.text();

  return { text, status: response.status, read: readJson(BoardRead, text) };
};

const saveToken = (m: FakeMachine) => {
  const file = boardTokenFile(m.home);
  mkdirSync(path.dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify({ url: BOARD_URL, token: TOKEN }));
};

const message = (
  id: string,
  channel: string,
  text: string,
  actor: string,
  handle: string | null,
  extra: { readonly task?: object } = {}
) => ({
  id,
  channel,
  text,
  re: null,
  createdAt: "2026-12-05T09:00:00.000Z",
  by: { actor, principal: "local:user:pun", profile: null },
  author: handle === null ? null : { handle, kind: "profile", name: handle },
  labels: {},
  ...extra,
});

const CLAUDE = "local:user:pun+claude";
const CODEX = "local:user:pun+codex";

const THREADS = {
  threads: [
    {
      message: message("3", "dev", "tests pass on main", CODEX, "pun/codex"),
      replies: 0,
      last: null,
    },
    {
      message: message("7", "ops", "disk is at 91% on edge-7", CLAUDE, null),
      replies: 2,
      last: message("9", "ops", "cleared the cache", CLAUDE, "pun/claude"),
    },
  ],
  cursor: "9",
  older: null,
};

const TASKS = {
  tasks: [
    {
      message: message("12", "work", "fix the flaky test", CLAUDE, null, {
        task: {
          state: "claimed",
          owner: "local:user:pun",
          by: "local:user:pun",
          for: null,
          needs: [],
          epoch: 1,
          claim: { actor: CLAUDE, until: "2026-12-05T09:15:00.000Z" },
          blocked: null,
          result: null,
          reason: null,
        },
      }),
      replies: 0,
      last: null,
    },
    {
      message: message("14", "work", "write the release notes", CODEX, null, {
        task: { state: "ready", claim: null },
      }),
      replies: 0,
      last: null,
    },
  ],
  cursor: "14",
};

const boardAnswers =
  (threads: string, tasks: string, status = 200) =>
  (url: string) => {
    const found = [
      [`${BOARD_URL}/threads`, threads] as const,
      [`${BOARD_URL}/tasks`, tasks] as const,
    ].find(([prefix]) => url.startsWith(prefix));

    return found && { status, body: found[1] };
  };

describe("devbox spoke: a Board read", () => {
  test("gives the latest threads newest first and the open tasks with who holds them, reading the board with GET alone", async () => {
    const m = makeMachine();
    saveToken(m);
    m.answer = boardAnswers(JSON.stringify(THREADS), JSON.stringify(TASKS));

    await withSpoke(m, async (base) => {
      const { status, text, read } = await askBoard(base);

      expect(status).toBe(200);
      expect(read).toEqual({
        v: 1,
        board: "read",
        threads: [
          {
            channel: "ops",
            id: "7",
            text: "disk is at 91% on edge-7",
            by: "pun/claude",
            at: "2026-12-05T09:00:00.000Z",
            replies: 2,
            last: {
              text: "cleared the cache",
              by: "pun/claude",
              at: "2026-12-05T09:00:00.000Z",
            },
          },
          {
            channel: "dev",
            id: "3",
            text: "tests pass on main",
            by: "pun/codex",
            at: "2026-12-05T09:00:00.000Z",
            replies: 0,
            last: null,
          },
        ],
        tasks: [
          {
            channel: "work",
            id: "12",
            text: "fix the flaky test",
            state: "claimed",
            claimedBy: "pun/claude",
          },
          {
            channel: "work",
            id: "14",
            text: "write the release notes",
            state: "ready",
            claimedBy: null,
          },
        ],
      });
      expect(text).not.toContain(TOKEN);
    });

    const toBoard = m.requests.filter(({ url }) => url.startsWith(BOARD_URL));

    expect(toBoard.length).toBeGreaterThan(0);

    for (const request of toBoard) {
      expect(request.method).toBe("GET");
      expect(request.body).toBeUndefined();
      expect(request.headers).toEqual({ authorization: `Bearer ${TOKEN}` });
    }

    expect(m.posts.some(({ body }) => body.includes(TOKEN))).toBe(false);
  });

  test("says the board is off, and asks nothing, where vb serve signed no token", async () => {
    const m = makeMachine();
    m.answer = boardAnswers(JSON.stringify(THREADS), JSON.stringify(TASKS));

    await withSpoke(m, async (base) => {
      const { read } = await askBoard(base);

      expect(read).toEqual({ v: 1, board: "off" });
    });

    expect(m.requests.some(({ url }) => url.startsWith(BOARD_URL))).toBe(false);
  });

  test("says the board is off when nothing answers on its port", async () => {
    const m = makeMachine();
    saveToken(m);

    await withSpoke(m, async (base) => {
      const { read } = await askBoard(base);

      expect(read).toEqual({ v: 1, board: "off" });
    });
  });

  test("says the board is unreadable when it answers in a shape this devbox does not know, or refuses", async () => {
    const m = makeMachine();
    saveToken(m);
    m.answer = boardAnswers(
      JSON.stringify({ items: [] }),
      JSON.stringify(TASKS)
    );

    await withSpoke(m, async (base) => {
      const unknownToDevbox = await askBoard(base);
      m.answer = boardAnswers(
        JSON.stringify(THREADS),
        JSON.stringify(TASKS),
        401
      );
      const refused = await askBoard(base);

      expect(unknownToDevbox.read).toEqual({ v: 1, board: "unreadable" });
      expect(refused.read).toEqual({ v: 1, board: "unreadable" });
    });
  });

  test("gives each text on one line, without control characters or one-time links, and fits a socket's frame however much the board holds", async () => {
    const m = makeMachine();
    saveToken(m);

    const long = `${"\u001B[31mred\u0007 ".repeat(20)}\nsign in at https://login.tailscale.com/a/abc123 ${"é".repeat(400)}`;

    const many = Array.from({ length: 50 }, (_, i) => ({
      message: message(String(i), `ch/${"x".repeat(3000)}`, long, CLAUDE, null),
      replies: 1,
      last: message(String(i + 100), "ch", long, CLAUDE, null),
    }));

    m.answer = boardAnswers(
      JSON.stringify({ threads: many, cursor: "1" }),
      JSON.stringify({ tasks: [], cursor: "1" })
    );

    await withSpoke(m, async (base) => {
      const { read, text } = await askBoard(base);

      expect(read.board).toBe("read");
      expect(
        Buffer.byteLength(JSON.stringify(text.trim()))
      ).toBeLessThanOrEqual(BOARD_REPLY_BYTES);

      if (read.board !== "read") {
        return;
      }

      const [first] = read.threads;

      expect(first?.text.length).toBeLessThanOrEqual(200);
      expect(first?.channel.length).toBeLessThanOrEqual(80);
      expect(first?.text).not.toMatch(/\p{Cc}/u);
      expect(first?.text).not.toContain("login.tailscale.com");
    });
  });
});
