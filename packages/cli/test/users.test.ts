import { beforeAll, describe, expect, test } from "bun:test";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import path from "node:path";

import { halfHere, reportHere } from "@devbox/daemon/report.ts";
import { keysIn, MOST_KEYS } from "@devbox/daemon/ssh-keys.ts";
import { fitUsers, MOST_USERS, usersHere } from "@devbox/daemon/users.ts";
import { Report } from "@devbox/machine/fleet.ts";
import { Users } from "@devbox/machine/vitals.ts";
import { keepable, WorkspaceFrame } from "@devbox/machine/wire.ts";
import { bytesOf, MAX_AGENT_LINE_BYTES } from "@devbox/machine/workspace.ts";
import { Option, Schema } from "effect";

import { makeMachine } from "./support/host.ts";
import type { FakeMachine } from "./support/host.ts";
import { writeRoot } from "./support/proc.ts";
import { runWith } from "./support/run.ts";
import { answerOf } from "./support/spoke.ts";
import { optionsFor } from "./support/t3.ts";

const LAPTOP = {
  line: "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIJV30i9k/3dNJYCpUjzzbrMpkXFKUO+/+rNMRQGNY5zg",
  type: "ssh-ed25519",
  fingerprint: "SHA256:hoCFY4dnmRPLVz0gqQ42XVKdo1YjNLp8POWegBTiwN0",
};

const PHONE = {
  line: "ecdsa-sha2-nistp256 AAAAE2VjZHNhLXNoYTItbmlzdHAyNTYAAAAIbmlzdHAyNTYAAABBBEcuY5JbMDwzbOj2ePcXofDoZcIgStiIIZU7JJ9OwZlKVwJaGiL/ACPmQpuLmoZHeWImysaVpAS1alGO2jRi+vg=",
  type: "ecdsa-sha2-nistp256",
  fingerprint: "SHA256:Rh6/WGwxc6S9Df5BJGpVSCTG3RFRGu0AnoFbOjqaYrk",
};

const PASSWD = [
  "root:x:0:0:root:/root:/bin/bash",
  "daemon:x:1:1:daemon:/usr/sbin:/usr/sbin/nologin",
  "agent:x:1000:1000:,,,:/home/agent:/bin/bash",
  "mint:x:1001:1001:Mint,Room 4,555-0100:/home/mint:/usr/bin/zsh",
  "arm:x:1002:1002::/home/arm:/bin/bash",
  "backup-job:x:1003:1003::/var/backup:/usr/sbin/nologin",
  "nobody:x:65534:65534:nobody:/nonexistent:/bin/sh",
  "",
].join("\n");

const GROUP = [
  "root:x:0:",
  "sudo:x:27:agent,arm",
  "agent:x:1000:",
  "docker:x:988:mint",
  "",
].join("\n");

const machineWith = (
  passwd = PASSWD,
  group = GROUP,
  kind: Partial<FakeMachine> = {}
) => {
  const m = makeMachine(kind);
  writeRoot(m, "etc/passwd", passwd);
  writeRoot(m, "etc/group", group);

  return m;
};

const writeKeys = (m: FakeMachine, text: string, name = "authorized_keys") => {
  mkdirSync(path.join(m.home, ".ssh"), { recursive: true });
  writeFileSync(path.join(m.home, ".ssh", name), text);
};

const seenOn = async (m: FakeMachine) => {
  const { value } = await runWith(m, usersHere(m.home));

  return value;
};

const LAYOUT = {
  x64: { bytes: 384, secondsAt: 340 },
  arm64: { bytes: 400, secondsAt: 344 },
};

const login = (
  arch: keyof typeof LAYOUT,
  user: string,
  at: string,
  type = 7
) => {
  const { bytes, secondsAt } = LAYOUT[arch];
  const record = Buffer.alloc(bytes);
  record.writeUInt16LE(type, 0);
  record.write(user, 44, 32);

  record.writeUInt32LE(Date.parse(at) / 1000, secondsAt);

  return record;
};

const writeLogins = (m: FakeMachine, records: readonly Buffer[]) => {
  writeRoot(m, "var/log/wtmp", "");
  writeFileSync(path.join(m.base, "var/log/wtmp"), Buffer.concat(records));
};

const randomFrom = (seed: number) => {
  let state = seed + 1;

  return () => {
    state = (state * 48_271) % 2_147_483_647;

    return state / 2_147_483_647;
  };
};

const pipe = path.join(makeMachine().base, "pipe");

beforeAll(() => {
  Bun.spawnSync(["mkfifo", pipe]);
});

describe("who can log in to a machine", () => {
  test("is the user devbox runs as, then the other people, those who may use sudo first", async () => {
    expect(await seenOn(machineWith())).toEqual({
      own: { name: "agent", admin: true, keys: { listed: [], more: 0 } },
      others: [
        { name: "arm", admin: true },
        { name: "mint", admin: false },
      ],
      more: 0,
    });
  });

  test("counts as an administrator a user whose own group is one that may use sudo", async () => {
    const users = await seenOn(
      machineWith(PASSWD, "wheel:x:1001:\nsudo:x::\nagent:x:1000:\n")
    );

    expect(users?.own.admin).toBe(false);
    expect(users?.others).toEqual([
      { name: "mint", admin: true },
      { name: "arm", admin: false },
    ]);
  });

  test("names the user devbox runs as where the machine's own files do not", async () => {
    const users = await seenOn(
      machineWith("root:x:0:0:root:/root:/bin/bash\n", "sudo:x:27:\n")
    );

    expect(users).toEqual({
      own: { name: "agent", admin: false, keys: { listed: [], more: 0 } },
      others: [],
      more: 0,
    });
  });

  test("is not said by a Mac, or by a machine whose files cannot be read", async () => {
    const mac = machineWith(PASSWD, GROUP, { platform: "darwin" });
    expect(await seenOn(mac)).toBeNull();
    expect(await seenOn(makeMachine())).toBeNull();

    const piped = machineWith();
    rmSync(path.join(piped.etc, "passwd"));
    symlinkSync(pipe, path.join(piped.etc, "passwd"));
    expect(await seenOn(piped)).toBeNull();
  });

  test("passes over each broken line and keeps the rest", async () => {
    const broken = [
      "mint",
      "mint:x:1001",
      ":x:1001:1001::/:/bin/bash",
      "+::::::",
      "-mint:x:1001:1001::/:/bin/bash",
      "mi nt:x:1001:1001::/:/bin/bash",
      "neg:x:-1:1001::/:/bin/bash",
      "hex:x:0x3e9:1001::/:/bin/bash",
      "huge:x:99999999999999999999:1001::/:/bin/bash",
      "many:x:1001:1001::/:/bin/bash:more",
      "\u0000\u0001:x:1004:1001::/:/bin/bash",
      ":".repeat(5000),
    ];

    const users = await seenOn(
      machineWith([...broken, PASSWD, ...broken].join("\n"))
    );

    expect(users?.others.map(({ name }) => name)).toEqual(["arm", "mint"]);
    expect(users?.more).toBe(0);
  });

  test("never says a user's full name, home, email address or a control character", async () => {
    const users = await seenOn(
      machineWith(
        [
          PASSWD,
          "a\u001B[31mred:x:1010:1010::/home/x:/bin/sh",
          "real:x:1013:1013:Real Name:/home/secret-place:/bin/sh",
          "someone@corp.example.com:x:1011:1011::/home/x:/bin/sh",
          `${"long".repeat(100)}:x:1012:1012::/home/y:/bin/sh`,
        ].join("\n")
      )
    );

    const names = users?.others.map(({ name }) => name) ?? [];
    expect(names).toContain("someone");
    expect(names.every((name) => name.length <= 64)).toBe(true);

    expect(JSON.stringify(users)).not.toMatch(
      /Real|Mint|555|home|secret-place|corp|u001b|red/u
    );
  });

  test("takes the first line of a name that has two, as the machine does", async () => {
    const users = await seenOn(
      machineWith(`${PASSWD}arm:x:1009:27::/home/arm:/usr/sbin/nologin\n`, "")
    );

    expect(users?.others).toEqual([
      { name: "arm", admin: false },
      { name: "mint", admin: false },
    ]);
    expect(users?.more).toBe(0);
  });

  test("is at most 50 besides its own, each once, and says how many it left out", async () => {
    const lines = Array.from(
      { length: 400 },
      (_, at) => `user${at}:x:${2000 + at}:${2000 + at}::/home/u:/bin/bash`
    );

    const users = await seenOn(
      machineWith([PASSWD, ...lines].join("\n"), "sudo:x:27:user399\n")
    );

    const names = users?.others.map(({ name }) => name) ?? [];
    expect(names).toHaveLength(MOST_USERS);
    expect(new Set(names).size).toBe(MOST_USERS);
    expect(names[0]).toBe("user399");
    expect(users?.more).toBe(402 - MOST_USERS);
  });
});

describe("a last login", () => {
  for (const arch of ["x64", "arm64"] as const) {
    test(`is the newest one an ${arch} machine recorded for that user`, async () => {
      const m = machineWith(PASSWD, GROUP, { arch });

      writeLogins(m, [
        login(arch, "reboot", "2026-12-01T00:00:00Z", 2),
        login(arch, "mint", "2026-12-04T09:30:00Z"),
        login(arch, "agent", "2026-12-03T09:00:00Z"),
        login(arch, "mint", "2026-12-02T09:00:00Z"),
        login(arch, "mint", "2026-12-04T11:00:00Z", 8),
        login(arch, "arm", "2105-12-04T11:00:00Z"),
      ]);

      const users = await seenOn(m);
      expect(users?.own.lastLogin).toBe("2026-12-03T09:00:00.000Z");

      expect(users?.others).toEqual([
        { name: "arm", admin: true },
        { name: "mint", admin: false, lastLogin: "2026-12-04T09:30:00.000Z" },
      ]);
    });
  }

  test("is left out where the record is broken, laid out in another way or missing", async () => {
    const records = [login("x64", "agent", "2026-12-03T09:00:00Z")];

    const cut = machineWith();
    writeLogins(cut, [...records, Buffer.alloc(7)]);

    const riscv = machineWith(PASSWD, GROUP, { arch: "riscv64" });
    writeLogins(riscv, records);

    const said = await Promise.all([cut, riscv, machineWith()].map(seenOn));

    expect(said.map((users) => users?.own)).toEqual(
      said.map(() => ({
        name: "agent",
        admin: true,
        keys: { listed: [], more: 0 },
      }))
    );
  });

  test("is found at the end of a record of many thousand logins", async () => {
    const m = machineWith();
    const old = login("x64", "mint", "2026-11-01T00:00:00Z");

    writeLogins(m, [
      ...Array.from({ length: 5000 }, () => old),
      login("x64", "agent", "2026-12-03T09:00:00Z"),
    ]);

    const users = await seenOn(m);
    expect(users?.own.lastLogin).toBe("2026-12-03T09:00:00.000Z");
  });
});

describe("the keys that let a user in", () => {
  test("are named as ssh-keygen names them, from both files sshd reads, each once", async () => {
    const m = machineWith();
    writeKeys(m, `# mine\n\n${LAPTOP.line} laptop\n`);
    writeKeys(m, `${PHONE.line}\r\n${LAPTOP.line} laptop`, "authorized_keys2");

    const { type, fingerprint } = LAPTOP;

    const users = await seenOn(m);

    expect(users?.own.keys).toEqual({
      listed: [
        { type, fingerprint, comment: "laptop" },
        {
          type: PHONE.type,
          fingerprint: PHONE.fingerprint,
          comment: null,
        },
      ],
      more: 0,
    });
  });

  test("leave the machine without the key, their options or an email address", () => {
    const options = [
      'command="/usr/bin/env TOKEN=hunter2-hunter2 \\"run it\\" now"',
      'environment="PASSWORD=hunter2 hunter2"',
      "no-pty",
      'from="10.0.0.1/32,*.corp.example.com",no-agent-forwarding',
    ];

    for (const option of options) {
      const said = keysIn(
        `${option} ${LAPTOP.line} pun@example.com\n${option}\t${PHONE.line} work laptop pun@corp.example.com password=hunter2`
      );

      expect(said.listed.map((key) => key.fingerprint)).toEqual([
        LAPTOP.fingerprint,
        PHONE.fingerprint,
      ]);

      expect(said.listed[0]?.comment).toBeNull();
      expect(said.listed[1]?.comment).toStartWith("work laptop [redacted]");

      expect(JSON.stringify(said)).not.toMatch(
        /AAAA|hunter2|example|command|10\.0/u
      );
    }
  });

  test("leave a comment behind that holds a key", () => {
    const privateLine =
      "b3BlbnNzaC1rZXktdjEAAAAABG5vbmUAAAAEbm9uZQAAAAAAAAABAAAAMwAAAAtzc2";

    const said = keysIn(
      `${LAPTOP.line} ${PHONE.line}\n${PHONE.line} ${privateLine}`
    );

    expect(said.listed.map(({ comment }) => comment)).toEqual([
      "ecdsa-sha2-nistp256 [redacted]",
      null,
    ]);
  });

  test("are not read from a private key, a cut key or a key of another type than it says", () => {
    const [, blob = ""] = LAPTOP.line.split(" ");

    const none = [
      "-----BEGIN OPENSSH PRIVATE KEY-----",
      "b3BlbnNzaC1rZXktdjEAAAAABG5vbmU=",
      "ssh-ed25519",
      "ssh-ed25519 ",
      "ssh-ed25519 AAAA",
      `ssh-rsa ${blob} laptop`,
      `ssh-ed25519 ${blob.slice(0, 20)}`,
      `ssh-ed25519 ${blob}!`,
      `command="never closed ${LAPTOP.line}`,
      `#${LAPTOP.line}`,
    ];

    expect(keysIn(none.join("\n"))).toEqual({ listed: [], more: 0 });
  });

  test("are unknown where their file cannot be read, and the machine still answers", async () => {
    const [piped, endless, folder] = [
      machineWith(),
      machineWith(),
      machineWith(),
    ];

    writeKeys(piped, "", "known_hosts");
    symlinkSync(pipe, path.join(piped.home, ".ssh", "authorized_keys"));
    writeKeys(endless, "", "known_hosts");
    symlinkSync("/dev/zero", path.join(endless.home, ".ssh/authorized_keys"));

    mkdirSync(path.join(folder.home, ".ssh", "authorized_keys"), {
      recursive: true,
    });

    const said = await Promise.all([piped, endless, folder].map(seenOn));

    expect(said.map((users) => users?.own)).toEqual(
      said.map(() => ({ name: "agent", admin: true }))
    );
  });

  test("of a file too long to read whole are only those read whole", async () => {
    const m = machineWith();
    const first = `${PHONE.line}\n`;
    const read = LAPTOP.line.length - 12;
    const filler = "#".repeat(1024 * 1024 - first.length - read - 1);
    writeKeys(m, `${first}${filler}\n${LAPTOP.line}\n`);

    const users = await seenOn(m);

    expect(
      users?.own.keys?.listed.map(({ fingerprint }) => fingerprint)
    ).toEqual([PHONE.fingerprint]);
  });

  test("of any bytes at all are at most 20, with no line of the file in them", () => {
    const parts = [
      LAPTOP.line,
      PHONE.line,
      "ssh-ed25519",
      " ",
      "\t",
      "\n",
      '"',
      "\\",
      '\\"',
      "#",
      'command="',
      "password=hunter2",
      "pun@example.com",
      "\u0000",
      "\u2028",
      "กุญแจ",
      "=".repeat(50),
      "A".repeat(500),
    ];

    for (let seed = 0; seed < 3000; seed += 1) {
      const random = randomFrom(seed);

      const text = Array.from(
        { length: 1 + Math.floor(random() * 40) },
        () => parts[Math.floor(random() * parts.length)] ?? ""
      ).join("");

      const said = keysIn(text);
      expect(said.listed.length).toBeLessThanOrEqual(MOST_KEYS);

      expect(JSON.stringify(said)).not.toMatch(
        /hunter2|example\.com|AAAA[A-Za-z\d]/u
      );
    }
  });

  test("of a million characters made to slow a reader down are read in time", () => {
    const hostile = [
      String.raw`\"`.repeat(500_000),
      `"${"\\".repeat(1_000_000)}`,
      '" '.repeat(500_000),
      `ssh-ed25519 ${"A".repeat(1_000_000)}!`,
      `ssh-ed25519 ${" ".repeat(1_000_000)}!`,
      "a@".repeat(500_000),
      `${LAPTOP.line} ${"a@".repeat(500_000)}`,
    ];

    expect(
      hostile.map((text) => keysIn(text).listed.map(({ type }) => type))
    ).toEqual([[], [], [], [], [], [], [LAPTOP.type]]);
  });
});

const crowd = (users: number, keys: number, chars: number) =>
  ({
    own: {
      name: "o".repeat(chars),
      admin: true,
      lastLogin: "2026-12-04T09:30:00.000Z",
      keys: {
        listed: Array.from({ length: keys }, (_, at) => ({
          type: LAPTOP.type,
          fingerprint: LAPTOP.fingerprint,
          comment: `${at}${"é".repeat(chars)}`.slice(0, chars),
        })),
        more: 3,
      },
    },
    others: Array.from({ length: users }, (_, at) => ({
      name: `${at}${"ก".repeat(chars)}`.slice(0, chars),
      admin: false,
      lastLogin: "2026-12-04T09:30:00.000Z",
    })),
    more: 7,
  }) satisfies Users;

describe("the users of a crowded machine", () => {
  const sizes = [0, 1, 3, 40, MOST_USERS].flatMap((users) =>
    [0, 1, MOST_KEYS].flatMap((keys) =>
      [4, 64].map((chars) => ({ users, keys, chars }))
    )
  );

  test("take no more than their share of a frame, and none is lost without being counted", () => {
    for (const most of [512, 2048, 8192]) {
      for (const { users, keys, chars } of sizes) {
        const all = crowd(users, keys, chars);
        const fitted = Option.getOrThrow(fitUsers(all, most, bytesOf));
        const { own, others, more } = fitted;
        const { listed = [], more: moreKeys = 0 } = own.keys ?? {};
        const commas = users + keys;

        expect(bytesOf(JSON.stringify(fitted))).toBeLessThanOrEqual(
          most + commas + '"keys":{"listed":[],"more":23},'.length
        );

        expect(own.name).toBe(all.own.name);
        expect(listed.length + moreKeys).toBe(keys + 3);
        expect(others.length + more).toBe(users + 7);
      }
    }
  });

  test("are left out where not even the one devbox runs as fits", () => {
    expect(fitUsers(crowd(0, 0, 64), 100, bytesOf)).toEqual(Option.none());
  });

  test("still reach the hub in a report and in a half, where forty fit whole", async () => {
    const lines = Array.from(
      { length: 39 },
      (_, at) =>
        `person-${at}:x:${2000 + at}:${2000 + at}::/home/person:/bin/bash`
    );

    const m = machineWith([PASSWD, ...lines].join("\n"));

    writeKeys(
      m,
      Array.from({ length: 6 }, (_, at) => {
        const type = "ssh-ed25519";
        const key = Buffer.alloc(51, at);
        key.writeUInt32BE(type.length, 0);
        key.write(type, 4);

        return `${type} ${key.toString("base64")} key-${at}`;
      }).join("\n")
    );

    const options = optionsFor(m);
    const { value: half } = await runWith(m, halfHere(options));
    const line = Option.getOrThrow(half);
    expect(bytesOf(line)).toBeLessThanOrEqual(MAX_AGENT_LINE_BYTES);

    const { users } = Schema.decodeUnknownSync(WorkspaceFrame)(line).workspace;
    expect(users?.others).toHaveLength(41);
    expect(users?.own.keys?.listed).toHaveLength(6);

    const { value: frame } = await runWith(
      m,
      reportHere({ ...options, kind: "vm", trusts: () => [] }, null)
    );

    expect(keepable(frame)).toBe(true);
    const report = Schema.decodeUnknownSync(Report)(frame);
    const { others = [], more = 0 } = report.users ?? {};
    expect(others.length).toBeGreaterThan(5);
    expect(others.length + more).toBe(41);
  });

  test("are the same in a spoke's report, a workspace's half and a spoke's answer", async () => {
    const m = machineWith();
    writeKeys(m, `${LAPTOP.line} laptop\n`);
    writeLogins(m, [login("x64", "agent", "2026-12-03T09:00:00Z")]);

    const options = optionsFor(m);
    const seen = await seenOn(m);

    const { value: frame } = await runWith(
      m,
      reportHere({ ...options, kind: "vm", trusts: () => [] }, null)
    );

    const { value: half } = await runWith(m, halfHere(options));
    const answer = await answerOf(m);

    const said = [
      Schema.decodeUnknownSync(Report)(frame).users,
      Schema.decodeUnknownSync(WorkspaceFrame)(Option.getOrThrow(half))
        .workspace.users,
      answer.users,
    ];

    expect(Schema.is(Users)(seen)).toBe(true);
    expect(said.map((each) => JSON.stringify(each))).toEqual(
      said.map(() => JSON.stringify(seen))
    );
  });

  test("are left out by a Mac, and the rest of what it says still arrives", async () => {
    const m = machineWith(PASSWD, GROUP, { platform: "darwin" });
    const { value: half } = await runWith(m, halfHere(optionsFor(m)));

    const { workspace } = Schema.decodeUnknownSync(WorkspaceFrame)(
      Option.getOrThrow(half)
    );

    expect("users" in workspace).toBe(false);
    expect(workspace.devbox).toEqual(optionsFor(m).devbox);
  });
});
