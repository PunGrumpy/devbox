import { beforeAll, describe, expect, test } from "bun:test";

import { hostFrameOf } from "@devbox/daemon/host/frame.ts";
import { inventoryReader } from "@devbox/daemon/host/inventory.ts";
import type { Ran } from "@devbox/machine/host.ts";
import { HostFrame, MAX_HOST_FRAME_BYTES } from "@devbox/machine/wire.ts";
import { Schema } from "effect";

import { seeded, seedsFrom } from "./search/search.ts";
import type { Random } from "./search/search.ts";
import { makeMachine } from "./support/host.ts";
import { PASSWD, writeProcesses, writeRoot } from "./support/proc.ts";
import type { FakeProcess } from "./support/proc.ts";
import { runWith } from "./support/run.ts";

const PIECES = [
  "a",
  "worker",
  " ",
  "\n",
  "\t",
  ")",
  "(",
  '"',
  "\\",
  "S 1 1",
  "tcp LISTEN 0 0",
  "pid=1,",
  "é",
  "名",
] as const;

const nameOf = (random: Random) =>
  Array.from({ length: 1 + random.int(4) }, () => random.pick(PIECES)).join("");

const escaped = (mount: string) =>
  mount.replaceAll(
    /[ \t\n\\]/gu,
    (c) => `\\${Buffer.from(c).readUInt8().toString(8).padStart(3, "0")}`
  );

const FAILURES: readonly [Ran, ...Ran[]] = [
  { code: 127, stdout: "", stderr: "not found" },
  { code: 124, stdout: "half a li", stderr: "" },
  { code: 1, stdout: "", stderr: "Verbindung abgelehnt" },
];

const DISK = { total: 1_000_000, used: 1000 };

const machineOf = (random: Random, processes: number, mounts: number) => {
  const m = makeMachine({ uid: 0, systemd: true });

  const running = Array.from(
    { length: processes },
    (_, i) =>
      ({
        pid: 2 + i,
        name: nameOf(random),
        uid: random.pick([0, 33, 1000, 65_534]),
        utime: random.int(1000),
        stime: 0,
        start: i,
        rssKib: random.chance(0.1) ? null : random.int(100_000),
      }) satisfies FakeProcess
  );

  const places = Array.from(
    { length: mounts },
    (_, i) => `/srv/${i}-${nameOf(random)}`
  );

  const broken = {
    systemctl: random.chance(0.3) ? random.pick(FAILURES) : null,
    ss: random.chance(0.3) ? random.pick(FAILURES) : null,
  };

  writeRoot(m, "etc/passwd", PASSWD);
  writeProcesses(m, 1000, running);
  writeRoot(
    m,
    "proc/mounts",
    places.map((at, i) => `/dev/sd${i} ${escaped(at)} ext4 rw 0 0\n`).join("")
  );

  for (const at of places) {
    m.disks.set(at, DISK);
  }

  const [first] = running;

  m.respond = ([command]) => {
    if (command === "systemctl") {
      return (
        broken.systemctl ?? {
          code: 0,
          stderr: "",
          stdout: `Id=app.service\nDescription=${nameOf(random).replaceAll("\n", " ")}\nLoadState=loaded\nActiveState=active\nSubState=running\nMainPID=2\n`,
        }
      );
    }

    return command === "ss"
      ? (broken.ss ?? {
          code: 0,
          stderr: "",
          stdout: `tcp LISTEN 0 511 0.0.0.0:80 0.0.0.0:* users:(("${first?.name}",pid=2,fd=3))\n`,
        })
      : undefined;
  };

  return { m, running, places, broken };
};

const read = async (random: Random, processes: number, mounts: number) => {
  const machine = machineOf(random, processes, mounts);
  const { value } = await runWith(machine.m, inventoryReader());

  return { ...machine, value };
};

describe("devboxd's readers", () => {
  let large: Awaited<ReturnType<typeof read>>;

  beforeAll(async () => {
    large = await read(seeded(1), 5000, 200);
  }, 60_000);

  test("give what the machine holds, or say what they could not read, whatever names it holds and whichever tool fails", async () => {
    const seeds = seedsFrom(60);

    const all = await Promise.all(
      seeds.map(async (seed) => ({
        seed,
        ...(await read(seeded(seed), 12, 5)),
      }))
    );

    for (const { seed, value, running, places, broken } of all) {
      const failed = Object.entries({
        services: broken.systemctl,
        ports: broken.ss,
      }).flatMap(([part, how]) => (how === null ? [] : [part]));

      expect({ seed, unread: value.unread ?? [] }).toEqual({
        seed,
        unread: failed,
      });
      expect(value.services).toHaveLength(broken.systemctl === null ? 1 : 0);
      expect(value.ports.map(({ port }) => port)).toEqual(
        broken.ss === null ? [80] : []
      );
      expect(
        value.processes.map(({ pid, name }) => `${pid} ${name}`).toSorted()
      ).toEqual(running.map(({ pid, name }) => `${pid} ${name}`).toSorted());
      expect(value.disks.map(({ mount }) => mount).toSorted()).toEqual(
        places.toSorted()
      );
    }
  });

  test("read a machine with 5,000 processes and 200 disks into one frame the hub takes", () => {
    const { value } = large;
    const frame = hostFrameOf(value);

    expect(Buffer.byteLength(frame)).toBeLessThan(MAX_HOST_FRAME_BYTES);
    expect(Schema.decodeUnknownSync(HostFrame)(frame).host).toEqual(value);
    expect(value.unread ?? []).not.toContain("processes");
  });
});
